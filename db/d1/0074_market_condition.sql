-- Состояние, серия и год постройки у объявлений рынка.
--
-- Квартира под самоотделку и с ремонтом, новый дом и хрущёвка стоят за
-- метр по-разному, а оценка складывала их в одну медиану. Площадка отдаёт
-- эти поля в той же странице выдачи, которую обход и так читает.
--
-- Хранятся КОДЫ площадки, а не наши слова: решение «что считать
-- ремонтом» живёт в lib/market/house-attrs.ts, и поменять его можно, не
-- перечитывая рынок. null — площадка не назвала или обход ещё не дошёл.
--
-- повторный прогон: ALTER в SQLite не умеет IF NOT EXISTS, поэтому
-- «duplicate column name» при повторе пропускает сам применяющий.
alter table market_listings add column condition_code integer;
alter table market_listings add column serie_code integer;
alter table market_listings add column build_year integer;
