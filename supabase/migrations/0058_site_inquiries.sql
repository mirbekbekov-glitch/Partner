-- 0058_site_inquiries.sql
-- Заявка с сайта: посетитель сам описывает, что ищет.
--
-- Канал `site` в перечислении inquiry_channel был с самого начала, а пути,
-- которым посетитель создаёт обращение, не было: register_inquiry выдана
-- только authenticated, то есть агенту, записывающему входящий звонок.
-- Эта миграция открывает приём с сайта и добавляет то, без чего заявка
-- бесполезна агенту.
--
-- ОТДЕЛЬНОЙ ТАБЛИЦЫ НЕТ НАМЕРЕННО. Заявка с сайта — это обращение, такое же
-- как звонок или сообщение в WhatsApp, только канал другой. Заводить рядом
-- вторую сущность значит раздвоить воронку: часть обращений в одном месте,
-- часть в другом, и ни один отчёт больше не сходится.
--
-- ЧТО БЫЛО НА СТАРОМ САЙТЕ И ПОЧЕМУ ЗДЕСЬ ИНАЧЕ:
--   1. Заявки лежали вместе с объявлениями — 278 строк из 280. В каталог
--      они не попадали лишь потому, что их прятал фильтр. Здесь заявка
--      физически не объект: она в inquiries, а каталог читает
--      public_catalog_v.
--   2. Направление угадывалось регулярным выражением по заголовку. Здесь
--      посетитель выбирает его сам, и оно хранится полем.
--   3. Район был свободным текстом: 271 написание на 280 заявок. Здесь поле
--      тоже свободное, но подсказывается списком уже известных районов —
--      навязывать справочник, которого у агентов нет, значит получить
--      «Джал» и «джал» в одном отчёте.
--   4. Жизненного цикла не было вовсе. Здесь он есть: взять, вернуть,
--      закрыть — и повторная заявка с того же телефона в течение суток
--      второй строки не создаёт.

-- ---------------------------------------------------------------------------
-- Обращение без принявшего агента
-- ---------------------------------------------------------------------------
-- До сих пор у обращения всегда был принявший: агент записывал то, что
-- услышал сам. Заявка с сайта приходит, когда её ещё никто не взял, и
-- received_by_agent_id у неё пуст, пока кто-то не возьмёт в работу.
--
-- Ограничение не снято, а сужено: пустым принявший может быть только у
-- заявки с сайта. Обращение, записанное агентом вручную, по-прежнему обязано
-- иметь автора — иначе в воронке появятся ничьи строки.

alter table inquiries alter column received_by_agent_id drop not null;

alter table inquiries add constraint inquiries_receiver_required
  check (channel = 'site' or received_by_agent_id is not null);

-- Когда заявку взяли в работу. Отдельно от received_at: пришла она раньше,
-- чем её увидели, и разница между этими моментами — то самое время ответа,
-- за которым имеет смысл следить.
alter table inquiries add column taken_at timestamptz;

-- Ограничения «taken_at заполнен ровно тогда, когда есть принявший» здесь
-- намеренно НЕТ. Обращения с канала site существовали и до этой миграции —
-- их заводил агент руками, принявший у них есть, а момента взятия из ленты
-- не было и быть не могло. Ограничение объявило бы эти строки неверными,
-- хотя они верны: просто пришли другим путём.

-- ---------------------------------------------------------------------------
-- Что именно ищет человек
-- ---------------------------------------------------------------------------
-- Свободного body мало: по нему нельзя ни отфильтровать ленту, ни перенести
-- заявку в потребность без ручного перепечатывания. Поля повторяют те, что
-- уже есть у объектов и потребностей, чтобы перенос был переносом, а не
-- вводом заново.

alter table inquiries add column deal_type       deal_type;
alter table inquiries add column housing_type    object_kind;
alter table inquiries add column rooms           smallint
  check (rooms is null or rooms between 1 and 20);
alter table inquiries add column zone            text;
alter table inquiries add column budget_max      numeric
  check (budget_max is null or budget_max > 0);
alter table inquiries add column budget_currency character(3) not null default 'USD';

-- Согласие показать телефон агенту. Без него заявка не бесполезна: агент
-- видит параметры поиска и может предложить объект, просто позвонить не
-- сможет. Это осознанный выбор человека, а не галочка для вида.
alter table inquiries add column contact_consent boolean not null default true;

comment on column inquiries.taken_at is
  'Когда заявку взяли в работу. Разница с received_at — время ответа.';
