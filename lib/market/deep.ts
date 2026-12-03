import 'server-only';
import {
  SECTIONS, TOWNS, bumpedAt, fetchSearchPage, parseSearchPage, searchUrl,
  type DealType, type Kind, type MarketCard,
} from './house-kg';
import { cursors, saveCards, saveCursor, type Cursor } from '@/lib/db/market';

/**
 * Глубокое чтение разделов house.kg: порциями, разделы по очереди.
 *
 * ЗАЧЕМ. Ночной обход берёт по пять страниц раздела — сто самых свежих
 * объявлений. В разделе «продажа квартир в Бишкеке» площадка показывает
 * около 13 800, то есть примерно 690 страниц. Всё, что глубже пятой, в
 * индекс не попадало НИКОГДА — а медиана сегмента считается по индексу.
 *
 * ЗАЧЕМ ИМЕННО: РАДИ ЧИСЛА ОБЪЯВЛЕНИЙ, А НЕ РАДИ СДВИГА МЕДИАНЫ. Я ждал,
 * что первые пять страниц — это витрина (поднятые и перевыставленные) и
 * что цена на ней выше. Первая же порция это НЕ подтвердила: по
 * бишкекским квартирам медиана 223 свежих строк и 199 глубоких совпала до
 * доллара (1667 $/м²), средняя разошлась на 0,3 % (1682 против 1687),
 * доля бейджей «выше рынка» и «ниже рынка» одинаковая. Одна порция одного
 * раздела перекоса не доказывает и не опровергает, но строить довод на
 * нём я не стану.
 *
 * Довод остаётся другой, и он никуда не делся: оценка считается по
 * сегменту (вид, город, район, комнатность), и в узком сегменте сотни
 * объявлений раздела превращаются в единицы. Отказ «мало похожих» —
 * честный ответ, но ответ бесполезный, и лечится он только числом
 * собранных объявлений.
 *
 * ПОЧЕМУ НЕ УВЕЛИЧИТЬ ПЯТЬ СТРАНИЦ ДО СЕМИСОТ. Это полчаса запросов к
 * чужому сайту внутри одного вызова расписания, у которого есть предел
 * времени, — и ночной прогон, который и так ходит в чужую сеть шесть раз
 * подряд, просто не доживал бы до конца. Поэтому у каждого раздела есть
 * закладка, и глубина набирается порциями: по десять страниц каждые
 * четверть часа, разделы по кругу.
 *
 * ПОЧЕМУ ЭТО НЕ ДАЁТ ПРАВА ПОМЕЧАТЬ ИСЧЕЗНУВШИХ, хотя раздел однажды
 * оказывается прочитан целиком. Пока закладка идёт вниз, объявления тоже
 * идут вниз — их толкают новые. Объявление может обогнать закладку и не
 * попасться ни в одной порции, оставаясь живым. Поэтому пометку ставит
 * только поимённая проверка (lib/market/gone.ts), которая спрашивает
 * площадку про конкретное объявление и получает ответ, а не догадку.
 *
 * ЧЕГО ЭТО НЕ ЛЕЧИТ. Полный обход бишкекских квартир — это 690 страниц,
 * то есть при нынешней порции около двух с половиной недель. Значит
 * глубокие строки будут старше свежих, и цена у них может быть
 * устаревшей. Оценка от этого честнее не становится автоматически:
 * рынок, собранный за три недели, — это рынок трёх недель, а не
 * сегодняшнего дня. Зато это рынок, а не его первая страница.
 */

/** Сколько страниц читаем за одну порцию. */
export const DEEP_PAGES_PER_RUN = 10;

/**
 * Через сколько часов можно читать заново раздел, уже дочитанный до
 * конца.
 *
 * Маленькие села кончаются на второй странице, и без этой задержки
 * очередь крутилась бы по ним, перечитывая одно и то же: четыре города
 * против девяти разделов — большая часть очереди как раз короткая.
 */
export const SWEEP_PAUSE_HOURS = 24;

/** Пауза между запросами к площадке. */
const PAUSE_MS = 1000;

/** Первая страница, которую ночной обход уже не читает. */
export const FIRST_DEEP_PAGE = 6;

/**
 * Предел номера страницы: защита от уехавшей закладки.
 *
 * Семьсот страниц — это все бишкекские квартиры с запасом. Если закладка
 * оказалась дальше, значит отпечаток последней страницы не сработал, и
 * раздел надо начинать заново, а не читать пустоту вечно.
 */
export const PAGE_LIMIT = 700;

/** Раздел площадки: ровно то, чем он задаётся в SECTIONS × TOWNS. */
export type Section = {
  deal: DealType;
  kind: Kind;
  city: string;
  path: string;
  town: number;
};

/** Все разделы: каждый вид объекта в каждом известном городе. */
export function allSections(): Section[] {
  const list: Section[] = [];
  for (const [city, town] of Object.entries(TOWNS)) {
    for (const s of SECTIONS) {
      list.push({ deal: s.deal, kind: s.kind, city, path: s.path, town });
    }
  }
  return list;
}

