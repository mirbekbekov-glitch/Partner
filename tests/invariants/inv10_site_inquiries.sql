-- ИНВАРИАНТ 10. Заявка с сайта: кто её видит и что с ней можно сделать.
--   заявка не объект и в каталог не попадает;
--   свободную видит любой действующий агент, но без телефона;
--   взятую видит только взявший — двое агентов не читают один контакт;
--   повторная отправка в течение суток второй заявки не создаёт;
--   заявка без направления видна тем, кто работает и с покупкой, и с арендой.
\i tests/actors.sql
\set ON_ERROR_STOP on

-- ---- 10а. Приём с сайта доступен анониму -------------------------------
-- Посетитель не авторизован. Если бы функция требовала агента, форма на
-- сайте не работала бы вовсе.
set role anon;

select app.submit_site_inquiry(
  '0700 11-22-33'::text, 'Азамат'::text, 'sale'::text, 'flat'::text,
  2::int, 'Центр'::text, 75000::numeric, 'USD'::text,
  'нужен лифт и парковка'::text, true::boolean);

reset role;
select test.eq(
  (select count(*)::text from inquiries
    where channel = 'site' and contact_phone like '%112233%'),
  '1', 'заявка с сайта принята от анонима');

-- Запоминаем id, пока строка видна: дальше мы переключимся на агентов, и
-- под RLS подзапрос вернёт NULL, а не строку. Инвариант 9 на этом уже
-- спотыкался — там же про это и написано.
select id as azamat_id from inquiries
 where channel = 'site' and contact_phone like '%112233%' \gset

-- NULL через сравнение с пустой строкой не проверить: test.eq получит
-- <NULL>, а не ''. Поэтому is null, как и в инварианте 9.
select test.ok(
  (select received_by_agent_id from inquiries
    where channel = 'site' and contact_phone like '%112233%') is null,
  'у свежей заявки нет принявшего агента');

-- ---- 10б. Заявка не объект ---------------------------------------------
-- На старом сайте заявки лежали вместе с объявлениями: 278 строк из 280.
-- В каталог они не попадали лишь потому, что их прятал фильтр. Здесь это
-- невозможно физически: каталог читает объекты, заявка лежит в обращениях.
set role anon;
select test.eq(
  (select count(*)::text from public_catalog_v
    where address ilike '%лифт и парковка%'),
  '0', 'заявка не появилась в публичном каталоге');
reset role;

-- ---- 10в. Свободную заявку видит действующий агент ----------------------
set request.jwt.claims = :'claims_bakyt';
set role authenticated;

select test.ok(
  (select count(*) from site_inquiry_feed_v where is_open) > 0,
  'действующий агент видит свободные заявки в ленте');

-- ...но контакта в ленте нет вовсе: RLS прячет строки, а не столбцы,
-- поэтому телефон убран из представления.
select test.eq(
  (select count(*)::text from information_schema.columns
    where table_name = 'site_inquiry_feed_v'
      and column_name in ('contact_phone', 'contact_name')),
  '0', 'в ленте нет ни телефона, ни имени');

-- Контакт чужой (невзятой) заявки не отдаётся и функцией.
select test.eq(
  (select count(*)::text from inquiry_contact(
     :'azamat_id')),
  '0', 'контакт невзятой заявки не отдаётся никому');

-- ---- 10г. Взял — и заявка стала твоей ----------------------------------
select take_inquiry(
  :'azamat_id');

select test.eq(
  (select contact_phone from inquiry_contact(
     :'azamat_id')),
  '+996700112233', 'взявший агент видит телефон');

-- ---- 10д. Второй агент контакт не видит --------------------------------
-- Это главное правило: двое агентов не читают контакт одной взятой заявки.
set request.jwt.claims = :'claims_chyngyz';

select test.eq(
  (select count(*)::text from site_inquiry_feed_v
    where id = :'azamat_id'),
  '0', 'чужая взятая заявка не видна другому агенту');

select test.eq(
  (select count(*)::text from inquiry_contact(
     :'azamat_id')),
  '0', 'чужой агент не получает контакт взятой заявки');

-- Взять уже взятую нельзя.
select test.throws(
  format($$select take_inquiry(%L)$$, :'azamat_id'),
  'TAKEN', 'взять уже взятую заявку нельзя');

-- ---- 10е. Повтор в течение суток не создаёт вторую заявку --------------
set role anon;
select app.submit_site_inquiry('0700 11-22-33'::text, 'Азамат'::text);
reset role;

select test.eq(
  (select count(*)::text from inquiries
    where channel = 'site' and contact_phone like '%112233%'),
  '1', 'повторная отправка за сутки второй заявки не создала');

-- ---- 10ж. Заявка без направления ---------------------------------------
-- Человек может не знать, покупает он или снимает. Такая заявка обязана
-- оставаться видимой: на старом сайте направление угадывалось регулярным
-- выражением по заголовку и терялось.
set role anon;
select app.submit_site_inquiry('0555 44-33-22'::text, 'Гость'::text);
reset role;

select test.ok(
  (select deal_type from inquiries where contact_phone like '%443322%') is null,
  'направление может быть не указано');

set request.jwt.claims = :'claims_bakyt';
set role authenticated;
select test.ok(
  (select count(*) from site_inquiry_feed_v
    where is_open and deal_type is null) > 0,
  'заявка без направления видна в ленте');

-- ---- 10з. Вернуть в ленту может только взявший -------------------------
set request.jwt.claims = :'claims_chyngyz';
select test.throws(
  format($$select release_inquiry(%L)$$, :'azamat_id'),
  'DENIED', 'вернуть чужую заявку нельзя');

set request.jwt.claims = :'claims_bakyt';
select release_inquiry(
  :'azamat_id');

select test.ok(
  (select received_by_agent_id from inquiries
    where channel='site' and contact_phone like '%112233%') is null,
  'возвращённая заявка снова свободна');

-- ---- 10и. Телефон без согласия не отдаётся -----------------------------
set role anon;
select app.submit_site_inquiry(
  '0777 10-20-30'::text, 'Тихий'::text, null::text, null::text, null::int,
  null::text, null::numeric, 'USD'::text, null::text, false::boolean);
reset role;

set request.jwt.claims = :'claims_bakyt';
set role authenticated;
select take_inquiry(
  (select id from inquiries where channel='site' and contact_phone like '%102030%'));

select test.ok(
  (select contact_phone from inquiry_contact(
     (select id from inquiries where channel='site' and contact_phone like '%102030%'))) is null,
  'без согласия телефон не отдаётся даже взявшему');

reset role;
