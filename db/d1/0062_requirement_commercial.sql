-- Под что ищут помещение. Три колонки, а не одна строка пожеланий:
-- «цветочный магазин» в свободном тексте ищется, а «первый этаж» и
-- «мокрая точка» — нет, их отбирать галочкой.
alter table requirements add column activity text;
alter table requirements add column subkinds text;
alter table requirements add column needs text;
