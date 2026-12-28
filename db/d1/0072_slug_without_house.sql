-- Номер дома стоял в адресе страницы: ориентир был записан как «Арашан 30».
-- Старая ссылка открывается по списку MOVED в lib/db/catalog.ts.
-- повторный прогон: после первого раза строки со старым адресом больше нет, менять нечего.
update objects set slug = 'prodazha-kvartira-2-komn-93-m2-arashan'
 where slug = 'prodazha-kvartira-2-komn-93-m2-arashan-30'
   and not exists (select 1 from objects where slug = 'prodazha-kvartira-2-komn-93-m2-arashan');
