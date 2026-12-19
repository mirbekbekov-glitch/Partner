import 'server-only';
import {
  PAGE_SIZE, SECTIONS, TOWNS, bumpedAt, fetchSearchPage, foundCount,
  parseSearchPage, searchUrl, type DealType, type Kind, type MarketCard,
} from './house-kg';
import {
  OTHER_DEAL_REASON, cursors, saveCards, saveCursor, type Cursor,
} from '@/lib/db/market';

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
 * ЧЕГО ЭТО НЕ ЛЕЧИТ. Глубокие строки будут старше свежих, и цена у них
 * может быть устаревшей: её обновит только следующий круг. Рынок,
 * собранный за сутки обхода, — это рынок последних суток, а не этой
 * минуты. Зато это рынок, а не его первая страница.
 */

/**
 * Сколько страниц читаем за одну порцию.
 *
 * Двадцать пять — это около двух минут работы: страница отдаётся за
 * секунду с небольшим плюс своя пауза. Вместе с поимённой проверкой
 * (двенадцать запросов) частый прогон занимает минуты три из пятнадцати,
 * то есть запас до следующего прогона остаётся вчетверо.
 *
 * ЧТО ЭТО ЗНАЧИТ ДЛЯ ПЛОЩАДКИ: тридцать семь запросов в четверть часа,
 * то есть один запрос в двадцать четыре секунды в среднем. Для раздела,
 * где 13 600 объявлений, это немного, но и не пустяк — наращивать дальше
 * без нужды не стоит.
 *
 * ЧТО ЭТО ЗНАЧИТ ДЛЯ СРОКА: непрочитанной глубины во всех бишкекских
 * разделах около 1100 страниц. При порции в десять страниц полный круг
 * занимал примерно сутки с небольшим, при двадцати пяти — около
 * одиннадцати часов.
 */
export const DEEP_PAGES_PER_RUN = 25;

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
  /** Объявлений в разделе по словам площадки. null — не увидели. */
  found: number | null;
  /** Отброшено разбором, с причинами. */
  skipped: Record<string, number>;
};

/** Сколько страниц в разделе, если площадка назвала число объявлений. */
export function pagesOf(found: number): number {
  return Math.ceil(found / PAGE_SIZE);
}

/**
 * Сколько страниц в разделе ещё не прочитано.
 *
 * Неизвестный размер — это не ноль и не бесконечность, а «надо
 * посмотреть»: такой раздел встаёт в очередь первым. Отсюда и
 * Number.MAX_SAFE_INTEGER: не оценка глубины, а признак неизвестности.
 */
export function depthLeft(row: Cursor): number {
  if (row.found === null) return Number.MAX_SAFE_INTEGER;
  return pagesOf(row.found) - row.nextPage + 1;
}

/**
 * Какой раздел читать следующим.
 *
 * ПРАВИЛО: тот, где НЕПРОЧИТАННЫХ СТРАНИЦ БОЛЬШЕ ВСЕГО. Не «самый
 * большой» и не «по списку».
 *
 * Почему не по списку, как было сначала: первые четыре порции ушли по
 * порядку из кода, и две из них достались комнатам — 22 и 33 объявления,
 * то есть по две страницы. Глубины там нет вовсе: чтение начинается с
 * шестой страницы, а раздел кончается на второй. Полчаса работы ушло на
 * то, чтобы дважды убедиться, что читать нечего, пока бишкекские квартиры
 * с их 13 600 объявлениями ждали очереди.
 *
 * Почему не «самый большой раздел»: тогда квартиры забрали бы все порции
 * на две недели подряд, а остальное не тронулось бы вовсе. Остаток же
 * убывает по мере чтения, и очередь сама переходит к следующему, когда у
 * того непрочитанного стало больше. Все разделы при таком правиле
 * заканчиваются примерно одновременно — то есть глубина появляется везде
 * раньше, чем при любом другом порядке.
 *
 * ЧЕГО ЧИТАТЬ НЕ НАДО: раздел, у которого непрочитанных страниц не
 * осталось. Он не «дочитан» в смысле пометок — он просто короче, чем
 * окно ночного обхода, и глубокой части у него нет. Размер обновляет
 * ночной обход каждую ночь, так что выросший раздел вернётся в очередь
 * сам.
 *
 * Дочитанные до конца разделы ждут свои сутки — на случай, когда размер
 * наврал или объявления добавились между порциями.
 *
 * Отдельной чистой функцией, потому что это и есть всё решение. Проверять
 * его надо на списке закладок, а не на живой площадке.
 */
export function pickDue(
  sections: Section[],
  rows: Cursor[],
  sweptBefore: string,
): Section | null {
  const key = (s: { deal: string; kind: string; city: string }) =>
    `${s.deal}|${s.kind}|${s.city}`;
  const known = new Map(rows.map((r) => [key(r), r]));

  let best: { section: Section; left: number; readAt: string } | null = null;

  for (const section of sections) {
    const row = known.get(key(section));

    // Раздела нет в закладках — про него не известно ничего, даже
    // размера. Такой смотрим первым.
    const left = row ? depthLeft(row) : Number.MAX_SAFE_INTEGER;
    if (left <= 0) continue;

    if (row?.sweptAt !== undefined && row?.sweptAt !== null
      && row.sweptAt >= sweptBefore) continue;

    const readAt = row?.readAt ?? '';
    // Больше непрочитанного — вперёд; при равенстве вперёд идёт тот, кого
    // дольше не читали, иначе на равных остатках очередь застряла бы на
    // первом по списку.
    if (!best || left > best.left
      || (left === best.left && readAt < best.readAt)) {
      best = { section, left, readAt };
    }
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
    added: 0, updated: 0, priceChanged: 0, swept: false, found: null,
    skipped: {},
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
  let found: number | null = null;

  for (let i = 0; i < limitPages; i++) {
    await pause(PAUSE_MS);

    const html = await fetchSearchPage(searchUrl(section.path, section.town, page));
    // Площадка молчит — порция кончилась, закладка остаётся где была.
    // Это не конец раздела: молчание ничего не говорит про его длину.
    if (html === null) break;

    report.pages++;
    // Размер раздела площадка печатает на каждой странице выдачи, в том
    // числе глубокой: берём его заодно, без отдельного запроса.
    found = foundCount(html) ?? found;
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
    if (saved.otherDeal > 0) {
      report.skipped[OTHER_DEAL_REASON] =
        (report.skipped[OTHER_DEAL_REASON] ?? 0) + saved.otherDeal;
    }

    page++;
    if (page > PAGE_LIMIT) {
      swept = true;
      break;
    }
  }

  report.swept = swept;
  report.found = found;
  // Дочитанный раздел начинается заново с шестой страницы — первые пять
  // и так читает ночной обход. Отпечаток при этом стирается: на новом
  // круге сверять не с чем.
  await saveCursor(section, {
    nextPage: swept ? FIRST_DEEP_PAGE : page,
    lastIds: swept ? '' : lastIds,
    sweptAt: swept ? new Date().toISOString() : null,
    found,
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
