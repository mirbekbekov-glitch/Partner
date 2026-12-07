-- КОММЕРЧЕСКОЕ ПРЕДЛОЖЕНИЕ — подборы заявки, собранные в одну ссылку.
--
-- Решение владельца, 07.12.2026: агент собирает отобранное в КП и кидает
-- клиенту ссылку в WhatsApp. Клиент отмечает прямо в ней, что подходит, а
-- что нет, и ответ возвращается в CRM статусом подбора. До этого ответ
-- жил в переписке агента, и в карточке заявки его не было вовсе.
--
-- ССЫЛКА, А НЕ ФАЙЛ. PDF устаревает в момент отправки: цена поменялась —
-- у клиента на руках старая. Страница всегда показывает то, что в базе
-- сейчас, и снятый объект из неё уходит сам.
--
-- ТОКЕН, А НЕ ИДЕНТИФИКАТОР. Ссылку пересылают, и по ней открывают без
-- входа: угадываемый адрес означал бы, что чужое КП читает кто угодно,
-- подбирая номера. Токен случайный и длинный, и он же — единственный
-- ключ: страница ничего не спрашивает у открывшего.
create table if not exists offers (
  id text primary key,
  token text not null unique,
  requirement_id text not null references requirements(id) on delete cascade,
  created_by_agent_id text not null references agents(id),
  note text,
  -- Когда КП открыли впервые и сколько раз всего. Отметка отвечает
  -- агенту на вопрос «дошло ли»: до неё молчание клиента и недоставленное
  -- сообщение выглядели одинаково.
  opened_at text,
  opened_count integer not null default 0,
  created_at text not null,
  updated_at text not null
);

create index if not exists offers_requirement_idx on offers(requirement_id);

-- Строка КП — объект и ответ клиента по нему.
--
-- match_id хранится, потому что ответ клиента обязан вернуться в подбор:
-- «нравится» это interested, «не подходит» — rejected с причиной. Без
-- ссылки на подбор КП осталось бы витриной, а не частью работы.
--
-- reaction БЕЗ check: набор ответов продуктовый и ещё будет расти
-- («дорого», «далеко»), а check под правилом «только add column» потом
-- не изменить. Держит его код (lib/db/offers.ts).
create table if not exists offer_items (
  id text primary key,
  offer_id text not null references offers(id) on delete cascade,
  object_id text not null references objects(id) on delete cascade,
  match_id text references matches(id) on delete set null,
  reaction text,
  reacted_at text,
  position integer not null default 0,
  created_at text not null
);

create index if not exists offer_items_offer_idx on offer_items(offer_id);
create unique index if not exists offer_items_once_idx on offer_items(offer_id, object_id);
