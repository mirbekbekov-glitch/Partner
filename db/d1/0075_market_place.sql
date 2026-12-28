-- Код места у объявления рынка: микрорайон или ориентир по справочнику
-- площадки (lib/market/bishkek-places.ts). По адресу район не находился:
-- продавцы пишут улицу, а агент ищет «Азия Молл».
--
-- повторный прогон: ALTER в SQLite не умеет IF NOT EXISTS, поэтому
-- «duplicate column name» при повторе пропускает сам применяющий.
alter table market_listings add column place_code integer;
