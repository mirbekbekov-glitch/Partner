-- Отметка коллеги в записи: «@Дастан, она точно на аренду?»
--
-- Так и переписывались до сих пор — именем внутри текста. Имя в тексте
-- не доходит: коллега узнаёт о вопросе, когда сам откроет карточку, а
-- он её не откроет, потому что не знает, что там вопрос.
--
-- Таблица заодно очередь доставки. Отдельной очередью это быть не может:
-- в notifications уникальность стоит на (activity_id, kind), а в одной
-- записи отмечают двоих, и второй был бы молча отброшен. Переписывать же
-- проверку kind у работающей очереди напоминаний ради этого опаснее, чем
-- завести свою.
create table if not exists activity_mentions (
  activity_id text not null references activities (id) on delete cascade,
  agent_id    text not null references agents     (id) on delete cascade,
  status      text not null default 'pending'
                   check (status in ('pending', 'sent', 'failed', 'no_channel')),
  body        text not null,
  attempts    integer not null default 0,
  last_error  text,
  created_at  text not null,
  sent_at     text,
  -- Одного человека в одной записи отмечают один раз.
  primary key (activity_id, agent_id)
);

-- повторный прогон: безопасен — create table if not exists, и других
-- действий в миграции нет.
create index if not exists activity_mentions_pending_idx
  on activity_mentions (status) where status = 'pending';

create index if not exists activity_mentions_agent_idx
  on activity_mentions (agent_id, created_at);
