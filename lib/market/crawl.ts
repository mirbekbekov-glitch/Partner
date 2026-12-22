import 'server-only';
import {
  SECTIONS, TOWNS, bumpedAt, dealerUrl, fetchSearchPage, foundCount,
  parseListingPage, parseSearchPage, searchUrl, type DealType, type MarketCard,
} from './house-kg';
import { AGENCY_HOUSE_KG_DEALER } from '@/lib/agency';
import {
  markGone, marketSize, ownersWithoutDate, saveCards, saveFound,
  setListingPage, type SectionReport,
} from '@/lib/db/market';
import { now } from '@/lib/db/sql';

/**
 * Ночной обход house.kg: наполнение индекса рынка.
 *
 * ПОЧЕМУ ПО РАСПИСАНИЮ, А НЕ В МОМЕНТ ВОПРОСА. Оценка, которая ходит на
 * чужой сайт прямо при нажатии кнопки, зависит от его доступности и
 * упирается в его терпение: десять агентов — десять обходов. Раз в сутки
 * мы читаем рынок один раз для всех, а оценка считается по своей базе и
 * отвечает мгновенно. Это тот же приём, которым уже живёт перенос
 * каталога старого сайта.
 *
 * СКОЛЬКО БЕРЁМ. По пять страниц на раздел — это до двухсот свежайших
 * объявлений в каждом. Выдача площадки отсортирована по свежести, то есть
 * пять страниц покрывают всё, что появилось и поднялось за сутки, а
 * остальное у нас уже есть с прошлых прогонов. Брать всё целиком каждую
 * ночь значило бы тысячи запросов ради тех же строк.
 *
 * ПАУЗА МЕЖДУ СТРАНИЦАМИ обязательна. Сорок быстрых запросов подряд с
 * одного адреса — это поведение, от которого площадки и закрываются. Нам
 * спешить некуда: прогон ночной, и секунда на страницу ничего не стоит.
 *
 * ПОЧЕМУ «ИСЧЕЗЛО» ТЕПЕРЬ СЧИТАЕТСЯ ИНАЧЕ. До 3 декабря 2026 каждый
 * раздел после пяти прочитанных страниц объявлял исчезнувшим всё, что в
 * них не попалось. Но пять страниц — это сто объявлений из нескольких
 * тысяч: в разделе «продажа квартир в Бишкеке» площадка показывает около
 * 13 800. Всё, что сползло на шестую страницу, каждую ночь помечалось
 * мёртвым — и живых объявлений в индексе не могло стать больше ста на
 * раздел.
 *
 * Это видно по базе: 29 ноября помечено 57 исчезнувших, 30-го — 85,
 * 1 декабря — 195, 2-го — 224, 3-го — 211, и каждое из них было живым в
 * предыдущую ночь. Из двадцати четырёх проверенных вручную страниц
 * «исчезнувших» живыми оказались двадцать четыре.
 *
 * Чем это плохо не для отчёта, а для работы: медиана сегмента считается
 * по живым, то есть по сотне самых свежих объявлений вместо всего, что мы
 * собрали. Самые свежие — это в основном поднятые и перевыставленные, то
 * есть не рынок, а его витрина. Агент получал оценку по витрине и шёл с
 * ней к собственнику.
 *
 * Теперь оснований для пометки два, и оба — доказательства:
 *   1. раздел прочитан ДО КОНЦА и объявления в нём нет (маленькие села);
 *   2. мы спросили страницу объявления поимённо, и площадки её больше
 *      нет (всё остальное; этим занимается lib/market/gone.ts на частом
 *      расписании — ночной прогон и без того ходит в чужую сеть шесть
 *      раз подряд, а двести медленных запросов подряд упёрлись бы в
 *      предел времени на один вызов расписания).
 * Недочитанный раздел не доказывает ничего и не помечает ничего.
 */

/**
 * Сколько страниц объявлений читаем за прогон ради даты публикации.
 *
 * Дата нужна только поиску собственников и берётся не из выдачи, а со
 * страницы самого объявления: в выдаче написано, когда объявление
 * ПОДНЯЛИ, а не когда подали. Разница решающая — поднятое сегодня может
 * висеть с весны.
 *
 * Сорок за ночь, а не все сразу: это сорок лишних запросов к чужому
 * сайту вдобавок к обходу выдачи. Очередь разбирается за несколько
 * ночей, и спешить некуда — дата публикации не протухает.
 */
