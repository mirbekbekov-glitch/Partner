import 'server-only';
import { all, batch, now, one, stmt } from './sql';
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
/**
 * Что посчитано по рынку — БЕЗ пересчёта на глазах у агента.
 *
 * Пересчёт перебирает 28 тысяч живых объявлений и занимает секунды. Пока
 * он случался прямо при открытии карточки, агент из Бишкека ждал от пяти
 * до четырнадцати секунд — и ждал не рынок, а чужую базу в Калифорнии,
 * до которой каждый запрос летит через океан.
 *
 * Поэтому отдаём сохранённое, даже если оно устарело: у значения стоит
 * дата, агент её видит и сам решает, верить ли вчерашнему числу.
 * Устаревшее с датой честнее пустоты и быстрее пересчёта.
 *
 * Ничего не сохранено — так и говорим. Карточка откроется сразу, а
 * расписание досчитает в ближайший прогон. Молчаливое ожидание на
 * четырнадцать секунд выглядит как поломка, и агент уходит со страницы
 * раньше, чем она успевает ответить.
 *
 * wait: true — для кнопки «пересчитать». Там ожидание попросили сами.
 */
export async function marketView(
  o: ObjectForMarket, opts?: { wait?: boolean },
): Promise<MarketView> {
  const saved = await one<{
    fingerprint: string; valuation_json: string | null;
    lookalikes_json: string | null; computed_at: string;
  }>('select * from market_estimates where object_id = ?', o.id).catch(() => null);

  const fresh = saved
    && saved.fingerprint === fingerprintOf(o)
    && Date.now() - new Date(saved.computed_at).getTime() < FRESH_MS;

  if (saved && (fresh || !opts?.wait)) {
    return {
      priced: parse<EstimateResult>(saved.valuation_json),
      lookalikes: parse<{ found: Resemblance[]; comparable: boolean }>(saved.lookalikes_json),
      computed_at: saved.computed_at,
    };
  }

  // Нечего показать и ждать не просили: пусто, и это не ошибка.
  if (!opts?.wait) {
    return { priced: null, lookalikes: null, computed_at: null };
  }

  return recompute(o);
}

/**
 * Пересчитать рынок по одному объекту — по кнопке «пересчитать».
 *
 * Считает на месте и возвращает результат: здесь ожидание попросили
 * сами, и подсунуть вместо ответа «досчитается в течение часа» значило
 * бы не выполнить то, на что нажали.
 */
export async function recountMarketFor(objectId: string): Promise<MarketView | null> {
  const o = await one<ObjectForMarket>(
    `select id, kind, deal_type, city, zone, rooms, area, price_minor, currency
       from objects where id = ?`,
    objectId,
  );
  if (!o) return null;
  return recompute(o);
}

/**
 * Досчитать рынок там, где его нет или он устарел.
 *
 * Берутся живые объекты: по снятым с публикации и завершённым рынок
 * никто не спрашивает, а перебор на каждый из них стоит секунды.
 *
 * Сначала те, у кого нет ничего: пустая карточка хуже вчерашней.
 */
export async function warmMarketViews(limit = 4): Promise<{
  посчитано: number; осталось: number;
}> {
  const stale = new Date(Date.now() - FRESH_MS).toISOString();

  const rows = await all<ObjectForMarket & { has: number }>(
    `select o.id, o.kind, o.deal_type, o.city, o.zone, o.rooms, o.area,
            o.price_minor, o.currency,
            case when m.object_id is null then 0 else 1 end as has
       from objects o
       left join market_estimates m on m.object_id = o.id
      where o.publication_state <> 'withdrawn'
        and (m.object_id is null or m.computed_at < ?1)
      order by has, o.updated_at desc
      limit ?2`,
    stale, limit,
  );

  for (const o of rows) await recompute(o).catch(() => null);

  const left = await one<{ n: number }>(
    `select count(*) as n from objects o
       left join market_estimates m on m.object_id = o.id
      where o.publication_state <> 'withdrawn'
        and (m.object_id is null or m.computed_at < ?1)`,
    stale,
  );

  return { посчитано: rows.length, осталось: Math.max(0, (left?.n ?? 0) - rows.length) };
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
