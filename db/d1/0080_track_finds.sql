-- Находки отслеживания: какой объект подошёл какой заявке, и в какой
-- задаче агент об этом узнал.
--
-- Прежде каждая пара «объект и заявка» становилась своей задачей, и у
-- одного агента их копилось под триста. Теперь задача на агента одна в
-- прогон, а пары лежат здесь и показываются внутри неё ссылками.
create table if not exists track_finds (
  activity_id    text not null references activities (id) on delete cascade,
  object_id      text not null references objects (id) on delete cascade,
  requirement_id text not null references requirements (id) on delete cascade,
  primary key (activity_id, object_id, requirement_id)
);

-- Старые задачи робота — в записи на карточках заявок.
--
-- Не «выполнено»: закрытые задачи считаются работой агента, и триста
-- сделанных дел в статистике были бы неправдой. Срок снимается вместе с
-- видом: запись со сроком в прошлом светилась бы «просрочено».
-- updated_at не трогаем, чтобы они не заняли ленту последних действий.
--
-- instr, а не like: шаблон like в D1 не длиннее 50 байт.
--
-- повторный прогон: открытых задач с таким текстом больше не появляется,
-- робот пишет другой, поэтому строк под условием нет.
insert into audit_log (entity_type, entity_id, action, actor_agent_id, diff, at)
select 'activities', id, 'update', null,
       json_object('kind', json_object('from', 'task', 'to', 'note'),
                   'due_at', json_object('from', due_at, 'to', null)),
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  from activities
 where kind = 'task' and done = 0 and entity_type = 'requirement'
   and instr(body, 'Новый объект по заявке: ') = 1
   and instr(body, 'Нашло отслеживание') > 0;

update notifications set status = 'cancelled'
 where status in ('pending', 'sending')
   and activity_id in (select id from activities
                        where kind = 'task' and done = 0 and entity_type = 'requirement'
                          and instr(body, 'Новый объект по заявке: ') = 1
   and instr(body, 'Нашло отслеживание') > 0);

update activities
   set kind = 'note', due_at = null,
       body = body || char(10) || 'Задача закрыта автоматически.'
 where kind = 'task' and done = 0 and entity_type = 'requirement'
   and instr(body, 'Новый объект по заявке: ') = 1
   and instr(body, 'Нашло отслеживание') > 0;
