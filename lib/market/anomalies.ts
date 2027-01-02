import { searchText } from '@/lib/db/normalize';
import type { DealType } from './house-kg';
import { median } from './valuation';

/**
 * Ценовые аномалии: какие квартиры стоят заметно дешевле своего сегмента.
 *
 * Аренда сравнивается по цене квартиры, продажа — по цене метра (решение
 * владельца, 31.12.2026). По цене целиком находкой в продаже выглядела
 * маленькая квартира: из 44 собственников «ниже рынка» 16 по метру
 * дешевле не были.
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
  /** Цена квартиры целиком. */
  priceUsd: number;
  /** То, что сравнивали: у аренды цена квартиры, у продажи — метра. */
  valueUsd: number;
  /** Медиана сегмента в той же мере. */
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

/**
 * Продажа без ремонта: 9 — под самоотделку, 8 — не достроено.
 *
 * Рядом с готовой такая квартира всегда «дешёвая»: в первом боевом прогоне
 * их было 29 из 73 находок у собственников.
 */
const unfinished = (row: AnomalyRow) =>
  row.deal_type === 'sale' && (row.condition_code === 8 || row.condition_code === 9);

type Priced = { row: AnomalyRow; price: number; value: number };
type Segment = { n: number; mid: number; sigma: number };

function segmentOf(items: Priced[]): Segment {
  const values = items.map((i) => i.value);
  const mid = median(values);
  return {
    n: items.length,
    mid,
    sigma: median(values.map((v) => Math.abs(v - mid))) * MAD_SCALE,
  };
}

/**
 * Находки по готовой выборке живых квартир.
 *
 * Сегмент — сделка, комнаты (4 и больше вместе), место и ремонт. Похожих
 * меньше восьми — ремонт не учитываем; мало и так — молчим. Квартиры в
 * продаже без ремонта в общий сегмент не входят: только со своими.
 */
export function findAnomalies(rows: AnomalyRow[], somPerUsd: number): AnomalyReport {
  const usable: Priced[] = withoutDoubles(
    rows.filter((r) => r.rooms && r.place_code !== null),
  ).flatMap((row) => {
    const price = usdOf(row, somPerUsd);
    if (!price) return [];
    if (row.deal_type === 'rent') return [{ row, price, value: price }];
    // Продажа без площади: цены метра нет, сравнивать нечего.
    return row.area ? [{ row, price, value: price / row.area }] : [];
  });

  const keyOf = ({ row }: Priced, condition: string) =>
    `${row.deal_type}|${Math.min(row.rooms!, 4)}|${row.place_code}|${condition}`;
  const exactKey = (i: Priced) => keyOf(i, String(i.row.condition_code ?? '-'));
  const wideKey = (i: Priced) => (unfinished(i.row) ? exactKey(i) : keyOf(i, '*'));

  const groups = new Map<string, Priced[]>();
  for (const item of usable) {
    for (const key of new Set([wideKey(item), exactKey(item)])) {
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

    const dev = item.value / s.mid - 1;
    // Разброса нет, когда больше половины цен одинаковы. Любая другая цена
    // в таком сегменте — редкость.
    const z = s.sigma > 0 ? (item.value - s.mid) / s.sigma : Math.sign(dev) * Infinity;
    const label = labelOf(dev, z);
    if (!label) continue;

    anomalies.push({
      row: item.row, label, dev,
      priceUsd: item.price, valueUsd: item.value, medianUsd: s.mid, segmentN: s.n,
      segmentKey: key, conditionIgnored: key !== exact,
    });
  }

  anomalies.sort((a, b) => a.dev - b.dev);
  return { usable: usable.length, covered, anomalies };
}
