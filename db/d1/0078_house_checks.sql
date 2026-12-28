-- Что с объявлением объекта на house.kg: активно, снято, по какой цене.
--
-- 28.12.2026 ручная сверка нашла десять объектов, которые у нас стоят на
-- сайте, а на площадке уже сняты, и четыре расхождения в цене. Теперь это
-- смотрит расписание (lib/market/house-watch.ts).
--
-- Отдельной таблицей, а не колонками объекта: это не свойство объекта, а
-- то, что увидели на чужом сайте, и запись о нём не должна выглядеть
-- правкой карточки.
create table if not exists house_checks (
  object_id       text primary key references objects (id) on delete cascade,
  -- live — активно, off — снято или удалено. Пусто — ответа ещё не было.
  state           text check (state in ('live', 'off')),
  price_usd_minor integer,
  price_kgs_minor integer,
  -- В какой валюте цену назначили там; вторая — пересчёт площадки.
  currency        text check (currency is null or currency in ('USD', 'KGS')),
  -- С какого времени видим это состояние.
  since           text,
  checked_at      text,
  -- Последняя попытка, в том числе без ответа: по ней идёт очередь.
  tried_at        text not null
);

create index if not exists house_checks_tried_idx on house_checks (tried_at);
