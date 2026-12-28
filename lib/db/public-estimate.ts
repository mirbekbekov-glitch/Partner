import 'server-only';
import { from_now, now, one, run } from './sql';
import { estimate } from './market';
import type { Valuation } from '../market/valuation';
import { placeByName, placePick, zoneOfPlace } from '../market/bishkek-places';

/**
 * Оценка квартиры для собственника — без входа в кабинет.
 *
 * Считает то же, что кабинетная «Оценка». Наружу уходит только вывод:
 * вилка, середина и сколько объявлений вошло. Самих объявлений здесь нет —
 * они ведут на чужую площадку.
 *
 * ОТКАЗ ЛУЧШЕ КРИВОГО ЧИСЛА. Агент видит в кабинете, что выборку пришлось
 * расширить, и делает поправку; собственник поверит цифре как есть. Поэтому
 * там, где комнатность или площадь пришлось снять, ответа нет.
 */

export type HomeSpec = {
  deal: 'sale' | 'rent';
  /** Название места из справочника; пусто — весь город. */
  place: string | null;
  rooms: number;
  area: number;
  floor: number | null;
  condition: 'repair' | 'shell' | null;
};

export type HomeAnswer = {
  lowMinor: number; midMinor: number; highMinor: number; perMetreMinor: number;
  currency: 'USD' | 'KGS';
  count: number;
  /** На каком месте посчитано: само, вместе с соседними или весь город. */
  scope: 'place' | 'near' | 'city';
  /** Названное человеком, но не учтённое: по нему объявлений не хватило. */
  skipped: Array<'floor' | 'condition'>;
};

export type HomeResult =
  | { state: 'ok'; answer: HomeAnswer }
  | { state: 'few' }
  | { state: 'busy' };

/** Обход рынка ходит раз в сутки, полусуток хватает. */
const FRESH_MS = 12 * 60 * 60 * 1000;
/** Сколько новых подсчётов в час. Повторы не считаются. */
export const PER_HOUR = 120;

/** Разбор формы. null — считать нечего: нет площади или комнат. */
export function homeSpec(get: (name: string) => string): HomeSpec | null {
  const num = (name: string) => {
    const v = Number(get(name).trim().replace(',', '.'));
    return Number.isFinite(v) ? v : 0;
  };
  const area = Math.round(num('area'));
  const rooms = Math.trunc(num('rooms'));
  if (area < 10 || area > 1000 || rooms < 1 || rooms > 10) return null;

  const floor = Math.trunc(num('floor'));
  const condition = get('condition');
  return {
    deal: get('offer_deal') === 'rent' ? 'rent' : 'sale',
    place: placeByName(get('place')) ? get('place').trim() : null,
    rooms, area,
    floor: floor >= 1 && floor <= 60 ? floor : null,
    condition: condition === 'repair' || condition === 'shell' ? condition : null,
  };
}

const keyOf = (s: HomeSpec) =>
  [s.deal, s.place ?? '', s.rooms, s.area, s.floor ?? '', s.condition ?? ''].join('|');

/**
 * «108 092 $» обещает точность, которой в объявлениях нет. Цена — до 500,
 * цена за метр — до 10, в обеих валютах. Округляем здесь, а не на странице:
 * агент в записке должен видеть те же числа, что и собственник.
 */
export function rounded(a: HomeAnswer): HomeAnswer {
  const to = (minor: number, step: number) => Math.round(minor / (step * 100)) * step * 100;
  return {
    ...a,
    lowMinor: to(a.lowMinor, 500), midMinor: to(a.midMinor, 500),
    highMinor: to(a.highMinor, 500), perMetreMinor: to(a.perMetreMinor, 10),
  };
}

function publicAnswer(v: Valuation | null, spec: HomeSpec): HomeAnswer | null {
  if (!v) return null;
  const { widening, relaxed, count } = v.basis;
  if (widening !== 'точно' && widening !== 'соседние' && widening !== 'без района') return null;
  return rounded({
    lowMinor: v.lowMinor, midMinor: v.midMinor, highMinor: v.highMinor,
    perMetreMinor: v.perMetreMinor,
    currency: spec.deal === 'rent' ? 'KGS' : 'USD',
    count,
    scope: !spec.place || widening === 'без района' ? 'city'
      : widening === 'соседние' ? 'near' : 'place',
    skipped: [
      ...(relaxed.includes('этаж') ? ['floor' as const] : []),
      ...(relaxed.includes('состояние') ? ['condition' as const] : []),
    ],
  });
}

async function saved(spec: HomeSpec): Promise<HomeAnswer | null | undefined> {
  const row = await one<{ answer_json: string }>(
    'select answer_json from public_estimates where key = ? and computed_at > ?',
    keyOf(spec), from_now(-FRESH_MS),
  );
  if (!row) return undefined;
  // Ответы, сохранённые до округления, доживают свои полусуток.
  const a = JSON.parse(row.answer_json) as HomeAnswer | null;
  return a && rounded(a);
}

export async function estimateHome(spec: HomeSpec): Promise<HomeResult> {
  const known = await saved(spec);
  if (known !== undefined) return known ? { state: 'ok', answer: known } : { state: 'few' };

  const hour = await one<{ n: number }>(
    'select count(*) as n from public_estimates where computed_at > ?', from_now(-3600_000),
  );
  if ((hour?.n ?? 0) >= PER_HOUR) return { state: 'busy' };

  // У продажи место есть кодом площадки. У аренды кодов нет, и район ищется
  // в адресе словами: не нашёлся — ответ честно станет «по всему городу».
  const code = spec.place ? placeByName(spec.place) : null;
  const { valuation } = await estimate({
    deal: spec.deal, kind: 'flat', city: 'Бишкек',
    zone: spec.deal === 'rent' ? zoneOfPlace(code) : null,
    place: spec.deal === 'sale' && code ? placePick(String(code)) : null,
    rooms: spec.rooms, area: spec.area,
    currency: spec.deal === 'rent' ? 'KGS' : 'USD',
    period: spec.deal === 'rent' ? 'month' : null,
    floor: spec.floor, condition: spec.condition,
  });
  const answer = publicAnswer(valuation, spec);

  await run(
    `insert into public_estimates (key, answer_json, computed_at) values (?, ?, ?)
     on conflict(key) do update set
       answer_json = excluded.answer_json, computed_at = excluded.computed_at`,
    keyOf(spec), JSON.stringify(answer), now(),
  );
  return answer ? { state: 'ok', answer } : { state: 'few' };
}

/**
 * Что человек спрашивал и что ему показали — строкой для агента.
 *
 * Числа берутся из базы, а не из формы: присланному браузером агент
 * поверил бы, а подставить туда можно что угодно.
 */
export async function estimateNote(spec: HomeSpec): Promise<string> {
  const a = await saved(spec);
  const money = (minor: number) => `${Math.round(minor / 100).toLocaleString('ru-RU')} ${a?.currency === 'KGS' ? 'сом' : '$'}`;
  return [
    'Собственник оценил квартиру на сайте.',
    `${spec.place ? `${spec.place}, ` : ''}${spec.rooms}-комн., ${spec.area} м²${spec.floor ? `, этаж ${spec.floor}` : ''}${
      spec.condition === 'shell' ? ', ПСО' : spec.condition === 'repair' ? ', с ремонтом' : ''}.`,
    a ? `Показали: ${money(a.lowMinor)} — ${money(a.highMinor)}, середина ${money(a.midMinor)} (объявлений: ${a.count}).`
      : 'Цифру не показали: мало похожих объявлений. Ждёт оценку от агента.',
  ].join(' ');
}