const LISTINGS_PER_RUN = 40;

/** Сколько страниц читаем в разделе за прогон. */
const PAGES_PER_SECTION = 5;

/** Пауза между запросами к площадке. */
const PAUSE_MS = 1000;

/**
 * Сколько времени обход разделов и дат публикации может занять за ночь.
 *
 * Суточный прогон делит пятнадцать минут на всё: напоминания, перенос
 * каталога, курс, обход, Threads и проверку здоровья. В обычный день
 * обход идёт около пяти минут. 22 декабря 2026 площадка отвечала по
 * двадцать секунд и дольше, обход не кончился вовсе, и платформа
 * оборвала прогон: Threads, заходы за фидом и проверка здоровья в тот
 * день не запускались. После шести минут новые разделы и даты не
 * начинаются; прочитанное к этому моменту записано.
 */
const CRAWL_BUDGET_MS = 6 * 60_000;

/**
 * Сколько ещё может занять проход по своим объявлениям сверх этого.
 *
 * Свои объявления важнее чужого рынка: по ним считается, что у агентства
 * в работе. Поэтому они не отменяются, когда разделы съели своё время, а
 * получают ещё две минуты — это четыре-пять страниц даже на медленной
 * площадке.
 */
const DEALER_EXTRA_MS = 2 * 60_000;

/**
 * Предел страниц в сводной выдаче продавца.
 *
 * Не порция, а защита от зацикливания: наших объявлений шестьдесят шесть
 * на две сделки, по двадцать на страницу — то есть четыре-пять страниц.
 * Двадцать хватит и на четырёхкратный рост.
 */
const DEALER_PAGE_LIMIT = 20;

/** Итог всего прогона. */
export type CrawlReport = {
  startedAt: string;
  sections: SectionReport[];
  /** Сколько объявлений помечено исчезнувшими в этом прогоне. */
  gone: number;
  /** Сколько живых объявлений в индексе после прогона. */
  live: number;
  /** Сколько помечено исчезнувшими за всё время. */
  goneTotal: number;
  /** Сколько объявлений собственников получили дату публикации. */
  dated: number;
  /** Проход по нашим собственным объявлениям, см. crawlDealer(). */
  dealer: DealerReport;
  /** Площадка не ответила ни на один запрос — обход ничего не сделал. */
  unreachable: boolean;
  /** Время обхода вышло раньше, чем прочитаны все разделы и даты. */
  cutShort: boolean;
};

/** Итог прохода по нашим объявлениям. */
export type DealerReport = {
  /** Страниц прочитано по обеим сделкам. */
  pages: number;
  /** Карточек разобрано. */
  cards: number;
  added: number;
  updated: number;
  priceChanged: number;
  /** Карточек, у которых вид объекта не разобрался: они НЕ записаны. */
  unknownKind: number;
  /** Отброшено разбором, с причинами. */
  skipped: Record<string, number>;
};

/**
 * Наши собственные объявления: проход по сводной выдаче продавца.
 *
 * ЗАЧЕМ ОТДЕЛЬНО ОТ ОБХОДА РЫНКА. Обход читает по пять страниц раздела —
 * это свежайшее на рынке, и наши объявления лежат в нём россыпью среди
 * чужих. Третьего декабря 2026 обход нашёл у нас одиннадцать объявлений,
 * тогда как площадка показывала шестьдесят шесть, и восемь из тех
 * одиннадцати вообще были чужими: вид продавца тогда угадывался по
 * префиксу телефона. Свои объявления нужны целиком и наверняка: по ним
 * считается, что у агентства в работе, и с ними сравнивается цена.
 *
 * ПОЧЕМУ БЕЗ markGone(). Пометка исчезнувших устроена по разделу: «в
 * разделе X города Y больше нет объявления Z». Сводная выдача ни разделом,
 * ни городом не ограничена, и позвать её отсюда значило бы объявить
 * мёртвым весь рынок всюду, где наше объявление не попалось. Исчезновение
 * наших объявлений заметит обход рынка — там, где они и лежат.
 *
 * ПОЧЕМУ БЕЗ ПРЕДЕЛА СТРАНИЦ. Их всего шестьдесят шесть на две сделки,
 * то есть четыре-пять страниц; читаем, пока выдача отдаёт карточки.
 * Предел всё же есть, но как защита от зацикливания, а не как порция.
 */
