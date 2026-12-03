import 'server-only';
import { all, batch, newId, now, stmt } from './sql';
import { searchText } from './normalize';
import { MINOR } from './money';

export const LALAFO_KG = 'lalafo.kg';

/** Одно объявление в том виде, как его присылает Python-парсер. */
export type LalafoListing = {
  /** ID объявления на лалафо (числовой строкой). */
  id: string;
  url: string;
  address: string | null;
  rooms: number | null;
  area: number | null;
  floor: number | null;
  floors_total: number | null;
  /** Цена в USD целыми. */
  price_usd: number | null;
  /** Цена в KGS целыми. */
  price_kgs: number | null;
  /** Только для аренды. */
  period: 'month' | 'day' | null;
  seller_kind: 'owner' | 'agency' | 'unknown';
  seller_name: string | null;
  views: number | null;
  /** ISO-дата публикации объявления, если лалафо её показывает. */
  posted_at: string | null;
};

/** Итог одного пакета. */
export type IngestReport = {
  added: number;
  updated: number;
  priceChanged: number;
};

function minorOf(value: number | null): number | null {
  return value === null ? null : Math.round(value * MINOR);
}

/**
 * Сохранить пакет объявлений одного раздела лалафо.
 *
 * Идентификатор объявления на лалафо уникален только внутри раздела
 * (deal_type × kind × city), поэтому при поиске существующей строки
 * используем все четыре поля.
 */
