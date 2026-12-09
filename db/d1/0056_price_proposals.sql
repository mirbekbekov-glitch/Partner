-- Предложение цены собственнику — и его ответ.
--
-- ЗАЧЕМ ОТДЕЛЬНАЯ СУЩНОСТЬ, А НЕ ПРОСТО СМЕНА ЦЕНЫ. Цену в карточке
-- агент может поменять и так, в одно поле. Но между «агент решил» и
-- «собственник согласился» лежит весь разговор, ради которого считались
-- доводы, и этот разговор до сих пор нигде не хранился: он был в
-- телефоне агента. Через месяц никто не докажет, что снижение
-- согласовывали, — и собственник прав, спрашивая «кто вам разрешил».
--
-- ДОВОДЫ ХРАНЯТСЯ СНИМКОМ. Рынок и спрос меняются каждый день; строки,
-- которые собственник прочитал, должны остаться теми же, что он читал.
-- Пересчитать их позже — значит показать ему другое обоснование под его
-- же согласием.
--
-- Ссылка открывается БЕЗ ВХОДА — собственник не агент и регистрироваться
-- не станет, — поэтому токен длинный и случайный, как у КП.
create table if not exists price_proposals (
  id                  text primary key,
  object_id           text not null references objects(id) on delete cascade,
  created_by_agent_id text not null references agents(id),
  token               text not null unique,
  -- Цена на момент предложения: без неё через полгода не понять, от
  -- чего снижали, — текущая цена к тому времени другая.
  was_price_minor     integer not null,
  price_minor         integer not null,
  currency            text not null,
  reasons             text not null,
  status              text not null default 'pending',
  note                text,
  created_at          text not null,
  opened_at           text,
  decided_at          text
);

create index if not exists idx_price_proposals_object
  on price_proposals(object_id, created_at desc);
