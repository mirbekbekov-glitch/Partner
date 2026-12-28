-- Прочитал ли агент утреннюю сводку и что видит по команде админ.
--
-- Telegram не сообщает боту, прочитано ли сообщение: галочек бот не
-- видит. Поэтому отметку ставит сам агент кнопкой под сводкой.
--
-- error — почему сводка не дошла. Без него «не доставлена» неотличима от
-- «нечего было слать»: так сводка двенадцать дней не доходила до агента
-- со ста семьюдесятью делами, и никто об этом не знал.
--
-- повторный прогон: ALTER в SQLite не умеет IF NOT EXISTS, поэтому
-- «duplicate column name» при повторе пропускает сам применяющий; таблица
-- создаётся через if not exists.
alter table digest_sent add column read_at text;
alter table digest_sent add column error text;

-- «Напомнить позже»: когда напомнить и когда напомнили в последний раз.
-- Время — момент в UTC; назначить можно только на тот же рабочий день.
alter table digest_sent add column remind_at text;
alter table digest_sent add column reminded_at text;
create index if not exists digest_sent_remind_idx on digest_sent (remind_at)
  where remind_at is not null;

-- Какое сообщение переписывать, когда кто-то отметился: сводка по команде
-- одна на день и обновляется на месте, а не приходит заново.
create table if not exists team_digest (
  chat_id    integer not null,
  day        text not null,
  message_id integer not null,
  created_at text not null,
  primary key (chat_id, day)
);
