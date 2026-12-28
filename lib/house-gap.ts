/**
 * Чем объект расходится со своим объявлением на house.kg.
 *
 * off   — у нас на сайте, а там снято;
 * up    — у нас снят, а там ещё висит;
 * price — цена разная;
 * пусто — сходится, или сверки ещё не было.
 */
export type HouseGap = 'off' | 'up' | 'price';

/**
 * Одно правило на карточку, список и фильтр — поэтому выражением SQL, а не
 * функцией: фильтру иначе пришлось бы повторять его вторым языком.
 *
 * «Снято там» молчит, если агент ПОСЛЕ этого подтвердил объект: он уже
 * ответил, что объект в силе, и напоминать дальше значит приучить не
 * читать. Цена в разных валютах сравнивается с запасом 3%: пересчёт
 * площадки ходит вслед за курсом, и это не чья-то правка.
 */
const THERE = `(case o.currency when 'USD' then h.price_usd_minor
                               when 'KGS' then h.price_kgs_minor end)`;

export const HOUSE_GAP = `(select case
    when o.publication_state = 'withdrawn' and h.state = 'live' then 'up'
    when o.publication_state <> 'published' then null
    when h.state = 'off' and o.actual_at <= h.since then 'off'
    when h.state = 'live'
     and abs(${THERE} - o.price_minor)
         > case when h.currency = o.currency then 99 else o.price_minor * 0.03 end
      then 'price' end
  from house_checks h where h.object_id = o.id)`;

/** Цена там, в валюте объекта, — для подписи. */
export const HOUSE_PRICE = `(select ${THERE} / 100.0 from house_checks h where h.object_id = o.id)`;

export const HOUSE_GAP_SHORT: Record<HouseGap, string> = {
  off: 'снят на house.kg',
  up: 'ещё висит на house.kg',
  price: 'на house.kg другая цена',
};
