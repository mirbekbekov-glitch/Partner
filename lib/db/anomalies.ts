import 'server-only';
import { all, batch, holders, now, run, stmt } from './sql';
import type { Anomaly, AnomalyRow } from '@/lib/market/anomalies';

/** Сколько дней не виденное объявление ещё считаем живым. */
export const ALIVE_DAYS = 7;

/** Запросов в одном батче и параметров в одном запросе D1. */
const CHUNK = 90;

/**
 * Живые квартиры Бишкека, пригодные к счёту: названы комнаты и место.
 *
 * Лалафо здесь НЕ читается: в lalafo_listings нет ни кода места, ни
 * ремонта, и ни одно объявление оттуда в сегмент не встаёт. Появится
 * место — добавится вторым запросом, source у находки уже есть.
 */
export async function anomalyRows(nowMs = Date.now()): Promise<AnomalyRow[]> {
  return all<AnomalyRow>(
    `select source, id, url, deal_type, address, rooms, area, floor, floors_total,
            place_code, condition_code, price_usd_minor, price_kgs_minor,
            seller_kind, seller_name, first_seen_at
       from market_listings
      where kind = 'flat' and city = 'Бишкек' and gone_at is null
        and (deal_type = 'sale' or rent_period = 'month')
        and rooms > 0 and place_code is not null
        and last_seen_at >= ?`,
    new Date(nowMs - ALIVE_DAYS * 86_400_000).toISOString(),
  );
}

/** Записать находки прогона. Отметка об отправке при этом не трогается. */
export async function saveAnomalies(found: Anomaly[], at = now()): Promise<void> {
  for (let i = 0; i < found.length; i += CHUNK) {
    await batch(found.slice(i, i + CHUNK).map((a) => stmt(
      `insert into market_anomalies
         (source, listing_id, label, dev, median_usd, segment_n, segment_key, computed_at)
       values (?, ?, ?, ?, ?, ?, ?, ?)
       on conflict (source, listing_id) do update set
         label = excluded.label, dev = excluded.dev, median_usd = excluded.median_usd,
         segment_n = excluded.segment_n, segment_key = excluded.segment_key,
         computed_at = excluded.computed_at`,
      a.row.source, a.row.id, a.label, Math.round(a.dev * 10_000) / 10_000,
      Math.round(a.medianUsd), a.segmentN, a.segmentKey, at,
    )));
  }
}

/** О чём команда уже знает. */
export async function notifiedAnomalies(): Promise<Set<string>> {
  const rows = await all<{ listing_id: string }>(
    'select listing_id from market_anomalies where notified_at is not null',
  );
  return new Set(rows.map((r) => r.listing_id));
}

export async function markAnomaliesNotified(ids: string[], at = now()): Promise<void> {
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    await run(
      `update market_anomalies set notified_at = ? where listing_id in (${holders(part.length)})`,
      at, ...part,
    );
  }
}
