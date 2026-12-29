-- Заметку можно закрепить над лентой и исправить.
--
-- pinned_at — когда закрепили: закреплённые идут от последней. Пусто — не
-- закреплена. edited_at — когда автор менял текст; отдельно от updated_at,
-- которую двигают и передача, и закрепление.
--
-- повторный прогон: ALTER в SQLite не умеет IF NOT EXISTS, поэтому
-- «duplicate column name» при повторе пропускает сам применяющий.
alter table activities add column pinned_at text;
alter table activities add column edited_at text;
