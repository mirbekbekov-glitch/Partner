-- Справочник районов Бишкека.
--
-- Таблица стояла пустой, и поле района в заявке было пустым списком:
-- человек печатал словами, а слой доступа клал написанное в
-- district_other. Отсюда разнобой написаний, по которому нельзя
-- отфильтровать.
--
-- Состав берётся из lib/geo.ts — того же списка, по которому ищут в
-- каталоге. Два источника названий разошлись бы, и район из заявки
-- перестал бы совпадать с районом объявления.
--
-- sort держит порядок geo.ts: микрорайоны по номеру, дальше ориентиры
-- с севера на юг. По алфавиту «10 микрорайон» встал бы перед «3».
--
-- insert or ignore: миграции прогоняются на каждом развёртывании, а id
-- здесь постоянный, не случайный — повтор не задваивает строки.

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-01', 'Бишкек', '3 микрорайон', '3 микрорайон', 1, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-02', 'Бишкек', '4 микрорайон', '4 микрорайон', 2, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-03', 'Бишкек', '5 микрорайон', '5 микрорайон', 3, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-04', 'Бишкек', '6 микрорайон', '6 микрорайон', 4, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-05', 'Бишкек', '7 микрорайон', '7 микрорайон', 5, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-06', 'Бишкек', '8 микрорайон', '8 микрорайон', 6, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-07', 'Бишкек', '9 микрорайон', '9 микрорайон', 7, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-08', 'Бишкек', '10 микрорайон', '10 микрорайон', 8, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-09', 'Бишкек', '11 микрорайон', '11 микрорайон', 9, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-10', 'Бишкек', '12 микрорайон', '12 микрорайон', 10, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-11', 'Бишкек', 'Центр', 'центр', 11, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-12', 'Бишкек', 'Золотой квадрат', 'золотой квадрат', 12, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-13', 'Бишкек', 'Бульвар Эркиндик', 'бульвар эркиндик', 13, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-14', 'Бишкек', 'Филармония', 'филармония', 14, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-15', 'Бишкек', 'Моссовет', 'моссовет', 15, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-16', 'Бишкек', 'Южные ворота', 'южные ворота', 16, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-17', 'Бишкек', 'Ошский рынок', 'ошский рынок', 17, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-18', 'Бишкек', 'Аламедин базар', 'аламедин базар', 18, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-19', 'Бишкек', 'Ак-Орго', 'ак-орго', 19, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-20', 'Бишкек', 'Ак-Ордо', 'ак-ордо', 20, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-21', 'Бишкек', 'Арча-Бешик', 'арча-бешик', 21, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-22', 'Бишкек', 'Шлагбаум', 'шлагбаум', 22, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-23', 'Бишкек', 'Рабочий городок', 'рабочий городок', 23, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-24', 'Бишкек', 'Аламедин-1', 'аламедин-1', 24, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-25', 'Бишкек', 'Тунгуч', 'тунгуч', 25, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-26', 'Бишкек', 'Дордой', 'дордой', 26, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-27', 'Бишкек', 'Кара-Жыгач', 'кара-жыгач', 27, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-28', 'Бишкек', 'Пишпек', 'пишпек', 28, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-29', 'Бишкек', 'Кызыл-Аскер', 'кызыл-аскер', 29, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-30', 'Бишкек', 'Политех', 'политех', 30, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-31', 'Бишкек', 'Восток-5', 'восток-5', 31, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-32', 'Бишкек', 'Киргизия-1', 'киргизия-1', 32, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-33', 'Бишкек', 'Учкун', 'учкун', 33, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-34', 'Бишкек', 'Маевка', 'маевка', 34, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-35', 'Бишкек', 'Орто-Сай', 'орто-сай', 35, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-36', 'Бишкек', 'Мадина', 'мадина', 36, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-37', 'Бишкек', 'Юг-2', 'юг-2', 37, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-38', 'Бишкек', 'Кок-Жар', 'кок-жар', 38, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-39', 'Бишкек', 'Ала-Тоо', 'ала-тоо', 39, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-40', 'Бишкек', 'Чон-Арык', 'чон-арык', 40, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-41', 'Бишкек', 'Джал', 'джал', 41, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-42', 'Бишкек', 'Верхний Джал', 'верхний джал', 42, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-43', 'Бишкек', 'Нижний Джал', 'нижний джал', 43, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-44', 'Бишкек', 'Асанбай', 'асанбай', 44, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-45', 'Бишкек', 'Тэц', 'тэц', 45, 1, '2026-11-30T00:00:00.000Z');

insert or ignore into districts (id, city, name, name_normalized, sort, active, created_at)
  values ('bishkek-46', 'Бишкек', 'БЧК', 'бчк', 46, 1, '2026-11-30T00:00:00.000Z');
