import { plural } from './plural';

/** Условие партнёру — ноль. Без слова «партнёру»: фраза закончена сама. */
export const NO_SHARE = 'комиссией не делится';

/**
 * Состояние объекта одной фразой.
 *
 * ЗАЧЕМ. В карточке восемь подписей и восемь значений: публикация,
 * дата, актуальность, выгрузка, договор, срок, комиссия, доля партнёра.
 * Каждое по отдельности понятно, а вместе они требуют, чтобы агент
 * сложил их в голове — и он складывает, каждый раз заново, перед каждым
 * звонком. Фраза складывает за него.
 *
 * ЧТО СЮДА НЕ ВХОДИТ. Всё, что не меняет решения прямо сейчас. Этаж и
 * площадь в карточке и так на виду, а в строке состояния они бы только
 * удлиняли её, пока в ней ищут одно: можно ли этот объект предлагать.
 *
 * ПОРЯДОК ЧАСТЕЙ — от того, что отменяет остальное, к частностям.
 * Снятый объект не предлагают, каким бы ни был договор; объект без
 * договора нельзя публиковать, какой бы ни была доля партнёра. Поэтому
 * беда идёт первой, а не в конце, где её дочитывают не всегда.
 */

export const STALE_DAYS = 7;

export type StatusFacts = {
  published: boolean;
  /** Готовая подпись состояния: «опубликован», «снят: продан нами». */
  stateLabel: string;
  publishedAt: string | null;
  actualAt: string | null;
  /** Чего не хватает выгрузке; пусто — уйдёт на площадки. */
  feedGaps: string[];
  mandate: {
    kind: 'exclusive' | 'non_exclusive';
    confirmed: boolean;
    /** Готовая строка доли партнёра: «15% · 950 USD» или «половина комиссии». */
    partner: string | null;
  } | null;
  views: number;
};

/** Дней прошло, или null, если дата не читается. */
export function daysSince(at: string | null, now = Date.now()): number | null {
  if (!at) return null;
  const ms = now - Date.parse(at);
  return Number.isFinite(ms) ? Math.floor(ms / 86_400_000) : null;
}

export function dayWord(n: number): string {
  const ten = n % 100;
  const one = n % 10;
  if (ten >= 11 && ten <= 14) return 'дней';
  if (one === 1) return 'день';
  if (one >= 2 && one <= 4) return 'дня';
  return 'дней';
}

export type StatusPart = { text: string; tone: 'plain' | 'warn' | 'ok' };

export function statusParts(f: StatusFacts, now = Date.now()): StatusPart[] {
  const parts: StatusPart[] = [];

  // 1. На чём держатся условия. Раньше здесь стояло «договора нет —
  //    публиковать нельзя»: запрет сняли, а фраза осталась и врала —
  //    объект без договора публикуется. Риск остался другой, и он
  //    назван прямо: условия с собственником нигде не записаны.
  //
  //    «Устная договорённость» вместо «договор требует подтверждения»:
  //    это рабочее состояние, а не недоделка, и называется оно так же,
  //    как колонка на доске.
  if (!f.mandate) parts.push({ text: 'договора нет', tone: 'warn' });
  else if (!f.mandate.confirmed) {
    parts.push({ text: 'устная договорённость', tone: 'warn' });
  }

  // 2. Где объект сейчас.
  parts.push({ text: f.stateLabel, tone: 'plain' });

  // 3. Насколько свежо подтверждение. Срок, а не дата: «04.12» читается
  //    как «недавно», пока не посчитаешь дни.
  const age = daysSince(f.actualAt, now);
  if (age !== null) {
    parts.push(age >= STALE_DAYS
      ? { text: `не подтверждали ${age} ${dayWord(age)}`, tone: 'warn' }
      : { text: age === 0 ? 'подтверждён сегодня' : `подтверждён ${age} ${dayWord(age)} назад`, tone: 'ok' });
  }

  // 4. Договор и доля партнёра — то, ради чего коллега открывает чужую
  //    карточку: можно ли предлагать и сколько с этого будет.
  if (f.mandate) {
    parts.push({ text: f.mandate.kind === 'exclusive' ? 'эксклюзив' : 'неэксклюзив', tone: 'plain' });
    if (f.mandate.partner) {
      parts.push({
        text: f.mandate.partner === NO_SHARE ? NO_SHARE : `партнёру ${f.mandate.partner}`,
        tone: 'plain',
      });
    }
  }

  // 5. Выгрузка — только когда она не идёт: «уйдёт на площадки» это
  //    обычный порядок вещей, и говорить о нём в сводке незачем.
  if (f.published && f.feedGaps.length > 0) {
    parts.push({ text: `на площадки не уйдёт: не хватает ${f.feedGaps.join(', ')}`, tone: 'warn' });
  }

  // 6. Просмотры — в конце и только когда есть: ноль у объявления,
  //    которое висит неделю, говорит о счётчике, а не об объекте.
  if (f.views > 0) {
    parts.push({ text: `${f.views} ${plural(f.views, 'просмотр', 'просмотра', 'просмотров')} за неделю`, tone: 'plain' });
  }

  return parts;
}
