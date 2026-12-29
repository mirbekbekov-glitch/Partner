-- Компания клиента и откуда он о нас узнал.
--
-- Помещения снимают чаще компании, и человек без названия своей фирмы через
-- месяц не узнаётся. А колонка source занята другим: там записано, каким
-- путём запись попала в базу («Битрикс24», «заведён с потребностью»).
--
-- lead_source — код из lib/lead-source.ts либо слова агента, если выбрано
-- «другое».
--
-- повторный прогон: ALTER в SQLite не умеет IF NOT EXISTS, поэтому
-- «duplicate column name» при повторе пропускает сам применяющий.
alter table contacts add column company text;
alter table contacts add column lead_source text;