async function crawlDealer(deadline: number): Promise<DealerReport> {
  const report: DealerReport = {
    pages: 0, cards: 0, added: 0, updated: 0, priceChanged: 0,
    unknownKind: 0, skipped: {},
  };

  const deals: DealType[] = ['sale', 'rent'];

  for (const deal of deals) {
    const seen = new Set<string>();

    for (let page = 1; page <= DEALER_PAGE_LIMIT; page++) {
      if (Date.now() >= deadline) break;
      await pause(PAUSE_MS);

      const html = await fetchSearchPage(
        dealerUrl(deal, AGENCY_HOUSE_KG_DEALER, page),
      );
      if (html === null) break;

      report.pages++;
      const { cards, skipped } = parseSearchPage(html, deal);
      for (const [reason, n] of Object.entries(skipped)) {
        report.skipped[reason] = (report.skipped[reason] ?? 0) + n;
      }
      if (cards.length === 0) break;

      // Страница за последней отдаёт последнюю снова, а не пустоту:
      // без этой проверки проход крутился бы до предела страниц,
      // переписывая одни и те же строки.
      const fresh = cards.filter((card) => !seen.has(card.sourceId));
      for (const card of cards) seen.add(card.sourceId);
      if (fresh.length === 0) break;

      report.cards += fresh.length;
      // Город и вид объекта — из самой карточки: сводная выдача не знает
      // ни того, ни другого, и именно поэтому находит то, что обход по
      // списку городов и разделов пропускал.
      const saved = await saveCards(deal, null, '', fresh, bumpedOf);
      report.added += saved.added;
      report.updated += saved.updated;
      report.priceChanged += saved.priceChanged;
      report.unknownKind += saved.unknownKind;
    }
  }

  return report;
}

/**
 * Дата публикации для собственников: отдельный проход по страницам
 * объявлений.
 *
 * Идёт ПОСЛЕ обхода выдачи и только для тех, кто похож на собственника:
 * остальным эта дата не нужна, а трафик чужого сайта не бесплатный.
 */
