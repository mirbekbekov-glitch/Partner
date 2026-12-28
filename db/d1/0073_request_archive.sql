-- Почему заявка убрана в архив.
--
-- Свободные заявки копились месяцами: клиент уже нашёл, а закрыть было
-- нечем — closed требует агента, который заявку вёл, а её никто не вёл.
-- Администратор убирает такие в архив (status = 'expired', агент пуст),
-- и ни в чьи закрытые они не попадают. Причина — здесь, а не в
-- closed_reason: тот по условию таблицы заполнен только у closed.
--
-- повторный прогон: ALTER в SQLite не умеет IF NOT EXISTS, поэтому
-- «duplicate column name» при повторе пропускает сам применяющий.
alter table requests add column archive_reason text
  check (archive_reason is null or archive_reason in
         ('overdue', 'found_self', 'changed_mind', 'no_answer', 'spam', 'other'));
