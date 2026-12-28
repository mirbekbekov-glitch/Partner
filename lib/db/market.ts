import 'server-only';
import { all, batch, from_now, newId, now, one, run, stmt } from './sql';
import { searchText } from './normalize';
import { MINOR } from './money';
import type { DealType, Kind, MarketCard } from '@/lib/market/house-kg';
import type { PlacePick } from '@/lib/market/bishkek-places';
import { conditionOf, noveltyOf, type Condition, type Novelty } from '@/lib/market/house-attrs';
import {
  AREA_SPREAD, closest, rateFromPairs, sameFloor, valuate, withoutAbsurd,
  type Comparable, type Valuation, type Widening,
} from '@/lib/market/valuation';
import { resembleAll, type Resemblance } from '@/lib/market/duplicate';
import { rank, type OwnerLead } from '@/lib/market/owners';
import { AGENCY_NAME } from '@/lib/agency';
import {
  lalafoRows, lalafoOwnerRows, lalafoPriceHistory,
  lalafoCities, lalafoRatePairs,
} from './lalafo';

/**
 * Индекс рынка: запись наблюдений за чужими объявлениями.
 *
 * ПОЧЕМУ ЗДЕСЬ МОЖНО ПРАВИТЬ, А В ИМПОРТЕ КАТАЛОГА НЕЛЬЗЯ. Правило
 * «импорт только заводит и никогда не правит» (lib/db/catalog-import.ts)
 * защищает РАБОТУ АГЕНТА: карточку объекта уточнили руками, и ночной
 * прогон не вправе её затирать.
 *
 * Здесь работы агента нет и быть не может. Эти строки — наблюдения:
 * никто их не редактирует, у них нет хозяина, и смысл у них ровно один —
 * говорить, что на рынке сейчас. Поэтому обход ОБЯЗАН обновлять цену и
 * сигналы: не обновив, мы бы считали медиану по прошлогодним ценам.
 *
 * Что при этом не затирается никогда: first_seen_at («когда увидели
 * впервые», из него считается «висит давно») и история цен, в которую
 * можно только дописать.
 */

/** Площадка-источник. Пока одна; вторая добавится строкой, а не ветвлением. */
export const HOUSE_KG = 'house.kg';

/** Итог одного прогона по разделу. */
export type SectionReport = {
  deal: DealType;
  kind: Kind;
  city: string;
  /** Страниц прочитано. */
  pages: number;
  /** Карточек разобрано. */
  cards: number;
  /** Заведено впервые. */
  added: number;
  /** Уже было — обновлено. */
  updated: number;
  /** У скольких цена отличалась от прошлой. */
  priceChanged: number;
  /** Помечено исчезнувшими в этом прогоне. */
  gone: number;
  /**
   * Раздел прочитан до конца — то есть отсутствие в нём объявления
   * что-то значит. В больших разделах всегда false: пять страниц из
   * нескольких сотен ничего не доказывают.
   */
  exhausted: boolean;
  /** Объявлений в разделе по словам площадки. null — не увидели. */
  found: number | null;
  /** Отброшено разбором, с причинами. */
  skipped: Record<string, number>;
};

type Existing = {
  id: string;
  deal_type: DealType;
  price_usd_minor: number | null;
  price_kgs_minor: number | null;
};

/** Цена в минорные единицы; её отсутствие остаётся отсутствием. */
function minorOf(value: number | null): number | null {
  return value === null ? null : Math.round(value * MINOR);
}

/** Причина в отчёте обхода для карточек, пропущенных из-за другой сделки. */
export const OTHER_DEAL_REASON = 'записано раньше с другим видом сделки';

/**
 * Запись карточек одного раздела.
 *
 * Одним батчем на раздел, а не запросом на карточку: D1 выполняет батч
 * транзакцией, и прогон, оборвавшийся посередине, не оставит половину
 * раздела записанной, а половину — нет.
 */
