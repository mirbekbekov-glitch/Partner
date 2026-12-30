-- Клиент, которого уже ведёт один агент, позвонил другому. Строка — одно
-- уведомление одному из двоих: и очередь на отправку в Telegram, и запись,
-- которая висит в кабинете, пока агент не нажмёт «Понятно».
--
-- повторный прогон: таблица и индексы создаются один раз, данных не меняет.
create table if not exists client_clashes (
  id             text primary key,
  call_id        text not null references calls (id) on delete cascade,
  contact_id     text not null references contacts (id) on delete cascade,
  -- Кто ведёт клиента и кому он позвонил.
  lead_agent_id  text not null references agents (id) on delete cascade,
  caller_id      text not null references agents (id) on delete cascade,
  -- Кому из двоих эта строка.
  agent_id       text not null references agents (id) on delete cascade,
  called_at      text not null,
  body           text not null,
  path           text,
  status         text not null default 'pending'
                      check (status in ('pending', 'sent', 'failed', 'no_channel')),
  attempts       integer not null default 0,
  claimed_at     text,
  last_error     text,
  created_at     text not null,
  sent_at        text,
  seen_at        text
);

create unique index if not exists client_clashes_once_idx on client_clashes (call_id, agent_id);
create index if not exists client_clashes_agent_idx on client_clashes (agent_id, seen_at, created_at);
create index if not exists client_clashes_contact_idx on client_clashes (contact_id, caller_id, called_at);