async function datePublications(limit: number, deadline: number): Promise<number> {
  const queue = await ownersWithoutDate(limit);
  let dated = 0;

  for (const item of queue) {
    if (Date.now() >= deadline) break;
    await pause(PAUSE_MS);
    const html = await fetchSearchPage(item.url);
    if (html === null) continue;

    const page = parseListingPage(html);
    await setListingPage(item.id, page);
    if (page.postedAt) dated++;
  }

  return dated;
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Один раздел: страницы по порядку, пока они отдают карточки.
 *
 * Пустая страница останавливает раздел: дальше у площадки ничего нет, и
 * оставшиеся запросы были бы потрачены впустую.
 *
 * ПРОЧИТАН ЛИ РАЗДЕЛ ДО КОНЦА — отдельный вопрос, и от него зависит
 * право помечать исчезнувших. Признак один: страница не дала ни одной
 * новой карточки. Пустой её ждать нельзя — площадка на странице за
 * последней отдаёт последнюю снова, это уже проверено на сводной выдаче
 * продавца. Без проверки по sourceId раздел из трёх страниц выглядел бы
 * недочитанным и терял бы право на пометку, а раздел из тридцати —
 * прочитанным, если бы вдруг отдал пустоту.
 *
 * Вынесено наружу ради тестов: именно здесь принимается решение помечать
 * ли исчезнувших, и проверять его надо на разделе из тридцати страниц, а
 * не на разделе из одной.
 */
export async function crawlSection(
  deal: SectionReport['deal'],
  kind: SectionReport['kind'],
  path: string,
  city: string,
  town: number,
  startedAt: string,
): Promise<SectionReport> {
  const report: SectionReport = {
    deal, kind, city, pages: 0, cards: 0,
    added: 0, updated: 0, priceChanged: 0, gone: 0,
    exhausted: false, found: null, skipped: {},
  };

  const seen = new Set<string>();
  let exhausted = false;
  let found: number | null = null;

  for (let page = 1; page <= PAGES_PER_SECTION; page++) {
    if (page > 1) await pause(PAUSE_MS);

    const html = await fetchSearchPage(searchUrl(path, town, page));
    if (html === null) break;

    report.pages++;
    found = foundCount(html) ?? found;
    const { cards, skipped } = parseSearchPage(html, deal);
    for (const [reason, n] of Object.entries(skipped)) {
      report.skipped[reason] = (report.skipped[reason] ?? 0) + n;
    }
    if (cards.length === 0) {
      exhausted = true;
      break;
    }

    const fresh = cards.filter((card) => !seen.has(card.sourceId));
    for (const card of cards) seen.add(card.sourceId);
    if (fresh.length === 0) {
      exhausted = true;
      break;
    }

    report.cards += fresh.length;
    const saved = await saveCards(deal, kind, city, fresh, bumpedOf);
    report.added += saved.added;
    report.updated += saved.updated;
    report.priceChanged += saved.priceChanged;
  }

  // Исчезнувшие помечаются ТОЛЬКО по прочитанному до конца разделу. Было
  // достаточно `report.pages > 0` — и этого хватало, чтобы каждую ночь
  // объявлять мёртвыми две сотни живых объявлений: в большом разделе
  // прочитанные пять страниц ничего не говорят про шестую. Теперь в
  // больших разделах пометки не бывает вовсе, а отвечает за неё
  // поимённая проверка, см. verifyGone().
  // Размер раздела по словам площадки — для очереди глубокого чтения.
  // Пишется здесь, потому что обход и так видит это число на первой
  // странице: отдельного запроса не нужно, а размеры держатся свежими
  // каждую ночь, и выросший раздел сам возвращается в очередь.
  if (found !== null) {
    await saveFound({ deal, kind, city }, found);
    report.found = found;
  }

  report.exhausted = exhausted;
  if (exhausted) {
    report.gone = await markGone(deal, kind, city, startedAt);
  }

  return report;
}

/** Момент последнего поднятия: берётся от «сейчас», как пишет площадка. */
function bumpedOf(card: MarketCard): string | null {
  return card.bumpedText ? bumpedAt(card.bumpedText, Date.now()) : null;
}

/** Весь обход: все разделы по всем известным городам. */
export async function crawlMarket(
  budgetMs: number = CRAWL_BUDGET_MS,
): Promise<CrawlReport> {
  const startedAt = now();
  const sections: SectionReport[] = [];
  const deadline = Date.now() + budgetMs;
  let cutShort = false;

  outer: for (const [city, town] of Object.entries(TOWNS)) {
    for (const section of SECTIONS) {
      if (sections.length > 0) {
        // Время вышло: непрочитанные разделы подождут следующей ночи.
        // Пометки исчезнувших в них нет — она ставится только по
        // прочитанному до конца разделу, так что пропуск ничего не портит.
        if (Date.now() >= deadline) {
          cutShort = true;
          break outer;
        }
        await pause(PAUSE_MS);
      }
      sections.push(
        await crawlSection(section.deal, section.kind, section.path, city, town, startedAt),
      );
    }
  }

  // Дата публикации — только если выдача вообще читалась. Когда
  // площадка лежит, незачем долбиться к ней ещё сорок раз подряд.
  const anyPages = sections.some((s) => s.pages > 0);
  const dated = anyPages && !cutShort
    ? await datePublications(LISTINGS_PER_RUN, deadline)
    : 0;
  if (Date.now() >= deadline) cutShort = true;

  // Свои объявления — после рынка: порядок важен только тем, что
  // площадку не стоит звать двумя проходами одновременно.
  const dealer = await crawlDealer(deadline + DEALER_EXTRA_MS);

  const size = await marketSize();
  return {
    startedAt,
    sections,
    // Пометку исчезнувших здесь ставят только прочитанные до конца
    // разделы. Второе основание — поимённая проверка — живёт на частом
    // расписании, см. lib/market/gone.ts.
    gone: sections.reduce((n, s) => n + s.gone, 0),
    live: size.live,
    goneTotal: size.gone,
    dated,
    dealer,
    // Ни одна страница не прочиталась — значит площадка закрылась или
    // сменила адреса. Это отдельный ответ, а не «прогон прошёл, нашли 0»:
    // ноль по недоступности и ноль по пустому рынку лечатся по-разному.
    unreachable: sections.every((s) => s.pages === 0) && dealer.pages === 0,
    cutShort,
  };
}
