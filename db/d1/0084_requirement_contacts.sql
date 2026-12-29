-- Ещё люди в заявке: у компании решает один, показы смотрит второй, а счёт
-- оплачивает третий. Главный клиент остаётся в requirements.contact_id —
-- на нём держатся доступ к телефону и передача; здесь только остальные.
--
-- повторный прогон: таблица создаётся один раз, данных миграция не меняет.
create table if not exists requirement_contacts (
  requirement_id      text not null references requirements (id) on delete cascade,
  contact_id          text not null references contacts (id) on delete cascade,
  role                text,
  created_at          text not null,
  created_by_agent_id text references agents (id) on delete set null,
  primary key (requirement_id, contact_id)
);

create index if not exists requirement_contacts_contact_idx
  on requirement_contacts (contact_id);