comment on column inquiries.contact_consent is
  'Согласие показать телефон взявшему агенту. Без него виден только запрос.';

-- Лента заявок читается часто и всегда одинаково: свободные сверху, свежие
-- первыми. Без индекса это перебор всей таблицы обращений.
create index inquiries_site_open_idx on inquiries (received_at desc)
  where channel = 'site' and received_by_agent_id is null;

-- ---------------------------------------------------------------------------
-- Кто видит свободную заявку
-- ---------------------------------------------------------------------------
-- Политика inquiries_read показывает обращение принявшему и его руководителю.
-- Для свободной заявки принявшего нет, и под эту политику она не попадает —
-- то есть не видна никому. Добавляем ровно один случай: свободную заявку с
-- сайта видит любой действующий агент.
--
-- Взятая заявка снова уходит под старую политику и становится видна только
-- взявшему. Это и есть требование «двое агентов не видят контакт одной
-- взятой заявки» — оно выполняется самой моделью, без отдельной проверки.

create policy inquiries_read_open_site on inquiries for select
  using (
    channel = 'site'
    and received_by_agent_id is null
    and exists (
      select 1 from agents a
       where a.id = app.current_agent_id() and a.status = 'approved'
    )
  );

comment on policy inquiries_read_open_site on inquiries is
  'Свободную заявку с сайта видит любой действующий агент. Как только её '
  'взяли, она уходит под inquiries_read и видна только взявшему.';

-- ---------------------------------------------------------------------------
-- Лента: запрос без телефона
-- ---------------------------------------------------------------------------
-- RLS прячет строки, но не столбцы: агент, которому видна свободная заявка,
-- увидел бы и телефон. Поэтому лента читается через представление, где
-- телефона и имени нет вовсе, а контакт выдаётся отдельной функцией только
-- тому, кто заявку взял.

create or replace view site_inquiry_feed_v
with (security_invoker = true) as
  select
    i.id,
    i.received_at,
    i.taken_at,
    i.received_by_agent_id,
    i.status,
    i.deal_type,
    i.housing_type,
    i.rooms,
    i.zone,
    i.budget_max,
    i.budget_currency,
    i.contact_consent,
    i.body,
    (i.received_by_agent_id is null)                      as is_open,
    (i.received_by_agent_id = app.current_agent_id())     as is_mine
  from inquiries i
 where i.channel = 'site';

comment on view site_inquiry_feed_v is
  'Лента заявок с сайта БЕЗ контакта. Имя и телефон отдаёт inquiry_contact() '
  'и только агенту, который заявку взял.';

grant select on site_inquiry_feed_v to authenticated;
revoke all on site_inquiry_feed_v from anon;

-- ---------------------------------------------------------------------------
-- Приём заявки с сайта
-- ---------------------------------------------------------------------------
create or replace function app.submit_site_inquiry(
  p_phone           text,
  p_name            text default null,
  p_deal            text default null,
  p_housing_type    text default null,
  p_rooms           int  default null,
  p_zone            text default null,
  p_budget          numeric default null,
  p_budget_currency text default 'USD',
  p_wishes          text default null,
  p_consent         boolean default true
) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_phone text;
  v_recent int;
begin
  -- Телефон — единственное обязательное поле: без него заявка не заявка,
  -- перезвонить некому.
  v_phone := app.normalize_phone(p_phone);
  if v_phone is null then
    raise exception 'BAD_PHONE' using errcode = 'check_violation';
  end if;

  -- Повторная отправка с того же телефона в течение суток второй строки не
  -- создаёт. Человек, не получивший мгновенного ответа, жмёт «отправить»
  -- ещё раз — и на старом сайте это давало дубли, по которым звонили дважды.
  select count(*) into v_recent
    from inquiries
   where channel = 'site'
     and contact_phone = v_phone
     and received_at > now() - interval '24 hours';

  if v_recent > 0 then
    -- Молча и успешно: человеку незачем знать, что его уже записали, он
    -- просто не должен получить второй звонок.
    return;
  end if;

  -- Грубое ограничение частоты: больше тридцати заявок с сайта за час —
  -- это не люди.
  select count(*) into v_recent
    from inquiries
   where channel = 'site' and received_at > now() - interval '1 hour';

  if v_recent > 30 then
    raise exception 'TOO_MANY' using errcode = 'check_violation';
  end if;

  insert into inquiries (
    channel, source, intent, received_at, received_by_agent_id,
    contact_name, contact_phone, body, status,
    deal_type, housing_type, rooms, zone,
    budget_max, budget_currency, contact_consent
  ) values (
    'site', 'liberterra.kg', 'demand', now(), null,
    nullif(btrim(coalesce(p_name, '')), ''), v_phone,
    nullif(btrim(coalesce(p_wishes, '')), ''), 'new',
    nullif(p_deal, '')::deal_type,
    nullif(p_housing_type, '')::object_kind,
    p_rooms,
    nullif(btrim(coalesce(p_zone, '')), ''),
    p_budget,
    coalesce(nullif(p_budget_currency, ''), 'USD'),
    coalesce(p_consent, true)
  );