export async function saveLalafoListings(
  deal: string,
  kind: string,
  city: string,
  listings: LalafoListing[],
): Promise<IngestReport> {
  if (listings.length === 0) return { added: 0, updated: 0, priceChanged: 0 };

  const ids = listings.map((l) => l.id);
  const known = new Map<string, { id: string; price_usd_minor: number | null; price_kgs_minor: number | null }>();

  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const rows = await all<{ id: string; source_id: string; price_usd_minor: number | null; price_kgs_minor: number | null }>(
      `select id, source_id, price_usd_minor, price_kgs_minor
         from lalafo_listings
        where deal_type = ? and kind = ? and city = ?
          and source_id in (${chunk.map(() => '?').join(', ')})`,
      deal, kind, city, ...chunk,
    );
    for (const row of rows) known.set(row.source_id, row);
  }

  const at = now();
  const statements = [];
  let added = 0;
  let updated = 0;
  let priceChanged = 0;

  for (const listing of listings) {
    const usdMinor = minorOf(listing.price_usd);
    const kgsMinor = minorOf(listing.price_kgs);
    const was = known.get(listing.id);

    if (was) {
      updated++;
      statements.push(stmt(
        `update lalafo_listings
            set url = ?, address = ?, rooms = ?, area = ?,
                floor = ?, floors_total = ?,
                price_usd_minor = ?, price_kgs_minor = ?, rent_period = ?,
                seller_kind = ?, seller_name = ?,
                views = ?, posted_at = coalesce(?, posted_at),
                search_text = ?, last_seen_at = ?, gone_at = null
          where id = ?`,
        listing.url, listing.address, listing.rooms, listing.area,
        listing.floor, listing.floors_total,
        usdMinor, kgsMinor, listing.period ?? null,
        listing.seller_kind, listing.seller_name,
        listing.views, listing.posted_at,
        searchText(listing.address, city),
        at, was.id,
      ));

      if (was.price_usd_minor !== usdMinor || was.price_kgs_minor !== kgsMinor) {
        priceChanged++;
        statements.push(stmt(
          `insert into lalafo_prices
             (id, listing_id, price_usd_minor, price_kgs_minor, seen_at)
           values (?, ?, ?, ?, ?)`,
          newId(), was.id, usdMinor, kgsMinor, at,
        ));
      }
      continue;
    }

    added++;
    const id = newId();
    statements.push(stmt(
      `insert into lalafo_listings
         (id, source_id, url, deal_type, kind, city, address,
          rooms, area, floor, floors_total,
          price_usd_minor, price_kgs_minor, rent_period,
          seller_kind, seller_name, views, posted_at,
          search_text, first_seen_at, last_seen_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, listing.id, listing.url, deal, kind, city, listing.address,
      listing.rooms, listing.area, listing.floor, listing.floors_total,
      usdMinor, kgsMinor, listing.period ?? null,
      listing.seller_kind, listing.seller_name, listing.views, listing.posted_at,
      searchText(listing.address, city),
      at, at,
    ));

    statements.push(stmt(
      `insert into lalafo_prices
         (id, listing_id, price_usd_minor, price_kgs_minor, seen_at)
       values (?, ?, ?, ?, ?)`,
      newId(), id, usdMinor, kgsMinor, at,
    ));
  }

  for (let i = 0; i < statements.length; i += 100) {
    await batch(statements.slice(i, i + 100));
  }

  return { added, updated, priceChanged };
}

/**
 * Пометить исчезнувшие: кого не было в последнем пакете от парсера.
 *
 * Вызывать ПОСЛЕ saveLalafoListings с тем же deal/kind/city и временем
 * начала пакета.
 */
export async function markLalafoGone(
  deal: string,
  kind: string,
  city: string,
  startedAt: string,
): Promise<number> {
  const rows = await all<{ id: string }>(
    `select id from lalafo_listings
      where deal_type = ? and kind = ? and city = ?
        and gone_at is null and last_seen_at < ?`,
    deal, kind, city, startedAt,
  );
  if (rows.length === 0) return 0;

  const at = now();
  const statements = rows.map((r) =>
    stmt(`update lalafo_listings set gone_at = ? where id = ?`, at, r.id));

  for (let i = 0; i < statements.length; i += 100) {
    await batch(statements.slice(i, i + 100));
  }
  return rows.length;
}

/** Строки для оценки — те же поля, что market.ts запрашивает у market_listings. */
export async function lalafoRows(
  deal: string,
  kind: string,
  city: string,
  since: string,
  period: string | null,
): Promise<Array<{
  id: string; url: string;
  price_usd_minor: number | null; price_kgs_minor: number | null;
  area: number; rooms: number | null; address: string | null;
  seller_kind: 'owner' | 'agency' | 'unknown'; bumped_at: null;
  posted_at: null; first_seen_at: string; search_text: string;
}>> {
  return all(
    `select id, url, price_usd_minor, price_kgs_minor, area, rooms, address,
            seller_kind, null as bumped_at, null as posted_at, first_seen_at,
            search_text
       from lalafo_listings
      where deal_type = ? and kind = ? and city = ?
        and gone_at is null and area is not null and last_seen_at >= ?
        and (? is null or rent_period = ?)`,
    deal, kind, city, since, period, period,
  );
}

/** Собственники-лалафо для поиска контактов. */
export async function lalafoOwnerRows(
  deal: string,
  kind: string,
  city: string,
): Promise<Array<{
  id: string; url: string; address: string | null; rooms: number | null;
  area: number | null; price_usd_minor: number | null; price_kgs_minor: number | null;
  posted_at: string | null; first_seen_at: string; bumped: 0; search_text: string;
}>> {
  return all(
    `select id, url, address, rooms, area, price_usd_minor, price_kgs_minor,
            posted_at, first_seen_at, 0 as bumped, search_text
       from lalafo_listings
      where deal_type = ? and kind = ? and city = ?
        and seller_kind = 'owner' and gone_at is null
      limit 500`,
    deal, kind, city,
  );
}

/** История цен лалафо для списка ID. */
export async function lalafoPriceHistory(
  ids: string[],
): Promise<Array<{ listing_id: string; usd: number | null; kgs: number | null }>> {
  const result = [];
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const rows = await all<{ listing_id: string; usd: number | null; kgs: number | null }>(
      `select listing_id, price_usd_minor as usd, price_kgs_minor as kgs
         from lalafo_prices
        where listing_id in (${chunk.map(() => '?').join(', ')})
        order by seen_at`,
      ...chunk,
    );
    result.push(...rows);
  }
  return result;
}

/** Города, по которым в лалафо-индексе что-то есть. */
export async function lalafoCities(): Promise<string[]> {
  const rows = await all<{ city: string }>(
    `select city, count(*) as n from lalafo_listings
      where gone_at is null group by city order by n desc`,
  );
  return rows.map((r) => r.city);
}

/** Курсовые пары из лалафо. */
export async function lalafoRatePairs(): Promise<Array<{ usdMinor: number; kgsMinor: number }>> {
  const rows = await all<{ price_usd_minor: number; price_kgs_minor: number }>(
    `select price_usd_minor, price_kgs_minor
       from lalafo_listings
      where price_usd_minor is not null and price_kgs_minor is not null
        and gone_at is null
      limit 500`,
  );
  return rows.map((r) => ({ usdMinor: r.price_usd_minor, kgsMinor: r.price_kgs_minor }));
}
