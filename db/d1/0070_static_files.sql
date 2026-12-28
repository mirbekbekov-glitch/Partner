-- Файлы оформления и скриптов прошлых и новых сборок.
--
-- повторный прогон: безопасен, таблица и индекс заводятся через if not exists.
--
-- Узлы Cloudflare переходят на новую версию не одновременно: страница
-- приходит от новой, а файл к ней спрашивают у узла со старой, где его
-- ещё нет. Кабинет при этом открывается без стилей. Отсюда файл отдаётся,
-- на какой бы версии ни был узел. Заполняет db/d1/store-static.mjs ДО
-- выкладки; тело в base64, потому что REST принимает параметры текстом.
create table if not exists static_files (
  path     text primary key,
  type     text not null,
  body     text not null,
  seen_at  text not null
);

create index if not exists static_files_seen_idx on static_files (seen_at);