end $$;

-- Публичная дверь приёма живёт в схеме app, а не в public. Так устроено у
-- всей анонимной части: инвариант 15 требует, чтобы из public анониму не было
-- открыто ни одной функции, и перечисляет поимённо те функции app, что ему
-- доступны. Обёртка в public была бы ровно тем исключением, которое этот
-- инвариант и ловит.
grant execute on function app.submit_site_inquiry(
  text, text, text, text, int, text, numeric, text, text, boolean)
  to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Взять в работу и вернуть в ленту
-- ---------------------------------------------------------------------------
create or replace function app.take_inquiry(p_id uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_agent uuid := app.current_agent_id();
  v_taken uuid;
begin
  if v_agent is null then
    raise exception 'DENIED' using errcode = 'insufficient_privilege';
  end if;

  -- Блокировка строки, а не проверка-потом-запись: двое агентов нажимают
  -- «взять» одновременно, и без блокировки оба получают заявку.
  select received_by_agent_id into v_taken
    from inquiries where id = p_id and channel = 'site' for update;

  if not found then
    raise exception 'BAD_INPUT' using errcode = 'check_violation';
  end if;
  if v_taken is not null then
    raise exception 'TAKEN' using errcode = 'check_violation';
  end if;

  update inquiries
     set received_by_agent_id = v_agent, taken_at = now()
   where id = p_id;
end $$;

create or replace function take_inquiry(p_id uuid) returns void
  language sql security definer set search_path = public, pg_temp as $$
  select app.take_inquiry(p_id);
$$;

create or replace function app.release_inquiry(p_id uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_agent uuid := app.current_agent_id();
begin
  -- Вернуть может только тот, кто взял: иначе заявку уводят из-под коллеги.
  update inquiries
     set received_by_agent_id = null, taken_at = null
   where id = p_id and channel = 'site'
     and received_by_agent_id = v_agent
     and status = 'new';

  if not found then
    raise exception 'DENIED' using errcode = 'insufficient_privilege';
  end if;
end $$;

create or replace function release_inquiry(p_id uuid) returns void
  language sql security definer set search_path = public, pg_temp as $$
  select app.release_inquiry(p_id);
$$;

revoke all on function take_inquiry(uuid) from public;
revoke all on function release_inquiry(uuid) from public;
grant execute on function take_inquiry(uuid) to authenticated;
grant execute on function release_inquiry(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Контакт — только взявшему
-- ---------------------------------------------------------------------------
-- Единственная дверь к имени и телефону заявки с сайта. Проверка внутри, а
-- не в политике, потому что RLS прячет строки, а прятать надо столбцы.

create or replace function app.inquiry_contact(p_id uuid)
  returns table (contact_name text, contact_phone text)
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_agent uuid := app.current_agent_id();
begin
  return query
    select i.contact_name,
           case when i.contact_consent then i.contact_phone else null end
      from inquiries i
     where i.id = p_id
       and i.channel = 'site'
       and i.received_by_agent_id is not null
       and i.received_by_agent_id = v_agent;
end $$;

create or replace function inquiry_contact(p_id uuid)
  returns table (contact_name text, contact_phone text)
  language sql security definer set search_path = public, pg_temp as $$
  select * from app.inquiry_contact(p_id);
$$;

revoke all on function inquiry_contact(uuid) from public;
grant execute on function inquiry_contact(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Внутренние функции закрыты
-- ---------------------------------------------------------------------------
-- PostgreSQL выдаёт execute роли PUBLIC на каждую новую функцию. Для функций
-- схемы app это значит, что внутреннюю дверь можно открыть мимо публичной
-- обёртки — со всеми её проверками. Инвариант 15 ловит такие функции, и
-- поймал эти четыре.
revoke all on function app.submit_site_inquiry(
  text, text, text, text, int, text, numeric, text, text, boolean) from public;
revoke all on function app.take_inquiry(uuid)    from public;
revoke all on function app.release_inquiry(uuid) from public;
revoke all on function app.inquiry_contact(uuid) from public;