export async function saveCards(
  deal: DealType,
  kind: Kind | null,
  city: string,
  cards: MarketCard[],
  bumpedAtOf: (card: MarketCard) => string | null,
): Promise<{
  added: number; updated: number; priceChanged: number; unknownKind: number;
  otherDeal: number;
}> {
  if (cards.length === 0) {
    return { added: 0, updated: 0, priceChanged: 0, unknownKind: 0, otherDeal: 0 };
  }

  const ids = cards.map((c) => c.sourceId);
  const known = new Map<string, Existing>();

  // Читаем порциями: список «?, ?, ?» на тысячу значений SQLite не примет.
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const rows = await all<Existing & { source_id: string }>(
      `select id, source_id, deal_type, price_usd_minor, price_kgs_minor
         from market_listings
        where source = ? and source_id in (${chunk.map(() => '?').join(', ')})`,
      HOUSE_KG,
      ...chunk,
    );
    for (const row of rows) known.set(row.source_id, row);
  }

  const at = now();
  const statements = [];
  let added = 0;
  let updated = 0;
  let priceChanged = 0;
  let unknownKind = 0;
  let otherDeal = 0;

  for (const card of cards) {
    // Вид раздела важнее разобранного заголовка: в разделе он известен из
    // адреса и ошибиться не может. Сводная выдача одного продавца раздела
    // не имеет и передаёт null — тогда вид берётся из карточки, а
    // неразобранная карточка пропускается: записать «квартиру» наугад
    // хуже, чем не записать, потому что по виду считается медиана рынка.
    const cardKind = kind ?? card.kind;
    if (!cardKind) {
      unknownKind++;
      continue;
    }

    const usdMinor = minorOf(card.priceUsd);
    const kgsMinor = minorOf(card.priceKgs);
    const was = known.get(card.sourceId);

    // Объявление уже записано с ДРУГИМ видом сделки — пропускаем, не
    // трогая строку. Так было 12 декабря 2026: в глубине раздела «продажа
    // квартир» попалось объявление, записанное раньше арендой. Обновление
    // ставило ему пустой срок аренды при сделке «аренда», база отвергала
    // это ограничением, и вся порция падала. Закладка при этом не
    // сдвигалась, и расписание каждые четверть часа упиралось в ту же
    // страницу — глубокое чтение встало целиком.
    //
    // Почему не перевести строку в новую сделку: цена, разобранная как
    // продажа, и цена аренды в одной истории дали бы ложное «цена
    // изменилась», а карточка аренды без срока с двумя валютами
    // разбирается и как продажа — строка прыгала бы между сделками от
    // обхода к обходу. Первая запись остаётся, расхождение видно в отчёте.
    if (was && was.deal_type !== deal) {
      otherDeal++;
      continue;
    }

    if (was) {
      updated++;
      statements.push(stmt(
        `update market_listings
            set url = ?, city = ?, address = ?, rooms = ?, area = ?,
                floor = ?, floors_total = ?,
                price_usd_minor = ?, price_kgs_minor = ?, rent_period = ?,
                seller_kind = ?, seller_name = ?,
                views = ?, favorites = ?, bumped = ?, bumped_text = ?,
                bumped_at = ?, market_note = ?, search_text = ?,
                last_seen_at = ?, gone_at = null,
                condition_code = coalesce(?, condition_code),
                serie_code = coalesce(?, serie_code),
                build_year = coalesce(?, build_year),
                place_code = coalesce(?, place_code)
          where id = ?`,
        card.url, card.city ?? city, card.address, card.rooms, card.area,
        card.floor, card.floorsTotal,
        usdMinor, kgsMinor, card.period,
        card.sellerKind, card.sellerName,
        card.views, card.favorites, card.bumped ? 1 : 0, card.bumpedText,
        bumpedAtOf(card), card.marketNote,
        searchText(card.address, card.city ?? city),
        at,
        // Не прочиталось — прежнее остаётся: перевёрстка площадки не
        // должна за ночь стереть состояние у всего рынка.
        card.attrs.condition, card.attrs.serie, card.attrs.year, card.attrs.place,
        was.id,
      ));

      // Строка в историю — ТОЛЬКО при изменении цены. Иначе ежедневный
      // прогон за год дал бы 365 одинаковых строк на объявление и ни
      // одного факта сверх первой.
      if (was.price_usd_minor !== usdMinor || was.price_kgs_minor !== kgsMinor) {
        priceChanged++;
        statements.push(stmt(
          `insert into market_prices
             (id, listing_id, price_usd_minor, price_kgs_minor, rent_period, seen_at)
           values (?, ?, ?, ?, ?, ?)`,
          newId(), was.id, usdMinor, kgsMinor, card.period, at,
        ));
      }
      continue;
    }

    added++;
    const id = newId();
    statements.push(stmt(
      `insert into market_listings
         (id, source, source_id, url, deal_type, kind, city, address,
          rooms, area, floor, floors_total,
          price_usd_minor, price_kgs_minor, rent_period,
          seller_kind, seller_name, views, favorites,
          bumped, bumped_text, bumped_at, market_note, search_text,
          first_seen_at, last_seen_at, condition_code, serie_code, build_year,
          place_code)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, HOUSE_KG, card.sourceId, card.url, deal, cardKind,
      card.city ?? city, card.address,
      card.rooms, card.area, card.floor, card.floorsTotal,
      usdMinor, kgsMinor, card.period,
      card.sellerKind, card.sellerName, card.views, card.favorites,
      card.bumped ? 1 : 0, card.bumpedText, bumpedAtOf(card), card.marketNote,
      searchText(card.address, card.city ?? city),
      at, at, card.attrs.condition, card.attrs.serie, card.attrs.year,
      card.attrs.place,
    ));

    // Первая цена пишется сразу: иначе у объявления, которое больше
    // никогда не подешевеет, истории не будет вовсе, и сравнивать
    // будущее снижение станет не с чем.
    statements.push(stmt(
      `insert into market_prices
         (id, listing_id, price_usd_minor, price_kgs_minor, rent_period, seen_at)
       values (?, ?, ?, ?, ?, ?)`,
      newId(), id, usdMinor, kgsMinor, card.period, at,
    ));
  }

  // Батч режется на части: у D1 есть предел числа команд в одной
  // транзакции, а раздел на десяти страницах даёт до восьмисот команд.
  for (let i = 0; i < statements.length; i += 100) {
    await batch(statements.slice(i, i + 100));
  }

  return { added, updated, priceChanged, unknownKind, otherDeal };
}

/**
 * Пометить исчезнувшие: кого не видели в этом прогоне.
 *
 * Строка НЕ УДАЛЯЕТСЯ. Исчезнувшее объявление — это факт о рынке
 * («продали, сняли или кончился срок»), и в оценке оно ещё пригодится:
 * проданное по известной цене честнее говорит о рынке, чем висящее.
 *
 * Снимается пометка сама: если объявление снова попадётся в выдаче,
 * обновление ставит gone_at = null.
 *
 * ЗВАТЬ ТОЛЬКО ПОСЛЕ ПОЛНОСТЬЮ ПРОЧИТАННОГО РАЗДЕЛА. Основание здесь —
 * «в разделе больше нет», и оно верно лишь тогда, когда раздел прочитан
 * до конца. Если прочитаны пять страниц из тридцати, эта функция
 * объявит мёртвыми двадцать пять страниц живого рынка: ровно это и
 * происходило до 3 декабря 2026, см. lib/market/crawl.ts. Для
 * недочитанных разделов ответ даёт не выдача, а сама страница
 * объявления — staleListings() и confirmGone().
 */
export async function markGone(
  deal: DealType,
  kind: Kind,
  city: string,
  startedAt: string,
): Promise<number> {
  const rows = await all<{ id: string }>(
    `select id from market_listings
      where source = ? and deal_type = ? and kind = ? and city = ?
        and gone_at is null and last_seen_at < ?`,
    HOUSE_KG, deal, kind, city, startedAt,
  );

  if (rows.length === 0) return 0;

  const at = now();
  const statements = rows.map((r) =>
    stmt(`update market_listings set gone_at = ? where id = ?`, at, r.id));

  for (let i = 0; i < statements.length; i += 100) {
    await batch(statements.slice(i, i + 100));
  }
  return rows.length;
}

/**
 * Объявления, про которые пора спросить площадку поимённо.
 *
 * ЗАЧЕМ ОЧЕРЕДЬ. Пометка «исчезло» по отсутствию в выдаче работает
 * только там, где выдача прочитана целиком. В Бишкеке она не прочитана:
 * мы берём пять страниц из нескольких сотен, и всё, что глубже, из
 * выдачи «пропадает», оставаясь живым. Поимённая проверка — это
 * единственное доказательство, которое у нас есть, и очередь нужна,
 * чтобы раскладывать её по ночам: запросов столько же, сколько строк.
 *
 * ПОРЯДОК: кого дольше всех не видели — тот первый. Такая строка самая
 * подозрительная и одновременно самая вредная для оценки: если
 * объявление и правда снято месяц назад, его цена всё это время стоит в
 * медиане как действующая.
 */
export async function staleListings(
  limit: number,
  before: string,
): Promise<Array<{ id: string; url: string }>> {
  return all<{ id: string; url: string }>(
    `select id, url from market_listings
      where source = ? and gone_at is null and last_seen_at < ?
      order by last_seen_at asc
      limit ?`,
    HOUSE_KG, before, limit,
  );
}

/**
 * Площадка сказала, что объявления больше нет.
 *
 * Отдельно от markGone(), потому что это другое основание: не «не
 * попалось в выдаче», а «спросили прямо, и страницы нет».
 */
export async function confirmGone(id: string): Promise<void> {
  await run(`update market_listings set gone_at = ? where id = ?`, now(), id);
}

/**
 * Объявление живо: страница на месте.
 *
 * Дата последней встречи обновляется, хотя в выдаче объявление и не
 * попадалось: встреча — это «мы знаем, что оно есть», а не «оно было на
 * первых пяти страницах». Иначе одна и та же строка вставала бы в начало
 * очереди каждую ночь и съедала бы её целиком.
 *
 * Цена при этом НЕ обновляется: страница объявления читается ради одного
 * вопроса, а цену мы берём из выдачи, где её разбор проверен тестами.
 * Значит у глубокой строки цена может быть устаревшей — и это честнее,
 * чем разобрать её вторым, непроверенным способом.
 */
export async function touchSeen(id: string): Promise<void> {
  await run(`update market_listings set last_seen_at = ? where id = ?`, now(), id);
}

/** Закладка глубокого чтения одного раздела. */
export type Cursor = {
  deal: DealType;
  kind: Kind;
  city: string;
  /** С какой страницы продолжать. */
  nextPage: number;
  /** Отпечаток последней прочитанной страницы: sourceId через запятую. */
  lastIds: string;
  /** Когда раздел последний раз дочитали до конца. */
  sweptAt: string | null;
  /** Когда разделу последний раз уделяли внимание. */
  readAt: string;
  /** Объявлений в разделе по словам площадки. null — не спрашивали. */
  found: number | null;
};

/**
 * Дата «глубокой порции не было ни разу».
 *
 * Строкой, а не null, нарочно: поле участвует в сортировке очереди, и
 * пустая дата сортировалась бы по-разному в разных местах. Эта
 * сортируется раньше любой настоящей, и читается как то, чем является.
 */
export const NEVER_READ = '1970-01-01T00:00:00.000Z';

/** Все закладки: какой раздел читать следующим, решает lib/market/deep.ts. */
export async function cursors(): Promise<Cursor[]> {
  const rows = await all<{
    deal_type: DealType; kind: Kind; city: string; next_page: number;
    last_ids: string; swept_at: string | null; read_at: string;
    found: number | null;
  }>(
    `select deal_type, kind, city, next_page, last_ids, swept_at, read_at, found
       from market_cursors where source = ?`,
    HOUSE_KG,
  );
  return rows.map((r) => ({
    deal: r.deal_type, kind: r.kind, city: r.city, nextPage: r.next_page,
    lastIds: r.last_ids, sweptAt: r.swept_at, readAt: r.read_at,
    found: r.found,
  }));
}

/**
 * Записать размер раздела, не трогая закладку.
 *
 * Зовётся из ночного обхода: он читает первую страницу каждого раздела и
 * всё равно видит «Найдено N объявлений». Значит размеры держатся
 * свежими без единого лишнего запроса, и выросший раздел снова получает
 * глубину.
 *
 * Новая строка заводится с датой NEVER_READ: размер известен, а глубокой
 * порции не было — в очереди такой раздел должен идти впереди читанных.
 */
export async function saveFound(
  key: { deal: DealType; kind: Kind; city: string },
  found: number,
): Promise<void> {
  await run(
    `insert into market_cursors
       (source, deal_type, kind, city, next_page, last_ids, swept_at, read_at, found)
     values (?, ?, ?, ?, ?, '', null, ?, ?)
     on conflict (source, deal_type, kind, city) do update
        set found = excluded.found`,
    HOUSE_KG, key.deal, key.kind, key.city, 6, NEVER_READ, found,
  );
}

/**
 * Передвинуть закладку.
 *
 * Пишется ВСЕГДА, даже когда порция ничего не прочитала: иначе раздел,
 * на котором площадка молчит, выбирался бы следующим бесконечно, а
 * остальные не читались бы никогда.
 */
export async function saveCursor(
  key: { deal: DealType; kind: Kind; city: string },
  next: {
    nextPage: number; lastIds: string; sweptAt: string | null;
    /** Размер раздела, если порция его видела. null — оставить прежний. */
    found?: number | null;
  },
): Promise<void> {
  const at = now();
  await run(
    `insert into market_cursors
       (source, deal_type, kind, city, next_page, last_ids, swept_at, read_at, found)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?)
     on conflict (source, deal_type, kind, city) do update
        set next_page = excluded.next_page,
            last_ids  = excluded.last_ids,
            swept_at  = coalesce(excluded.swept_at, market_cursors.swept_at),
            read_at   = excluded.read_at,
            found     = coalesce(excluded.found, market_cursors.found)`,
    HOUSE_KG, key.deal, key.kind, key.city,
    next.nextPage, next.lastIds, next.sweptAt, at, next.found ?? null,
  );
}

/** Сколько объявлений в индексе сейчас — для отчёта прогона. */
export async function marketSize(): Promise<{ live: number; gone: number }> {
  const rows = await all<{ gone: number; n: number }>(
    `select case when gone_at is null then 0 else 1 end as gone, count(*) as n
       from market_listings group by 1`,
  );
  return {
    live: rows.find((r) => r.gone === 0)?.n ?? 0,
    gone: rows.find((r) => r.gone === 1)?.n ?? 0,
  };
}

/** Что оцениваем. */
export type ValueSpec = {
  deal: DealType;
  kind: Kind;
  city: string;
  /** Район или ориентир словами — как агент его называет. */
  zone: string | null;
  rooms: number | null;
  area: number;
  /** В какой валюте нужен ответ. */
  currency: 'USD' | 'KGS';
  /** Для аренды: месячная или посуточная. */
  period: 'month' | 'day' | null;
  floor?: number | null;
  condition?: Condition | null;
  novelty?: Novelty | null;
  /** Место из списка — точнее, чем zone словами. */
  place?: PlacePick | null;
};

/** Почему оценки нет. Отказ — это ответ, а не пустота. */
export type NoValue =
  | 'нет площади'
  | 'индекс пуст'
  | 'мало похожих';

export type EstimateResult = {
  valuation: Valuation | null;
  reason: NoValue | null;
  /** Курс, по которому приводились валюты. null — приведения не было. */
  rate: number | null;
  /** Сколько объявлений вообще было в сегменте до сужения. */
  pool: number;
  /** У скольких из них известны состояние и возраст дома. */
  described?: { condition: number; novelty: number; place: number };
};

/**
 * Сколько дней объявление считается годным для сравнения.
 *
 * Полгода — не «чем больше, тем лучше». Рынок Бишкека за год двигался на
 * заметные проценты, и позапрошлогодняя цена говорит о позапрошлом годе.
 * Но и месяц брать нельзя: по редкой связке за месяц наберётся три
 * объявления, а на трёх медианы не бывает.
 */
const FRESH_DAYS = 180;

type Row = {
  id: string;
  url: string;
  price_usd_minor: number | null;
  price_kgs_minor: number | null;
  area: number;
  rooms: number | null;
  address: string | null;
  seller_kind: 'owner' | 'agency' | 'unknown';
  bumped_at: string | null;
  posted_at: string | null;
  first_seen_at: string | null;
  search_text: string;
  // У лалафо этих полей нет вовсе.
  floor?: number | null;
  condition_code?: number | null;
  serie_code?: number | null;
  build_year?: number | null;
  place_code?: number | null;
};

/**
 * Курс по самим объявлениям: медиана отношения цен там, где площадка
 * назвала обе валюты. Подробно — в lib/market/valuation.ts.
 *
 * Берём пары из обеих площадок — больше данных, точнее медиана.
 */
export async function observedRate(): Promise<number | null> {
  const rows = await all<{ price_usd_minor: number; price_kgs_minor: number }>(
    `select price_usd_minor, price_kgs_minor
       from market_listings
      where price_usd_minor is not null and price_kgs_minor is not null
        and gone_at is null
      limit 2000`,
  );
  const lalafoPairs = await lalafoRatePairs();
  return rateFromPairs([
    ...rows.map((r) => ({ usdMinor: r.price_usd_minor, kgsMinor: r.price_kgs_minor })),
    ...lalafoPairs,
  ]);
}

/** Цена строки в нужной валюте; при нехватке — приведение по курсу. */
function priceIn(row: Row, currency: 'USD' | 'KGS', rate: number | null): number | null {
  if (currency === 'USD') {
    if (row.price_usd_minor !== null) return row.price_usd_minor;
    if (row.price_kgs_minor !== null && rate) return Math.round(row.price_kgs_minor / rate);
    return null;
  }
  if (row.price_kgs_minor !== null) return row.price_kgs_minor;
  if (row.price_usd_minor !== null && rate) return Math.round(row.price_usd_minor * rate);
  return null;
}

/**
 * История цены для показанных аналогов.
 *
 * Только для них: выборка бывает в полтысячи строк, а в таблице стоит
 * десяток, и остальным история цены не нужна ни для медианы, ни для
 * вывода. Один запрос на пачку, а не запрос на строку.
 *
 * Сравнивается ПЕРВАЯ известная цена с последней, а не соседние шаги:
 * агенту важно, на сколько продавец уже уступил от своей начальной
 * цены, — это и есть довод в разговоре. Промежуточные колебания сюда не
 * попадают нарочно: «снижалась на 7%» проверяемо, «снижалась трижды» без
 * сумм ничего не говорит.
 *
 * СРАВНИВАЕТСЯ ОДНО С ОДНИМ, И ЭТО НЕ ПЕДАНТИЗМ. Цена в истории лежит в
 * двух валютах, и у аренды почти всегда названа только сомовая. Если
 * площадка в какой-то день начала отдавать по объявлению доллар вместо
 * сома, наивное «доллар, а если его нет — сом» сравнило бы сомы с
 * долларами и объявило бы падение на 98% там, где цена не менялась.
 * Поэтому валюта должна совпадать на обоих концах, иначе признак
 * молчит. На живой базе таких объявлений сейчас ноль, и проверка стоит,
 * чтобы их появление не превратилось в довод для собственника.
 *
 * СМЕНА ВАЛЮТЫ У САМОГО ОБЪЯВЛЕНИЯ — тоже не изменение цены. Найдено на
 * живой базе: дом в аренду записан как 3 503 600 сом, через два дня —
 * 40 000 сом. Это не скидка в 98%, а хозяин переключил на house.kg
 * валюту: отношение равно курсу доллара. Такое отношение к цене
 * отношения не имеет, и мы о нём молчим.
 *
 * СРОК АРЕНДЫ должен совпадать тоже: «63 000 в месяц» и «2 200 в сутки»
 * это не падение на 97%. У строк, записанных до того, как срок стал
 * сохраняться в историю, он пуст — такие считаем сравнимыми, потому что
 * иначе признак замолчал бы на всей нынешней базе, а курсовая проверка
 * выше ловит худший случай и здесь.
 *
 * Строки лалафо история не получает: у неё своя таблица цен, и пока
 * признак свежести по ней просто молчит о цене, а не врёт о ней.
 */
async function withPriceTrend(
  used: Comparable[],
  rate: number | null,
): Promise<Comparable[]> {
  if (used.length === 0) return used;

  type Point = {
    usd: number | null; kgs: number | null; period: string | null;
  };
  const first = new Map<string, Point>();
  const last = new Map<string, Point>();
  const ids = used.map((c) => c.id);

  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const rows = await all<{
      listing_id: string; usd: number | null; kgs: number | null;
      rent_period: string | null;
    }>(
      `select listing_id, price_usd_minor as usd, price_kgs_minor as kgs, rent_period
         from market_prices
        where listing_id in (${chunk.map(() => '?').join(', ')})
        order by seen_at`,
      ...chunk,
    );
    for (const r of rows) {
      const point: Point = { usd: r.usd, kgs: r.kgs, period: r.rent_period };
      if (!first.has(r.listing_id)) first.set(r.listing_id, point);
      last.set(r.listing_id, point);
    }
  }

  return used.map((c) => {
    const was = first.get(c.id);
    const now = last.get(c.id);
    if (!was || !now) return c;

    // Срок аренды сменился — цены несравнимы.
    if (was.period !== null && now.period !== null && was.period !== now.period) return c;

    // Одна валюта на обоих концах, иначе молчим.
    let from: number | null = null;
    let to: number | null = null;
    if (was.usd !== null && now.usd !== null) { from = was.usd; to = now.usd; }
    else if (was.usd === null && now.usd === null) { from = was.kgs; to = now.kgs; }
    if (from === null || to === null || from <= 0 || to <= 0 || from === to) return c;

    // Отношение, равное курсу, — это переключённая валюта, а не скидка.
    if (rate && rate > 1) {
      const ratio = from > to ? from / to : to / from;
      if (Math.abs(ratio - rate) / rate < 0.05) return c;
    }

    const percent = Math.round((Math.abs(to - from) / from) * 100);
    // Меньше процента — это округление площадки или скачок курса, а не
    // решение продавца: называть такое изменением цены значило бы дать
    // агенту довод, который рассыплется при первой проверке.
    if (percent < 1) return c;
    return to < from
      ? { ...c, dropPercent: percent }
      : { ...c, risePercent: percent };
  });
}

/**
 * Оценка объекта по сопоставимым.
 *
 * Выборка сужается ЛЕСТНИЦЕЙ: сперва тот же район и та же комнатность,
 * и только если объявлений не набралось — шаг за шагом шире. Насколько
 * пришлось отойти, возвращается наружу и показывается агенту: оценка «по
 * шести квартирам в том же районе» и «по сорока по всему городу» — это
 * разные оценки, и выдавать их одинаково было бы обманом.
 */
export async function estimate(spec: ValueSpec): Promise<EstimateResult> {
  if (!(spec.area > 0)) {
    return { valuation: null, reason: 'нет площади', rate: null, pool: 0 };
  }

  const since = from_now(-FRESH_DAYS * 24 * 3600_000);
  const rate = await observedRate();

  const houseRows = await all<Row>(
    `select id, url, price_usd_minor, price_kgs_minor, area, rooms, address,
            seller_kind, bumped_at, posted_at, first_seen_at, search_text,
            floor, condition_code, serie_code, build_year, place_code
       from market_listings
      where source = ? and deal_type = ? and kind = ? and city = ?
        and gone_at is null and area is not null and last_seen_at >= ?
        and (? is null or rent_period = ?)`,
    HOUSE_KG, spec.deal, spec.kind, spec.city, since,
    spec.period, spec.period,
  );
  const lalafo = await lalafoRows(spec.deal, spec.kind, spec.city, since, spec.period);
  const rows: Row[] = [...houseRows, ...(lalafo as Row[])];

  if (rows.length === 0) {
    return { valuation: null, reason: 'индекс пуст', rate, pool: 0 };
  }

  const pool: Comparable[] = [];
  for (const row of rows) {
    const priceMinor = priceIn(row, spec.currency, rate);
    if (priceMinor === null || priceMinor <= 0) continue;
    pool.push({
      id: row.id,
      url: row.url,
      priceMinor,
      area: row.area,
      rooms: row.rooms,
      address: row.address,
      sellerKind: row.seller_kind,
      bumpedAt: row.bumped_at,
      // «—» означает «на страницу ходили, даты там нет»: такую дату
      // считать публикацией нельзя, иначе объявление окажется поданным
      // в начале эпохи.
      postedAt: row.posted_at === '—' ? null : row.posted_at,
      firstSeenAt: row.first_seen_at,
      dropPercent: 0,
      risePercent: 0,
      floor: row.floor ?? null,
      condition: conditionOf(row.condition_code ?? null),
      novelty: noveltyOf(row.build_year ?? null, row.serie_code ?? null),
      year: row.build_year ?? null,
      place: row.place_code ?? null,
    });
  }

  const zoneKey = spec.zone ? searchText(spec.zone) : '';
  const byStreet = (c: Comparable) =>
    zoneKey === '' || searchText(c.address).includes(zoneKey);
  const codes = spec.place?.codes;
  const wider = new Set([...(codes ?? []), ...(spec.place?.near ?? []).map((p) => p.id)]);
  const byZone = (c: Comparable) =>
    byStreet(c) && (!codes || (c.place !== null && codes.has(c.place)));
  const byNear = (c: Comparable) => c.place !== null && wider.has(c.place);
  const nearby = (spec.place?.near.length ?? 0) > 0;

  const low = spec.area * (1 - AREA_SPREAD);
  const high = spec.area * (1 + AREA_SPREAD);
  const byArea = (c: Comparable) => c.area >= low && c.area <= high;

  const sameRooms = (c: Comparable) => spec.rooms === null || c.rooms === spec.rooms;
  const nearRooms = (c: Comparable) =>
    spec.rooms === null || (c.rooms !== null && Math.abs(c.rooms - spec.rooms) <= 1);

  // Этаж, состояние и возраст дома отбирают, только если их назвали.
  // Объявление, где поле не указано, под названное условие не подходит.
  const floor = spec.floor ?? null;
  const byFloor = (c: Comparable) => floor === null || sameFloor(floor, c.floor);
  const byState = (c: Comparable) => !spec.condition || c.condition === spec.condition;
  const byAge = (c: Comparable) => !spec.novelty || c.novelty === spec.novelty;

  const described = {
    condition: pool.filter((c) => c.condition !== null).length,
    novelty: pool.filter((c) => c.novelty !== null).length,
    place: pool.filter((c) => c.place !== null).length,
  };

  type Pick = (c: Comparable) => boolean;
  const every = (...picks: Pick[]): Pick => (c) => picks.every((p) => p(c));
  const relaxed = {
    floor: floor === null ? [] : ['этаж'],
    state: spec.condition ? ['состояние'] : [],
    age: spec.novelty ? ['возраст дома'] : [],
  };

  // Лестница: от точного к широкому. Первая ступень, на которой
  // объявлений хватило, и становится ответом. Этаж уступает первым — он
  // двигает цену слабее всего; состояние и возраст держатся дольше
  // района и комнатности: ПСО по всему городу ближе к ПСО, чем ремонт
  // на той же улице.
  const ladder: Array<{ widening: Widening; relaxed: string[]; pick: Pick }> = [
    { widening: 'точно', relaxed: [], pick: every(byZone, sameRooms, byArea, byState, byAge, byFloor) },
    { widening: 'точно', relaxed: relaxed.floor, pick: every(byZone, sameRooms, byArea, byState, byAge) },
    ...(nearby ? [
      { widening: 'соседние' as const, relaxed: [], pick: every(byNear, sameRooms, byArea, byState, byAge, byFloor) },
      { widening: 'соседние' as const, relaxed: relaxed.floor, pick: every(byNear, sameRooms, byArea, byState, byAge) },
    ] : []),
    { widening: 'без района', relaxed: [], pick: every(sameRooms, byArea, byState, byAge, byFloor) },
    { widening: 'без района', relaxed: relaxed.floor, pick: every(sameRooms, byArea, byState, byAge) },
    { widening: 'комнаты ±1', relaxed: relaxed.floor, pick: every(nearRooms, byArea, byState, byAge) },
    { widening: 'без комнат', relaxed: relaxed.floor, pick: every(byArea, byState, byAge) },
    { widening: 'без района', relaxed: [...relaxed.floor, ...relaxed.age], pick: every(sameRooms, byArea, byState) },
    { widening: 'без района', relaxed: [...relaxed.floor, ...relaxed.state], pick: every(sameRooms, byArea, byAge) },
    ...([
      ['точно', every(byZone, sameRooms, byArea)],
      ...(nearby ? [['соседние', every(byNear, sameRooms, byArea)] as [Widening, Pick]] : []),
      ['без района', every(sameRooms, byArea)],
      ['комнаты ±1', every(nearRooms, byArea)],
      ['без комнат', byArea],
      ['широко', () => true],
    ] as Array<[Widening, Pick]>).map(([widening, pick]) => ({
      widening, pick, relaxed: [...relaxed.floor, ...relaxed.state, ...relaxed.age],
    })),
  ];

  for (const step of ladder) {
    const picked = withoutAbsurd(pool.filter(step.pick));
    const valuation = valuate(picked, spec.area, step.widening, step.relaxed);
    if (valuation) {
      valuation.used = await withPriceTrend(
        closest(valuation.used, spec.area, spec.rooms, floor), rate,
      );
      return { valuation, reason: null, rate, pool: pool.length, described };
    }
  }

  return { valuation: null, reason: 'мало похожих', rate, pool: pool.length };
}

/** Города, по которым в индексе вообще что-то есть (обе площадки). */
export async function marketCities(): Promise<string[]> {
  const rows = await all<{ city: string; n: number }>(
    `select city, count(*) as n from market_listings
      where gone_at is null group by city
     union all
     select city, count(*) as n from lalafo_listings
      where gone_at is null group by city`,
  );
  const totals = new Map<string, number>();
  for (const r of rows) totals.set(r.city, (totals.get(r.city) ?? 0) + r.n);
  return [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}

/** Когда индекс обновлялся в последний раз (обе площадки). */
export async function marketUpdatedAt(): Promise<string | null> {
  const row = await one<{ at: string | null }>(
    `select max(t) as at from (
       select max(last_seen_at) as t from market_listings
       union all
       select max(last_seen_at) as t from lalafo_listings
     )`,
  );
  return row?.at ?? null;
}

/**
 * Что из нашего объекта уже висит на площадке.
 *
 * Отбор здесь широкий нарочно: сузить до «тот же адрес» нельзя — адрес
 * агент и площадка пишут по-разному («Чуй 120» и «ул. Чүй 120/1»).
 * Поэтому база отдаёт всё, что подходит по виду, городу и площади, а
 * сличением занимается lib/market/duplicate.ts, где признаки
 * перечислимы и проверяемы.
 *
 * Типы, которых обход не берёт (коммерция, гараж, таунхаус), сравнивать
 * не с чем: возвращается пусто, и страница об этом говорит прямо.
 */
export async function marketLookalikes(ours: {
  kind: string;
  deal_type: string;
  city: string;
  address: string;
  zone: string | null;
  rooms: number | null;
  area: number | null;
  floor: number | null;
  price: number;
  currency: string;
}): Promise<{ found: Resemblance[]; comparable: boolean }> {
  const KNOWN: string[] = ['flat', 'room', 'house', 'land', 'commercial'];
  if (!KNOWN.includes(ours.kind)) return { found: [], comparable: false };

  // Площадь гуляет: площадка округляет, агент пишет по документам.
  // Пятнадцать процентов — это запас на такое расхождение, а не на
  // «похожий объект»: похожесть решается уже сличением.
  const low = ours.area === null ? null : ours.area * 0.85;
  const high = ours.area === null ? null : ours.area * 1.15;

  const rows = await all<{
    id: string; url: string; address: string | null; rooms: number | null;
    area: number | null; floor: number | null;
    price_usd_minor: number | null; price_kgs_minor: number | null;
    seller_kind: 'owner' | 'agency' | 'unknown'; seller_name: string | null;
    bumped_at: string | null;
  }>(
    `select id, url, address, rooms, area, floor,
            price_usd_minor, price_kgs_minor, seller_kind, seller_name, bumped_at
       from market_listings
      where source = ? and deal_type = ? and kind = ? and city = ?
        and gone_at is null
        and (? is null or (area is not null and area between ? and ?))
      limit 500`,
    HOUSE_KG, ours.deal_type, ours.kind, ours.city,
    low, low, high,
  );

  const rate = await observedRate();

  return {
    comparable: true,
    found: resembleAll(
      {
        address: ours.address, zone: ours.zone, rooms: ours.rooms,
        area: ours.area, floor: ours.floor, price: ours.price, currency: ours.currency,
      },
      rows.map((r) => ({
        id: r.id,
        url: r.url,
        address: r.address,
        rooms: r.rooms,
        area: r.area,
        floor: r.floor,
        priceUsd: r.price_usd_minor === null ? null : r.price_usd_minor / 100,
        priceKgs: r.price_kgs_minor === null ? null : r.price_kgs_minor / 100,
        sellerKind: r.seller_kind,
        sellerName: r.seller_name,
        bumpedAt: r.bumped_at,
      })),
      rate,
      AGENCY_NAME,
    ),
  };
}

/**
 * Кому из собственников ещё не известна дата публикации.
 *
 * Только собственники и только живые: дата нужна поиску собственников, а
 * ходить за ней для каждого объявления значило бы сорокакратный трафик
 * ради поля, которое нужно сотне строк из тысячи.
 */
export async function ownersWithoutDate(limit: number): Promise<Array<{ id: string; url: string }>> {
  return all<{ id: string; url: string }>(
    `select id, url from market_listings
      where source = ? and seller_kind = 'owner'
        and gone_at is null and posted_at is null
      order by first_seen_at desc
      limit ?`,
    HOUSE_KG, limit,
  );
}

/** Записать прочитанное со страницы объявления. */
export async function setListingPage(
  id: string,
  page: { postedAt: string | null; latitude: number | null; longitude: number | null },
): Promise<void> {
  // Дата пишется даже пустая — иначе объявление, у которого её нет,
  // попадало бы в очередь каждую ночь и съедало бы весь лимит прохода.
  await run(
    `update market_listings
        set posted_at = coalesce(?, '—'), latitude = ?, longitude = ?
      where id = ?`,
    page.postedAt, page.latitude, page.longitude, id,
  );
}

/** Фильтры списка собственников. */
export type OwnerFilter = {
  deal: DealType;
  kind: Kind;
  city: string;
  zone: string | null;
};

/**
 * Собственники, которым есть смысл звонить.
 *
 * Признаки готовности считает lib/market/owners.ts; здесь только сбор
 * данных: сами объявления и их история цен.
 */
export async function ownerLeads(filter: OwnerFilter): Promise<OwnerLead[]> {
  const houseRows = await all<{
    id: string; url: string; address: string | null; rooms: number | null;
    area: number | null; price_usd_minor: number | null; price_kgs_minor: number | null;
    posted_at: string | null; first_seen_at: string; bumped: number; search_text: string;
  }>(
    `select id, url, address, rooms, area, price_usd_minor, price_kgs_minor,
            posted_at, first_seen_at, bumped, search_text
       from market_listings
      where source = ? and deal_type = ? and kind = ? and city = ?
        and seller_kind = 'owner' and gone_at is null
      limit 500`,
    HOUSE_KG, filter.deal, filter.kind, filter.city,
  );
  const lalafoR = await lalafoOwnerRows(filter.deal, filter.kind, filter.city);
  const rows = [...houseRows, ...lalafoR];

  const zoneKey = filter.zone ? searchText(filter.zone) : '';
  const picked = zoneKey === ''
    ? rows
    : rows.filter((r) => r.search_text.includes(zoneKey));

  if (picked.length === 0) return [];

  // История цен одним запросом на всех, а не запросом на строку.
  const prices = new Map<string, number[]>();

  // house.kg цены
  const houseIds = picked
    .filter((r) => houseRows.some((h) => h.id === r.id))
    .map((r) => r.id);
  for (let i = 0; i < houseIds.length; i += 50) {
    const chunk = houseIds.slice(i, i + 50);
    const rowsPrices = await all<{ listing_id: string; usd: number | null; kgs: number | null }>(
      `select listing_id, price_usd_minor as usd, price_kgs_minor as kgs
         from market_prices
        where listing_id in (${chunk.map(() => '?').join(', ')})
        order by seen_at`,
      ...chunk,
    );
    for (const p of rowsPrices) {
      const value = p.usd ?? p.kgs;
      if (value === null) continue;
      const list = prices.get(p.listing_id) ?? [];
      list.push(value);
      prices.set(p.listing_id, list);
    }
  }

  // lalafo цены
  const lalafoIds = picked
    .filter((r) => lalafoR.some((l) => l.id === r.id))
    .map((r) => r.id);
  if (lalafoIds.length > 0) {
    const lalafoP = await lalafoPriceHistory(lalafoIds);
    for (const p of lalafoP) {
      const value = p.usd ?? p.kgs;
      if (value === null) continue;
      const list = prices.get(p.listing_id) ?? [];
      list.push(value);
      prices.set(p.listing_id, list);
    }
  }

  return rank(
    picked.map((r) => {
      const history = prices.get(r.id) ?? [];
      let drops = 0;
      for (let i = 1; i < history.length; i++) {
        if (history[i] < history[i - 1]) drops++;
      }
      const first = history[0] ?? 0;
      const last = history[history.length - 1] ?? 0;
      const dropPercent = first > 0 && last < first
        ? Math.round(((first - last) / first) * 100)
        : 0;

      return {
        id: r.id,
        url: r.url,
        address: r.address,
        rooms: r.rooms,
        area: r.area,
        priceUsd: r.price_usd_minor === null ? null : r.price_usd_minor / 100,
        priceKgs: r.price_kgs_minor === null ? null : r.price_kgs_minor / 100,
        // «—» означает «ходили, даты там нет»: такую не считаем.
        postedAt: r.posted_at === '—' ? null : r.posted_at,
        firstSeenAt: r.first_seen_at,
        bumped: r.bumped === 1,
        drops,
        dropPercent,
      };
    }),
    Date.now(),
  );
}
