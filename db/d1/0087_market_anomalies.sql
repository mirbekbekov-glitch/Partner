-- Ценовые аномалии рынка: объявления заметно дешевле своего сегмента.
--
-- Считает lib/market/anomalies.ts раз в сутки. Строка не удаляется, когда
-- объявление перестало быть аномалией: у неё остаётся прежний computed_at.
-- Удалив её, мы забыли бы notified_at, и цена, качнувшаяся на границе в
-- пятнадцать процентов, приходила бы команде как новая находка.
-- Сегодняшние находки — строки с последним computed_at.
--
-- Внешнего ключа нет: listing_id указывает на таблицу площадки из source,
-- а площадок две (market_listings и lalafo_listings).
create table if not exists market_anomalies (
  source      text not null check (source in ('house.kg', 'lalafo.kg')),
  listing_id  text not null,
  label       text not null check (label in ('below_market', 'suspicious')),
  -- Отклонение от медианы долей: -0.25 — на четверть дешевле.
  dev         real not null,
  -- У аренды медиана цены квартиры в месяц, у продажи — цены метра.
  -- Целые доллары, а не центы: это медиана чужих цен, точнее она не бывает.
  median_usd  integer not null,
  segment_n   integer not null,
  -- «сделка|комнаты|место|ремонт»; «*» на месте ремонта — его не учли.
  segment_key text not null,
  computed_at text not null,
  -- Когда находка ушла команде. Пусто — ещё не отправляли.
  notified_at text,
  primary key (source, listing_id)
);
