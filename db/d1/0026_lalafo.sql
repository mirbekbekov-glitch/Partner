-- Индекс объявлений с лалафо.
--
-- Отдельная таблица, а не расширение market_listings, потому что у
-- market_listings есть CHECK (source in ('house.kg')), а D1 не позволяет
-- изменить CHECK существующей таблицы без полного пересоздания — опасного
-- при наличии дочерней market_prices с каскадным внешним ключом.
--
-- Схема повторяет market_listings за двумя исключениями:
--   1. Нет полей bumped/bumped_text/bumped_at/favorites/market_note —
--      лалафо их не публикует.
--   2. posted_at здесь с самого начала (лалафо показывает дату в списке).

create table if not exists lalafo_listings (
  id           text primary key,
  source_id    text not null,
  url          text not null,
  deal_type    text not null check (deal_type in ('sale', 'rent')),
  kind         text not null check (kind in ('flat', 'room', 'house', 'land', 'commercial')),
  city         text not null,
  address      text,
  rooms        integer,
  area         real,
  floor        integer,
  floors_total integer,
  price_usd_minor integer check (price_usd_minor is null or price_usd_minor > 0),
  price_kgs_minor integer check (price_kgs_minor is null or price_kgs_minor > 0),
  rent_period  text check (rent_period in ('month', 'day')),
  seller_kind  text not null default 'unknown'
                   check (seller_kind in ('owner', 'agency', 'unknown')),
  seller_name  text,
  views        integer,
  posted_at    text,
  search_text  text not null default '',
  first_seen_at text not null,
  last_seen_at  text not null,
  gone_at       text
);

create index if not exists lalafo_listings_segment
  on lalafo_listings (deal_type, kind, city, rooms, rent_period, gone_at);

create index if not exists lalafo_listings_seen
  on lalafo_listings (last_seen_at);

create index if not exists lalafo_listings_search
  on lalafo_listings (search_text);

-- История цен лалафо: та же идея, что и market_prices.
create table if not exists lalafo_prices (
  id         text primary key,
  listing_id text not null references lalafo_listings (id) on delete cascade,
  price_usd_minor integer check (price_usd_minor is null or price_usd_minor > 0),
  price_kgs_minor integer check (price_kgs_minor is null or price_kgs_minor > 0),
  seen_at    text not null
);

create index if not exists lalafo_prices_listing
  on lalafo_prices (listing_id, seen_at);
