-- повторный прогон: безопасен — таблица создаётся через IF NOT EXISTS,
--   столбец добавляется разово, а строки кладутся через INSERT OR IGNORE
--   по первичному ключу.
-- Кому достаются записи ушедших сотрудников.
--
-- В ленте Битрикса пишут не только нынешние агенты: за три года через
-- портал прошли люди, которых в Liberterra нет. Их комментарии ценны —
-- это переписка о клиентах агентства, а не личные записки.
--
-- Таблица соответствий теперь различает два разных решения, и путать их
-- нельзя:
--
--   same_person — «это тот же человек под другим написанием». Запись
--     достаётся агенту, и подпись в тексте не нужна: поле автора верно.
--
--   handover — «этого человека у нас нет, его записи ведёт такой-то».
--     Запись достаётся агенту, НО подпись настоящего автора остаётся в
--     тексте. Иначе лента утверждала бы, что он это написал, а отличить
--     потом было бы нельзя.
alter table agent_aliases add column kind text not null default 'same_person'
  check (kind in ('same_person', 'handover'));

-- Решение владельца, 10 декабря 2026: записи сотрудников, которых нет в
-- Liberterra, ведёт Нурлан Исмаилов. Имена взяты из подписей уже
-- перенесённых комментариев — это полный список, а не верхушка.
--
-- По запросу на имя, а не одним списком: SQLite не берёт больше пяти
-- частей в составном SELECT, и набор это поймал — «too many terms in
-- compound SELECT». Тринадцать отдельных запросов читаются не хуже.
--
-- Агент берётся подзапросом, а не идентификатором: идентификатор
-- привязал бы схему к одной базе.

insert or ignore into agent_aliases (name_key, agent_id, kind, note, created_at)
select 'бактыбек нурлан уулу', id, 'handover',
       'Битрикс24: сотрудника нет в Liberterra, записи ведёт Нурлан Исмаилов, решение владельца 10.12.2026',
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  from agents where full_name = 'Нурлан Исмаилов';

insert or ignore into agent_aliases (name_key, agent_id, kind, note, created_at)
select 'асейинов санжар', id, 'handover',
       'Битрикс24: сотрудника нет в Liberterra, записи ведёт Нурлан Исмаилов, решение владельца 10.12.2026',
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  from agents where full_name = 'Нурлан Исмаилов';

insert or ignore into agent_aliases (name_key, agent_id, kind, note, created_at)
select 'kozhosabyrov meder', id, 'handover',
       'Битрикс24: сотрудника нет в Liberterra, записи ведёт Нурлан Исмаилов, решение владельца 10.12.2026',
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  from agents where full_name = 'Нурлан Исмаилов';

insert or ignore into agent_aliases (name_key, agent_id, kind, note, created_at)
select 'байтемир осмонов', id, 'handover',
       'Битрикс24: сотрудника нет в Liberterra, записи ведёт Нурлан Исмаилов, решение владельца 10.12.2026',
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  from agents where full_name = 'Нурлан Исмаилов';

insert or ignore into agent_aliases (name_key, agent_id, kind, note, created_at)
select 'асылбеков дастан', id, 'handover',
       'Битрикс24: сотрудника нет в Liberterra, записи ведёт Нурлан Исмаилов, решение владельца 10.12.2026',
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  from agents where full_name = 'Нурлан Исмаилов';

insert or ignore into agent_aliases (name_key, agent_id, kind, note, created_at)
select 'карина сарыева', id, 'handover',
       'Битрикс24: сотрудника нет в Liberterra, записи ведёт Нурлан Исмаилов, решение владельца 10.12.2026',
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  from agents where full_name = 'Нурлан Исмаилов';

insert or ignore into agent_aliases (name_key, agent_id, kind, note, created_at)
select 'city ololo', id, 'handover',
       'Битрикс24: сотрудника нет в Liberterra, записи ведёт Нурлан Исмаилов, решение владельца 10.12.2026',
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  from agents where full_name = 'Нурлан Исмаилов';

insert or ignore into agent_aliases (name_key, agent_id, kind, note, created_at)
select 'байтиков рамиль', id, 'handover',
       'Битрикс24: сотрудника нет в Liberterra, записи ведёт Нурлан Исмаилов, решение владельца 10.12.2026',
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  from agents where full_name = 'Нурлан Исмаилов';

insert or ignore into agent_aliases (name_key, agent_id, kind, note, created_at)
select 'айчурок кызы суйоркул', id, 'handover',
       'Битрикс24: сотрудника нет в Liberterra, записи ведёт Нурлан Исмаилов, решение владельца 10.12.2026',
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  from agents where full_name = 'Нурлан Исмаилов';

insert or ignore into agent_aliases (name_key, agent_id, kind, note, created_at)
select 'пак яна', id, 'handover',
       'Битрикс24: сотрудника нет в Liberterra, записи ведёт Нурлан Исмаилов, решение владельца 10.12.2026',
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  from agents where full_name = 'Нурлан Исмаилов';

insert or ignore into agent_aliases (name_key, agent_id, kind, note, created_at)
select 'алихан', id, 'handover',
       'Битрикс24: сотрудника нет в Liberterra, записи ведёт Нурлан Исмаилов, решение владельца 10.12.2026',
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  from agents where full_name = 'Нурлан Исмаилов';

insert or ignore into agent_aliases (name_key, agent_id, kind, note, created_at)
select 'integrator jarvis', id, 'handover',
       'Битрикс24: сотрудника нет в Liberterra, записи ведёт Нурлан Исмаилов, решение владельца 10.12.2026',
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  from agents where full_name = 'Нурлан Исмаилов';

insert or ignore into agent_aliases (name_key, agent_id, kind, note, created_at)
select 'dzhunushalieva zhazgul', id, 'handover',
       'Битрикс24: сотрудника нет в Liberterra, записи ведёт Нурлан Исмаилов, решение владельца 10.12.2026',
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  from agents where full_name = 'Нурлан Исмаилов';
