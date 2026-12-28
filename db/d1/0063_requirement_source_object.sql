-- По какому объявлению позвонили.
--
-- Человек звонит по конкретному объекту, а ищет в итоге другое: тот
-- сдан, тот дорог. Без этой связи непонятно, какое объявление приводит
-- звонки, и разговор начинается заново — «а по какому вы звонили?».
--
-- on delete set null: объект могут удалить, а потребность остаётся
-- работой агента и исчезнуть вместе с ним не должна.
alter table requirements add column source_object_id text
  references objects (id) on delete set null;

create index if not exists requirements_source_object_idx
  on requirements (source_object_id);
