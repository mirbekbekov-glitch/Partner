import { searchText } from '@/lib/db/normalize';
import type { DealType } from './house-kg';
import { median } from './valuation';

/**
 * Ценовые аномалии: какие квартиры стоят заметно дешевле своего сегмента.
 *
 * Чистый счёт, без базы и сети: чтение и запись — lib/db/anomalies.ts,
 * суточный прогон — lib/market/anomaly-watch.ts.
 */

/** Меньше — медиане верить нельзя, и метки объявление не получает. */
export const MIN_SEGMENT = 8;

/** Ниже рынка: от −15% и дальше, но не глубже −40%. */
export const BELOW = -0.15;

/** Глубже — уже не находка, а приманка, ошибка валюты или цена за сутки. */
export const SUSPICIOUS = -0.4;

/** Насколько редкой должна быть цена для своего сегмента. */
export const Z_LIMIT = -1.5;

/** Приводит медианное отклонение к обычному стандартному. */
const MAD_SCALE = 1.4826;

export type AnomalyRow = {
  source: 'house.kg' | 'lalafo.kg';
  id: string;
  url: string;
  deal_type: DealType;
  address: string | null;
  rooms: number | null;
  area: number | null;
  floor: number | null;
  floors_total: number | null;
  place_code: number | null;
  condition_code: number | null;
  price_usd_minor: number | null;
  price_kgs_minor: number | null;
  seller_kind: 'owner' | 'agency' | 'unknown';
  seller_name: string | null;
  first_seen_at: string;
};

export type Label = 'below_market' | 'suspicious';

export type Anomaly = {
  row: AnomalyRow;
  label: Label;
  /** Доля: −0.25 — на четверть дешевле медианы. */
  dev: number;
  /**
   * То же отклонение, но по цене метра. На метку не влияет: показывает,
   * дёшева квартира или просто мала. Пусто — площадь не названа.
   */
  devPerMetre: number | null;
  priceUsd: number;
  medianUsd: number;
  segmentN: number;
  segmentKey: string;
  /** Ремонт в сегменте не учтён: с ним похожих набралось слишком мало. */
  conditionIgnored: boolean;
};

export type AnomalyReport = {
  /** Объявлений, у которых есть всё для счёта, после склейки дублей. */
  usable: number;
  /** Из них попали в сегмент достаточного размера. */
  covered: number;
  anomalies: Anomaly[];
};

/** Цена в долларах: названная площадкой, иначе из сомов по курсу. */
export function usdOf(
  row: Pick<AnomalyRow, 'price_usd_minor' | 'price_kgs_minor'>, somPerUsd: number,
): number | null {
  if (row.price_usd_minor !== null) return row.price_usd_minor / 100;
  if (row.price_kgs_minor !== null && somPerUsd > 0) {
    return row.price_kgs_minor / somPerUsd / 100;
  }
  return null;
}

/**
 * Одна квартира — одна строка, сколько бы агентств её ни выставило.
 *
 * Остаётся объявление собственника, а среди равных — замеченное раньше.
 * Не самое свежее: оно меняется каждый день, и та же квартира приходила
 * бы команде новой находкой.
 *
 * Без адреса, площади или этажа не склеиваем: совпадение остальных полей
 * ещё не значит, что квартира та же. Вместо адреса у части объявлений
 * стоит один город — это тоже «адреса нет».
 */
export function withoutDoubles(rows: AnomalyRow[]): AnomalyRow[] {
  const order = [...rows].sort((a, b) =>
    Number(b.seller_kind === 'owner') - Number(a.seller_kind === 'owner')
    || a.first_seen_at.localeCompare(b.first_seen_at)
    || a.id.localeCompare(b.id));

  const seen = new Set<string>();
  return order.filter((r) => {
    const address = searchText(r.address);
    if (!address || address === 'бишкек' || r.area === null || r.floor === null) return true;
    const key = `${r.deal_type}|${address}|${r.area}|${r.floor}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Метка по отклонению и редкости. */
export function labelOf(dev: number, z: number): Label | null {
  if (dev <= SUSPICIOUS) return 'suspicious';
  if (dev <= BELOW && z <= Z_LIMIT) return 'below_market';
  return null;
}

type Priced = { row: AnomalyRow; price: number; perMetre: number | null };
type Segment = { n: number; mid: number; sigma: number; perMetre: number | null };

function segmentOf(items: Priced[]): Segment {
  const prices = items.map((i) => i.price);
  const mid = median(prices);
  const metres = items.flatMap((i) => (i.perMetre === null ? [] : [i.perMetre]));
  return {
    n: items.length,
    mid,
    sigma: median(prices.map((p) => Math.abs(p - mid))) * MAD_SCALE,
    perMetre: metres.length >= MIN_SEGMENT ? median(metres) : null,
  };
}

/**
 * Находки по готовой выборке живых квартир.
 *
 * Сегмент — сделка, комнаты (4 и больше вместе), место и ремонт. Похожих
 * меньше восьми — ремонт не учитываем; мало и так — молчим.
 */
export function findAnomalies(rows: AnomalyRow[], somPerUsd: number): AnomalyReport {
  const usable: Priced[] = withoutDoubles(
    rows.filter((r) => r.rooms && r.place_code !== null),
  ).flatMap((row) => {
    const price = usdOf(row, somPerUsd);
    if (!price) return [];
    return [{ row, price, perMetre: row.area ? price / row.area : null }];
  });

  const wideKey = ({ row }: Priced) =>
    `${row.deal_type}|${Math.min(row.rooms!, 4)}|${row.place_code}|*`;
  const exactKey = (i: Priced) =>
    wideKey(i).replace(/\*$/, String(i.row.condition_code ?? '-'));

  const groups = new Map<string, Priced[]>();
  for (const item of usable) {
    for (const key of [wideKey(item), exactKey(item)]) {
      const group = groups.get(key);
      if (group) group.push(item);
      else groups.set(key, [item]);
    }
  }
  const segments = new Map([...groups]
    .filter(([, items]) => items.length >= MIN_SEGMENT)
    .map(([key, items]) => [key, segmentOf(items)] as const));

  let covered = 0;
  const anomalies: Anomaly[] = [];
  for (const item of usable) {
    const exact = exactKey(item);
    const key = segments.has(exact) ? exact : wideKey(item);
    const s = segments.get(key);
    if (!s) continue;
    covered++;

    const dev = item.price / s.mid - 1;
    // Разброса нет, когда больше половины цен одинаковы. Любая другая цена
    // в таком сегменте — редкость.
    const z = s.sigma > 0 ? (item.price - s.mid) / s.sigma : Math.sign(dev) * Infinity;
    const label = labelOf(dev, z);
    if (!label) continue;

    anomalies.push({
      row: item.row, label, dev,
      devPerMetre: item.perMetre && s.perMetre ? item.perMetre / s.perMetre - 1 : null,
      priceUsd: item.price, medianUsd: s.mid, segmentN: s.n,
      segmentKey: key, conditionIgnored: key !== exact,
    });
  }

  anomalies.sort((a, b) => a.dev - b.dev);
  return { usable: usable.length, covered, anomalies };
}
