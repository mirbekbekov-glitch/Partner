import 'server-only';
import { batch, now, one, stmt } from './sql';
import {
  estimate, marketLookalikes, type EstimateResult,
} from './market';
import type { Resemblance } from '../market/duplicate';

/**
 * Сравнение с рынком — считанное один раз, а не при каждом открытии.
 *
 * Карточка объекта считала его на КАЖДОЙ отрисовке: для продажи квартиры
 * это чтение 13 600 живых объявлений с текстом и подсчёт по ним. Секунд
 * десять. Из-за них любое действие на карточке упиралось в ожидание —
 * запись в ленте появлялась мгновенно, а кнопка держалась
 * «Записываем…», пока страница заново меряла рынок.
 *
 * Хранится СЧИТАННОЕ, а не исходные данные: при промахе всё считается
 * заново тем же кодом. Таблицу можно очистить целиком в любой момент —
 * потеряется только скорость.
 */

/** Сколько живёт ответ. Обход рынка ходит раз в сутки, и полусуток хватает. */
const FRESH_MS = 12 * 60 * 60 * 1000;

const KINDS_WITH_MARKET = ['flat', 'room', 'house', 'land', 'commercial'];

type ObjectForMarket = {
  id: string;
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
};

export type MarketView = {
  priced: EstimateResult | null;
  lookalikes: { found: Resemblance[]; comparable: boolean } | null;
  /** Когда считали. null — считаем прямо сейчас, впервые. */
  computed_at: string | null;
};

/**
 * Отпечаток входных данных.
 *
 * Всё, от чего зависит ответ, и ничего больше: сменилась цена или
 * площадь — отпечаток другой, и старое не возьмётся, даже если ему
 * минута. Описание и фотографии на сравнение не влияют, и правка опечатки
 * в адресе не должна стоить пересчёта... но адрес влияет на сличение
 * двойников, поэтому он здесь.
 */
function fingerprintOf(o: ObjectForMarket): string {
  return [
    o.deal_type, o.kind, o.city, o.zone ?? '', o.rooms ?? '', o.area ?? '',
    o.floor ?? '', Math.round(o.price * 100), o.currency, o.address,
  ].join('|');
}

/** Разобрать сохранённое; битое значение — как будто его нет. */
function parse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/**
 * Посчитать рынок заново и запомнить.
 *
 * Ошибка подсчёта не должна ронять карточку: объект существует
 * независимо от того, успел ли обход собрать рынок. Ошибка ЗАПИСИ тем
 * более — она стоит только скорости.
 */
async function recompute(o: ObjectForMarket): Promise<MarketView> {
  const lookalikes = await marketLookalikes(o).catch(() => null);

  const priced = o.area && KINDS_WITH_MARKET.includes(o.kind)
    ? await estimate({
      deal: o.deal_type as 'sale',
      kind: o.kind as 'flat',
      city: o.city,
      zone: o.zone,
      rooms: o.rooms,
      area: o.area,
      currency: o.currency === 'KGS' ? 'KGS' : 'USD',
      period: o.deal_type === 'rent' ? 'month' : null,
    }).catch(() => null)
    : null;

  const at = now();

  // В ответе оценки лежит ВЕСЬ разбор — сотни объявлений, по которым она
  // построена, вместе с их текстом. На карточке он не показывается
  // вовсе (ссылка «смотреть весь расчёт» ведёт на страницу оценки, и там
  // считается заново), а в хранении это 1,1 МБ на объект: на семьдесят
  // объектов — восемьдесят мегабайт базы ради строки «на 76% выше
  // рынка». Поэтому храним выводы, а разбор отбрасываем.
  const slim = priced === null ? null : {
    ...priced,
    valuation: priced.valuation === null ? null : { ...priced.valuation, used: [] },
  };

  await batch([stmt(
    `insert into market_estimates (object_id, fingerprint, valuation_json,
                                   lookalikes_json, computed_at)
     values (?, ?, ?, ?, ?)
     on conflict(object_id) do update set
       fingerprint = excluded.fingerprint,
       valuation_json = excluded.valuation_json,
       lookalikes_json = excluded.lookalikes_json,
       computed_at = excluded.computed_at`,
    o.id, fingerprintOf(o),
    slim === null ? null : JSON.stringify(slim),
    lookalikes === null ? null : JSON.stringify(lookalikes),
    at,
  )]).catch(() => {});

  return { priced, lookalikes, computed_at: at };
}

/**
 * Сравнение с рынком для карточки объекта.
 *
 * Берётся сохранённое, если отпечаток тот же и ответу меньше полусуток.
 * Иначе считается заново.
 */
export async function marketView(o: ObjectForMarket): Promise<MarketView> {
  const saved = await one<{
    fingerprint: string; valuation_json: string | null;
    lookalikes_json: string | null; computed_at: string;
  }>('select * from market_estimates where object_id = ?', o.id).catch(() => null);

  const fresh = saved
    && saved.fingerprint === fingerprintOf(o)
    && Date.now() - new Date(saved.computed_at).getTime() < FRESH_MS;

  if (saved && fresh) {
    return {
      priced: parse<EstimateResult>(saved.valuation_json),
      lookalikes: parse<{ found: Resemblance[]; comparable: boolean }>(saved.lookalikes_json),
      computed_at: saved.computed_at,
    };
  }

  return recompute(o);
}

/**
 * Забыть посчитанное по объекту — для кнопки «пересчитать».
 *
 * Отдельно от правки объекта: цена могла не меняться, а рынок с утра
 * ушёл, и агенту нужен сегодняшний ответ, а не вчерашний.
 */
export async function forgetMarketView(objectId: string): Promise<void> {
  await batch([stmt('delete from market_estimates where object_id = ?', objectId)]);
}
