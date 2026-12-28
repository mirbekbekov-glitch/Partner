-- Отметка, что утренняя сводка за день уже ушла.
--
-- Расписание может сработать дважды — при перезапуске воркера, при
-- повторе платформой, — и без отметки агент получил бы список своих
-- задач два раза подряд. Один раз в день на агента: ключ сам это и
-- держит, вставка идёт через insert or ignore.
--
-- День хранится бишкекский, а не UTC: сводка про рабочий день агента,
-- а он живёт по своим часам.
create table if not exists digest_sent (
  agent_id text not null references agents (id) on delete cascade,
  day      text not null,
  sent_at  text not null,
  primary key (agent_id, day)
);

-- повторный прогон: безопасен — create table if not exists и больше
-- ничего.
