import 'server-only';
import {
  anomalyRows, markAnomaliesNotified, notifiedAnomalies, saveAnomalies,
} from '@/lib/db/anomalies';
import { refreshRates, usdRate } from '@/lib/db/fx';
import { confirmGone } from '@/lib/db/market';
import { AGENCY_NAME } from '@/lib/agency';
import { sendTelegram, teamChat } from '@/lib/telegram-send';
import { findAnomalies, type Anomaly } from './anomalies';
import { anomalyCard } from './anomaly-card';
import { fetchListing, listingVerdict, type ListingStatus } from './house-kg';

/**
 * Суточный прогон ценовых аномалий: пересчёт, проверка страниц, карточка.
 *
 * Спрашиваем площадку только о том, что собираемся показать: помеченных
 * сотни, а в карточку идут десятки. Не вошедшее сегодня придёт завтра.
 */

/** Квартир собственников в карточке — отдельно в аренде и в продаже. */
export const OWNERS_PER_DEAL = 10;
/** Приманок в сводке за один раз. */
export const BAITS_PER_RUN = 20;

/** Дольше страницу не ждём, дольше весь прогон площадку не спрашивает. */
const PAGE_MS = 10_000;
const CHECKS_MS = 5 * 60_000;

/**
 * Пробный режим. Включён, пока его не выключили явно: опечатка в
 * настройке не должна начать рассылку.
 */
export function dryRun(): boolean {
  return process.env.ANOMALIES_DRY_RUN?.trim() !== '0';
}

export type AnomalyRun = {
  dryRun: boolean;
  rate: number;
  usable: number;
  covered: number;
  below: number;
  suspicious: number;
  /** Страниц спросили; из них сняты и не ответили. */
  asked: number;
  gone: number;
  unknown: number;
  sent: number;
  error: string | null;
  /** Готовые сообщения. В пробном режиме это и есть результат. */
  card: string[];
};

/** Что подменяют проверки: сеть и пауза. */
export type WatchDeps = {
  status: (url: string) => Promise<ListingStatus>;
  send: (chat: string, text: string) => Promise<string | null>;
  pauseMs: number;
};

const LIVE: WatchDeps = {
  status: async (url) => {
    const page = await fetchListing(url, AbortSignal.timeout(PAGE_MS));
    return page ? listingVerdict(page.status, page.html) : 'unknown';
  },
  send: sendTelegram,
  pauseMs: 1000,
};

export async function watchAnomalies(deps: WatchDeps = LIVE): Promise<AnomalyRun> {
  // Курс забирает суточный прогон; здесь идём за ним, только если базы
  // курсов ещё нет. Без курса не считаем: аренда почти вся в сомах.
  let rate = await usdRate();
  if (!rate && await refreshRates() > 0) rate = await usdRate();
  if (!rate) throw new Error('нет курса доллара: аномалии не посчитать');

  const report = findAnomalies(await anomalyRows(), rate.som_per_unit);
  await saveAnomalies(report.anomalies);

  const known = await notifiedAnomalies();
  const fresh = report.anomalies.filter((a) =>
    !known.has(a.row.id)
    // Своё объявление — не лид и не чужая приманка.
    && !a.row.seller_name?.toLowerCase().includes(AGENCY_NAME.toLowerCase()));

  const result: AnomalyRun = {
    dryRun: dryRun(), rate: rate.som_per_unit,
    usable: report.usable, covered: report.covered,
    below: report.anomalies.filter((a) => a.label === 'below_market').length,
    suspicious: report.anomalies.filter((a) => a.label === 'suspicious').length,
    asked: 0, gone: 0, unknown: 0, sent: 0, error: null, card: [],
  };

  const until = Date.now() + CHECKS_MS;
  /** Первые живые, не больше limit. Снятых и молчащих в карточке нет. */
  const alive = async (list: Anomaly[], limit: number): Promise<Anomaly[]> => {
    const out: Anomaly[] = [];
    // Запас вдвое: иначе ряд снятых увёл бы прогон по всей очереди.
    for (const a of list.slice(0, limit * 2)) {
      if (out.length >= limit || Date.now() > until) break;
      await new Promise((resolve) => setTimeout(resolve, deps.pauseMs));
      const status = await deps.status(a.row.url);
      result.asked++;
      if (status === 'live') out.push(a);
      else if (status === 'gone') {
        result.gone++;
        await confirmGone(a.row.id);
      } else result.unknown++;
    }
    return out;
  };

  const owners = fresh.filter((a) =>
    a.label === 'below_market' && a.row.seller_kind === 'owner');
  const parts = anomalyCard(
    [
      ...await alive(owners.filter((a) => a.row.deal_type === 'rent'), OWNERS_PER_DEAL),
      ...await alive(owners.filter((a) => a.row.deal_type === 'sale'), OWNERS_PER_DEAL),
    ],
    await alive(fresh.filter((a) =>
      a.label === 'suspicious' && a.row.seller_kind === 'agency'), BAITS_PER_RUN),
    { som: rate.som_per_unit, asOf: rate.as_of },
  );
  result.card = parts.map((p) => p.text);
  if (result.dryRun || parts.length === 0) return result;

  const chat = teamChat();
  if (!chat) {
    result.error = 'TELEGRAM_TEAM_CHAT не задан — карточка не отправлена';
    return result;
  }
  for (const part of parts) {
    result.error = await deps.send(chat, part.text);
    if (result.error) break;
    // Сразу после каждого: упадёт следующее — это завтра не повторится.
    await markAnomaliesNotified(part.ids);
    result.sent++;
  }
  return result;
}