/** Итог одной порции. */
export type DeepReport = {
  /** Какой раздел читали. null — читать было нечего. */
  section: { deal: DealType; kind: Kind; city: string } | null;
  /** С какой страницы начали. */
  fromPage: number;
  /** Сколько страниц прочитали. */
  pages: number;
  /** Карточек разобрано (без повторов внутри порции). */
  cards: number;
  added: number;
  updated: number;
  priceChanged: number;
  /** Раздел дочитан до конца — закладка вернулась к началу. */
  swept: boolean;
  /** Отброшено разбором, с причинами. */
  skipped: Record<string, number>;
};

/**
 * Какой раздел читать следующим.
 *
 * ПРАВИЛО: сначала те, которых не читали ни разу, затем — кого дольше
 * всех не читали. Разделы, дочитанные до конца недавно, пропускаются
 * целиком: перечитывать село, кончающееся на второй странице, каждые
 * четверть часа значит не читать Бишкек никогда.
 *
 * Отдельной чистой функцией, потому что это и есть всё решение: по какому
 * признаку выбирать и кого пропускать. Проверять его надо на списке
 * закладок, а не на живой площадке.
 */
export function pickDue(
  sections: Section[],
  rows: Cursor[],
  sweptBefore: string,
): Section | null {
  const key = (s: { deal: string; kind: string; city: string }) =>
    `${s.deal}|${s.kind}|${s.city}`;
  const known = new Map(rows.map((r) => [key(r), r]));

  const fresh = sections.find((s) => !known.has(key(s)));
  if (fresh) return fresh;

  let best: { section: Section; readAt: string } | null = null;
  for (const section of sections) {
    const row = known.get(key(section));
    if (!row) continue;
    // Дочитанный до конца раздел ждёт своих суток. Никогда не дочитанный
    // (sweptAt === null) не ждёт ничего: он и есть глубина.
    if (row.sweptAt !== null && row.sweptAt >= sweptBefore) continue;
    if (!best || row.readAt < best.readAt) best = { section, readAt: row.readAt };
  }

  return best?.section ?? null;
}

/**
 * Одна порция: десять страниц одного раздела с его закладки.
 *
 * КОНЕЦ РАЗДЕЛА — страница, не давшая ни одной новой карточки. Пустой её
 * ждать нельзя: площадка на страницу за последней отдаёт последнюю снова.
 * Поэтому первая страница порции сверяется с отпечатком предыдущей — без
 * этой сверки закладка уехала бы за конец и перечитывала бы хвост вечно.
 */
export async function crawlDeep(limitPages: number): Promise<DeepReport> {
  const report: DeepReport = {
    section: null, fromPage: 0, pages: 0, cards: 0,
    added: 0, updated: 0, priceChanged: 0, swept: false, skipped: {},
  };

  const sweptBefore =
    new Date(Date.now() - SWEEP_PAUSE_HOURS * 3_600_000).toISOString();
  const rows = await cursors();
  const section = pickDue(allSections(), rows, sweptBefore);
  if (!section) return report;

  const row = rows.find((r) => r.deal === section.deal
    && r.kind === section.kind && r.city === section.city);

  let page = row?.nextPage ?? FIRST_DEEP_PAGE;
  if (page > PAGE_LIMIT) page = FIRST_DEEP_PAGE;

  report.section = { deal: section.deal, kind: section.kind, city: section.city };
  report.fromPage = page;

  const seen = new Set<string>();
  let lastIds = row?.lastIds ?? '';
  let swept = false;

  for (let i = 0; i < limitPages; i++) {
    await pause(PAUSE_MS);

    const html = await fetchSearchPage(searchUrl(section.path, section.town, page));
    // Площадка молчит — порция кончилась, закладка остаётся где была.
    // Это не конец раздела: молчание ничего не говорит про его длину.
    if (html === null) break;

    report.pages++;
    const { cards, skipped } = parseSearchPage(html, section.deal);
    for (const [reason, n] of Object.entries(skipped)) {
      report.skipped[reason] = (report.skipped[reason] ?? 0) + n;
    }

    const ids = cards.map((c) => c.sourceId).join(',');
    const fresh = cards.filter((c) => !seen.has(c.sourceId));
    for (const c of cards) seen.add(c.sourceId);

    // Конец раздела: пусто, то же самое, что на прошлой прочитанной
    // странице, или ни одной новой карточки внутри порции.
    if (cards.length === 0 || ids === lastIds || fresh.length === 0) {
      swept = true;
      break;
    }
    lastIds = ids;

    report.cards += fresh.length;
    const saved = await saveCards(section.deal, section.kind, section.city, fresh, bumpedOf);
    report.added += saved.added;
    report.updated += saved.updated;
    report.priceChanged += saved.priceChanged;

    page++;
    if (page > PAGE_LIMIT) {
      swept = true;
      break;
    }
  }

  report.swept = swept;
  // Дочитанный раздел начинается заново с шестой страницы — первые пять
  // и так читает ночной обход. Отпечаток при этом стирается: на новом
  // круге сверять не с чем.
  await saveCursor(section, {
    nextPage: swept ? FIRST_DEEP_PAGE : page,
    lastIds: swept ? '' : lastIds,
    sweptAt: swept ? new Date().toISOString() : null,
  });

  return report;
}

/** Момент последнего поднятия: берётся от «сейчас», как пишет площадка. */
function bumpedOf(card: MarketCard): string | null {
  return card.bumpedText ? bumpedAt(card.bumpedText, Date.now()) : null;
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
