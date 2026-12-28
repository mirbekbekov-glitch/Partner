-- Районы тридцати объектам Бишкека и сёла восьми иссык-кульским.
--
-- Район пуст у 38 из 40 опубликованных, и фильтр по району почти ничего не
-- находил. Места взяты из наших же объявлений на house.kg, список проверил
-- владелец 28.12.2026. Два объекта на Байтик Баатыра записаны «Южные
-- ворота», как соседний, а не «Магистраль».
--
-- повторный прогон: заполняется только пустой район и только прежнее
-- написание села; поправленное агентом после этого не трогается.
update objects set zone = '12 микрорайон', search_text = trim(search_text || ' 12 микрорайон')
 where id in ('hk-87909946ab28387ec8164-40722891')
   and (zone is null or trim(zone) = '');
update objects set zone = 'Магистраль', search_text = trim(search_text || ' магистраль')
 where id in ('hk-47009186aead0f0448a30-11922487', 'hk-25308876a896a26b53eb2-14241067')
   and (zone is null or trim(zone) = '');
update objects set zone = 'Южные ворота', search_text = trim(search_text || ' южные ворота')
 where id in ('hk-35258856a896b83e0e880-55910556', 'hk-63941806a82cacabb86d2-24694631')
   and (zone is null or trim(zone) = '');
update objects set zone = 'Филармония', search_text = trim(search_text || ' филармония')
 where id in ('hk-42375616b190ccc875b53-99248423', 'hk-53513116ad6031f0b0d83-29243297', 'hk-31136046a201c59710e96-08538620')
   and (zone is null or trim(zone) = '');
update objects set zone = 'Политех', search_text = trim(search_text || ' политех')
 where id in ('hk-13818866ac9de849904e9-44586556', 'hk-21937936a4609fa1fbc62-39075281')
   and (zone is null or trim(zone) = '');
update objects set zone = 'VEFA', search_text = trim(search_text || ' vefa')
 where id in ('hk-54999956a7d929b2ba3a3-85124234', 'hk-8426856b1a9093063685-88903799')
   and (zone is null or trim(zone) = '');
update objects set zone = 'Кок-Жар', search_text = trim(search_text || ' кок-жар')
 where id in ('hk-65722446b08e9066f6712-21702150', 'hk-80925486a69d3cb8f9239-01321971')
   and (zone is null or trim(zone) = '');
update objects set zone = 'Золотой квадрат', search_text = trim(search_text || ' золотой квадрат')
 where id in ('hk-67268096a840aee741f18-08400970', 'hk-16932746a437f2f2ce8b1-57050181')
   and (zone is null or trim(zone) = '');
update objects set zone = 'Московская - Уметалиева', search_text = trim(search_text || ' московская - уметалиева')
 where id in ('hk-25734606b1e9372c91412-54229119')
   and (zone is null or trim(zone) = '');
update objects set zone = '7 микрорайон', search_text = trim(search_text || ' 7 микрорайон')
 where id in ('hk-45411416ab2076ba95982-87946038')
   and (zone is null or trim(zone) = '');
update objects set zone = 'АУЦА', search_text = trim(search_text || ' ауца')
 where id in ('hk-59687886a8968bc5368b3-67104045')
   and (zone is null or trim(zone) = '');
update objects set zone = 'Военторг', search_text = trim(search_text || ' военторг')
 where id in ('hk-42584576a9a65c47aa5a0-04249501')
   and (zone is null or trim(zone) = '');
update objects set zone = 'Академия Наук', search_text = trim(search_text || ' академия наук')
 where id in ('hk-86267446a5f34a663dd68-01331070')
   and (zone is null or trim(zone) = '');
update objects set zone = 'Бишкек-Парк', search_text = trim(search_text || ' бишкек-парк')
 where id in ('hk-40776176b085c077c3694-13948978')
   and (zone is null or trim(zone) = '');
update objects set zone = 'Карла Маркса', search_text = trim(search_text || ' карла маркса')
 where id in ('hk-75606176b096471b722b7-96182019', 'hk-14755026ae46394a64e34-12481428')
   and (zone is null or trim(zone) = '');
update objects set zone = 'Сквер Тоголок Молдо', search_text = trim(search_text || ' сквер тоголок молдо')
 where id in ('hk-60619536af1876600be79-38845166')
   and (zone is null or trim(zone) = '');
update objects set zone = 'Госрегистр', search_text = trim(search_text || ' госрегистр')
 where id in ('hk-9222486b169433a3e870-85563925', 'hk-15926296b1fd5d6151957-96841926')
   and (zone is null or trim(zone) = '');
update objects set zone = 'Церковь', search_text = trim(search_text || ' церковь')
 where id in ('hk-44225616b1a8f9bc2a1f1-51377103')
   and (zone is null or trim(zone) = '');
update objects set zone = 'Душанбинка', search_text = trim(search_text || ' душанбинка')
 where id in ('hk-93021976b1900b2146586-73246497')
   and (zone is null or trim(zone) = '');
update objects set zone = 'Дворец спорта', search_text = trim(search_text || ' дворец спорта')
 where id in ('hk-57285926aae682bd42bf6-28435599')
   and (zone is null or trim(zone) = '');
update objects set city = 'Бостери', region = 'Иссык-Кульская область',
       search_text = trim(replace(search_text, 'с. бостери', 'бостери'))
 where id in ('6b03422a-be3f-48c2-a752-8b8428bc8b1a',
              'hk-70383926b09733d2dea38-62171943',
              'hk-27255306b0968f9af5470-96272400')
   and (city in ('', 'с. Бостери') or region is null);
update objects set city = 'Кош-Коль', region = 'Иссык-Кульская область',
       search_text = trim(replace(search_text, 'с. кош-коль', 'кош-коль'))
 where id in ('hk-64059346a96c73923d7a8-54268344',
              'hk-52432006a96c633dc5ed7-67379891',
              'hk-99814246a96c5bcc0c106-85032502',
              'hk-1109866a96c3e8bc7953-00453519')
   and (city in ('', 'с. Кош-Коль') or region is null);
update objects set city = 'Сары-Ой', region = 'Иссык-Кульская область',
       search_text = trim(replace(search_text, 'с. сары-ой', 'сары-ой'))
 where id in ('hk-20693456a7b0c37ac7aa6-22336938')
   and (city in ('', 'с. Сары-Ой') or region is null);
