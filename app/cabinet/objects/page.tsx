import { NO_SHARE } from '@/lib/object-status';
import { partnerZero } from '@/lib/partner-label';
import { whenDate } from '@/lib/when';
import Link from 'next/link';
import { HOUSE_GAP_SHORT } from '@/lib/house-gap';
import { usdRate } from '@/lib/db/fx';
import { KIND_FILTER } from '@/lib/request-labels';
import { objectQuery } from '@/lib/object-query';
import { hiddenPicks } from '@/lib/filter-words';
import { RowLink } from '../RowLink';
import {
  objectList, objectTally, STALE_DAYS, type ObjectListItem,
} from '@/lib/db/cabinet';
import { approvedColleagues } from '@/lib/db/agents';
import { currentAgent } from '@/lib/db/session';
import { PAGE_SIZE, pageHref, parseFilters, exportHref, money, day } from '@/lib/list-params';
import { Pager } from '../Pager';
import { SortTh } from '../SortTh';
import { stateLabel } from '@/lib/object-state';
import { ZoneFilter } from '../ZoneFilter';
import { Thumb } from '../Thumb';
import { somShort } from '@/lib/money-short';
import { plural } from '@/lib/plural';
import { nameShort } from '@/lib/person-name';
import { FlashToast } from '../FlashToast';
import { firstPhoto } from '@/lib/catalog-params';
import { telHref, phoneText } from '@/lib/contact-links';

export const metadata = { title: 'Объекты' };

const BASE = '/cabinet/objects';
const CLOSED = '/cabinet/closed';

/** Порядок списка: ключ в адресе и подпись в поле. */
const SORTS: Record<string, string> = {
  actual: 'актуальности',
  created: 'дате заведения',
  price: 'цене',
  area: 'площади',
  matches: 'числу подборов',
  address: 'адресу',
};


/**
 * Сколько дней объявление держится на доверии — словами, если это уже
 * много. Пустая строка значит «подтверждали недавно, писать не о чем».
 *
 * Пишем срок, а не только дату: «04.12» читается как «недавно», пока не
 * посчитаешь дни, а «12 дней» считать не надо.
 */
function staleAge(actual: string): string {
  const days = Math.floor((Date.now() - Date.parse(actual)) / 86_400_000);
  if (!Number.isFinite(days) || days < STALE_DAYS) return '';
  const ten = days % 100;
  const one = days % 10;
  const word = ten >= 11 && ten <= 14 ? 'дней'
    : one === 1 ? 'день' : one >= 2 && one <= 4 ? 'дня' : 'дней';
  return `${days} ${word}`;
}

export default async function ObjectsList({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const f = parseFilters(await searchParams);
  // Кто я — нужно для «моих» и «моей организации».
  const me = await currentAgent();

  // Список коллег для выбора конкретного агента. Видят его все одобренные:
  // это не чувствительные данные, а имена для фильтра.
  const colleagues = await approvedColleagues().catch(() => []);

  let rows: ObjectListItem[] = [];
  let total = 0;
  let error: string | null = null;
  let tally: Awaited<ReturnType<typeof objectTally>> | null = null;
  let staleCount = 0;
  let houseCount = 0;
  // Пересчёт должен быть виден: человек вправе знать, по какому курсу
  // и на какое число сведён порядок.
  const rate = await usdRate().catch(() => null);

  // ОДИН набор условий на список и на сводку под фильтром. Разойдись
  // они — число над таблицей считало бы не то, что в таблице лежит, и
  // заметить это можно было бы только пересчитав руками.
  const picked = objectQuery(f);

  try {
    // Сводка идёт рядом со списком, а не после него: это два запроса,
    // и последовательно они дали бы два круга до первой отрисовки.
    const [listed, counted, stale, house] = await Promise.all([
      objectList({ ...picked, sort: f.sort, dir: f.dir, page: f.page }),
      // Упавшая сводка не должна уносить список: она вторым слоем.
      objectTally(picked).catch(() => null),
      // Сколько объявлений держится на доверии. Считается ВНЕ текущего
      // отбора: это напоминание, а не часть выдачи, и пропадать при
      // сужении поиска оно не должно.
      objectList({ view: 'active', stale: true, perPage: 1 })
        .then((p) => p.total).catch(() => 0),
      objectList({ view: 'all', house: true, perPage: 1 })
        .then((p) => p.total).catch(() => 0),
    ]);
    rows = listed.rows;
    total = listed.total;
    tally = counted;
    staleCount = stale;
    houseCount = house;
  } catch (e) {
    error = e instanceof Error ? e.message : 'Не удалось загрузить объекты.';
  }

  const count = total;

  const hidden = hiddenPicks(f, { money: 'цена', sorts: SORTS, usual: 'actual' });

  const staleHref = f.stale ? BASE : `${BASE}?stale=1`;

  return (
    <>
      <FlashToast />
      <div className="head">
        <h1>Объекты</h1>
        <span className="actions">
          {/* Обычная ссылка, а не Link: ответ — файл, и клиентская
              навигация ему только мешает. */}
          {/* «Новый объект» убран: то же самое делает «Создать» в шапке.
              Ссылка осталась в пустом списке, где заводить объект —
              единственный разумный следующий шаг. */}
          <a className="btn ghostlink" href={exportHref(BASE, f)}>CSV</a>
        </span>
      </div>
      {/* Счёт описывает то, что на экране. «Всего», пока архив скрыт,
          расходилось бы с числом объектов в базе. */}
      {/* НАПОМИНАНИЕ, А НЕ УКОР. Подтверждение актуальности — обещание
          покупателю: объявление, которого неделю никто не трогал,
          обещает то, чего, может быть, уже нет. Проверить это может
          только агент, а для этого он должен видеть, что проверять.
          Поэтому строка появляется, лишь когда есть что подтверждать, и
          ведёт сразу в список таких объектов. */}
      {staleCount > 0 ? (
        <p className={f.stale ? 'stale-note on' : 'stale-note'}>
          <Link href={staleHref}>
            {f.stale ? 'Показаны объекты без подтверждения' : 'Давно не подтверждали'}
            {' — '}<b className="mono">{staleCount}</b>
          </Link>
          {f.stale ? <> · <Link href={BASE}>показать все</Link></> : null}
        </p>
      ) : null}

      {/* Объект сдали и сняли с площадки, а у нас он ещё на сайте — или
          наоборот. Сверяет расписание, решает агент. */}
      {houseCount > 0 || f.house ? (
        <p className={f.house ? 'stale-note on' : 'stale-note'}>
          <Link href={`${BASE}?house=1`}>
            {f.house ? 'Показаны объекты, которые расходятся с house.kg' : 'Расходятся с house.kg'}
            {' — '}<b className="mono">{houseCount}</b>
          </Link>
          {f.house ? <> · <Link href={BASE}>показать все</Link></> : null}
        </p>
      ) : null}

      <p className="sub">
        Собственник виден тем, кому он положен.
        {!f.state ? (
          <> Завершённые сделки — <Link href={CLOSED}>в отдельном разделе</Link>.</>
        ) : null}
      </p>

      {/* Подпись над каждым полем, а не подсказка внутри. Подсказка
          пропадает с первым введённым символом, а у списка — с первым
          выбором: «сделка: любая» сменяется на «продажа», и строка
          фильтров превращается в набор слов без признака, по какому
          полю каждое. Поэтому и в списках первый пункт теперь просто
          «любая»: что именно любое, сказано подписью. */}
      {/* noValidate: браузер не отправит форму с негодным числом в свёрнутой
          части и не скажет почему. Негодное число отбросит parseFilters. */}
      {/* key: «сбросить» меняет адрес без перезагрузки, а выбранное в списках
          браузер держит сам. Без новой формы следующий «Фильтр» молча
          применял старые условия. */}
      <form key={pageHref('', f, 1)} className="filters need-filters" method="get" noValidate>
        {/* Адрес и собственник одним полем: объект ищут и по улице, и по
            имени хозяина, и по его номеру. */}
        <label className="fld">
          <span>Адрес, собственник, телефон</span>
          <input
            name="q"
            type="search"
            placeholder="Токомбаева, Руслан, 0555…"
            defaultValue={f.q ?? ''}
          />
        </label>
        <label className="fld">
          <span>Сделка</span>
          <select name="deal" defaultValue={f.deal ?? ''}>
            <option value="">любая</option>
            <option value="sale">продажа</option>
            <option value="rent">аренда</option>
          </select>
        </label>
        <label className="fld">
          <span>Состояние</span>
          <select name="state" defaultValue={f.state ?? ''}>
            {/* Не «любое»: без выбора список показывает только то, с чем
                идёт работа. Обещать «любое» и скрывать архив — врать
                подписью. Архив достаётся отсюда же, выбором. */}
            <option value="">в работе</option>
            <option value="draft">черновик</option>
            <option value="published">опубликован</option>
            <option value="withdrawn">в архиве</option>
          </select>
        </label>
        <label className="fld">
          <span>Чьи</span>
          <select name="src" defaultValue={f.src ?? ''}>
            <option value="">все</option>
            <option value="me">только мои</option>
            {me?.organization_id ? <option value="org">моего агентства</option> : null}
            <option value="other">других агентств</option>
            {(colleagues ?? [])
              .filter((c) => c.id !== me?.id)
              .map((c) => (
                <option key={c.id} value={c.id}>{c.full_name}</option>
              ))}
          </select>
        </label>
        <button type="submit" className="ghost">Фильтр</button>
        {/* «Давно не подтверждали» приходит ссылкой над списком. Поля у
            него нет, но отбор внутри него терять его не должен. */}
        {f.stale ? <input type="hidden" name="stale" value="1" /> : null}
        {f.house ? <input type="hidden" name="house" value="1" /> : null}
        {f.deal || f.state || f.zone || f.q || f.src || f.budgetFrom != null
          || f.budgetTo != null || f.areaFrom != null || f.areaTo != null
          || f.rooms != null || f.kind || f.stale || f.house ? (
          <Link href="/cabinet/objects" className="key reset">сбросить</Link>
        ) : null}
        {/* ОСТАЛЬНОЕ СВЁРНУТО. Раньше сворачивалось всё, вместе с поиском,
            а после отбора всё раскрывалось и сдвигало список вниз.
            Включённое названо на самой кнопке. */}
        <details className="filters-fold need-more">
          <summary>
            Ещё фильтры
            {hidden.length ? <span className="filters-on">{hidden.join(' · ')}</span> : null}
          </summary>
          <div className="need-grid">
            <label className="fld">
              <span>Цена от</span>
              <input name="bmin" type="number" min="0" step="any"
                defaultValue={f.budgetFrom ?? ''} />
            </label>
            <label className="fld">
              <span>Цена до</span>
              <input name="bmax" type="number" min="0" step="any"
                defaultValue={f.budgetTo ?? ''} />
            </label>
            <label className="fld">
              <span>Валюта цены</span>
              <select name="cur" defaultValue={f.cur}>
                <option value="KGS">сом</option>
                <option value="USD">$</option>
              </select>
            </label>
            <label className="fld">
              <span>Площадь от, м²</span>
              <input name="amin" type="number" min="0" step="any"
                defaultValue={f.areaFrom ?? ''} />
            </label>
            <label className="fld">
              <span>Площадь до, м²</span>
              <input name="amax" type="number" min="0" step="any"
                defaultValue={f.areaTo ?? ''} />
            </label>
            <label className="fld">
              <span>Комнат</span>
              <input name="rooms" type="number" min="0" step="1"
                defaultValue={f.rooms ?? ''} />
            </label>
            {/* Вид недвижимости. «Жилая» — группа из четырёх видов, а не
                значение в базе: спрашивают именно так. «Не указан» —
                отдельный пункт, потому что вида нет у многих записей, и
                без него любой выбранный вид молча прятал бы их. */}
            <label className="fld">
              <span>Тип</span>
              <select name="kind" defaultValue={f.kind ?? ''}>
                <option value="">любой</option>
                {KIND_FILTER.map((k) => (
                  <option key={k.key} value={k.key}>{k.label}</option>
                ))}
              </select>
            </label>
            <label className="fld">
              <span>Район</span>
              <ZoneFilter value={f.zone} />
            </label>
            {/* Сортировка переживает фильтрацию: форма отправляется методом
                get, и всё, чего в ней нет, из адреса пропадает. */}
            {/* ПОРЯДОК — видимым полем, как в потребностях. Щелчок по
                заголовку остался: оба способа пишут одни и те же два
                параметра в адрес. Скрытыми полями их держать уже нельзя —
                значение жило бы в двух местах сразу. */}
            <label className="fld">
              <span>Сортировать по</span>
              <select name="sort" defaultValue={f.sort ?? 'actual'}>
                {Object.entries(SORTS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </label>
            <label className="fld need-wide">
              <span>Порядок</span>
              <select name="dir" defaultValue={f.dir}>
                <option value="desc">по убыванию: сначала новые</option>
                <option value="asc">по возрастанию: сначала старые</option>
              </select>
            </label>
            <button type="submit" className="ghost">Показать</button>
          </div>
        </details>
      </form>

      {/* Сводка ПОД фильтром, а не в заголовке: она описывает то, что
          отобрано этой формой, и стоять должна там, где человек только
          что нажал «Показать». Аренда и продажа порознь — складывать
          месячную плату с ценой продажи нельзя. Пробелы рядом с суммой
          намеренно: сотня объектов без фотографий — это не сотня
          объектов. */}
      {tally && tally.total > 0 ? (
        <p className="tally">
          <b>Найдено: {tally.total}</b>
          {tally.rent.count > 0 ? (
            <span>
              аренда {tally.rent.count} · ≈{somShort(tally.rent.som)}/мес
            </span>
          ) : null}
          {tally.sale.count > 0 ? (
            <span>
              продажа {tally.sale.count} · ≈{somShort(tally.sale.som)}
            </span>
          ) : null}
          {/* «Из них моих» — только когда смотрят всё: под фильтром
              «мои объекты» эта строка повторяла бы предыдущую. */}
          {!f.src && tally.mine > 0 && tally.mine < tally.total ? (
            <span>моих: {tally.mine}</span>
          ) : null}
          {tally.noPhoto > 0 ? (
            <span className="gap">без фото: {tally.noPhoto}</span>
          ) : null}
          {tally.noContract > 0 ? (
            <span className="gap">без договора: {tally.noContract}</span>
          ) : null}
        </p>
      ) : null}

      {f.sort === 'price' ? (
        <p className="tbl-note">
          {rate
            ? `Цены сведены к сому по курсу Нацбанка: ${rate.som_per_unit} с за доллар на ${whenDate(rate.as_of)}.`
            : 'Курса Нацбанка в базе нет, поэтому порядок считается по самому числу и смешивает валюты.'}
        </p>
      ) : null}

      {rows.length === 0 ? (
        <p className="empty">
          {total === 0 && !f.deal && !f.state && !f.zone && !f.q
            && f.budgetFrom == null && f.budgetTo == null
            && f.areaFrom == null && f.areaTo == null && f.rooms == null
            && !f.kind
            ? <>Объектов пока нет. <Link href="/cabinet/objects/new">Завести первый</Link>.</>
            : 'Под эти условия ничего не подошло. Попробуйте ослабить фильтр.'}
        </p>
      ) : (
        <div className="tbl-wrap">
          <table className="tbl obj-table">
            <thead>
              <tr>
                {/* Снимок первым столбцом и без подписи: колонка узнаётся
                    по содержимому, а слово «Фото» над картинками — шум.
                    Агент опознаёт свой объект по кадру быстрее, чем по
                    адресу: адресов на экране десять, и все похожи. */}
                <th className="tbl-pic" />
                <SortTh base={BASE} f={f} col="address" label="Адрес" />
                <SortTh base={BASE} f={f} col="deal" label="Сделка" className="col-deal" />
                <SortTh base={BASE} f={f} col="state" label="Состояние" />
                <SortTh base={BASE} f={f} col="price" label="Цена" className="num" />
                <th className="num col-fee">Комиссия</th>
                <SortTh base={BASE} f={f} col="matches" label="Подборов" className="num col-match" />
                <th>Собственник</th>
                <SortTh base={BASE} f={f} col="agent" label="Ведёт" />
                <SortTh base={BASE} f={f} col="actual" label="Актуально" className="col-actual" />
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => {
                // Доля партнёра стоит под комиссией, а в узкой таблице,
                // где столбца комиссии нет, — под ценой.
                const share = (
                <span className="tbl-sub tbl-partner">
                  <span className="nowrap">
                    {partnerZero(o.partner_rate, o.partner_amount) ? NO_SHARE
                      : o.partner_rate !== null
                      ? `партнёру ${String(o.partner_rate).replace('.', ',')}%`
                      : o.partner_fee_minor !== null ? 'партнёру' : 'партнёру:'}
                  </span>
                  {' '}
                  {o.partner_rate === null && o.partner_fee_minor === null
                    && !partnerZero(o.partner_rate, o.partner_amount) ? (
                    <span className="nowrap">не указано</span>
                  ) : null}
                  {o.partner_amount !== null
                    && !partnerZero(o.partner_rate, o.partner_amount) ? (
                    <span className="nowrap">
                      {money(o.partner_amount, o.currency)}
                    </span>
                  ) : null}
                </span>
                );
                return (
                <RowLink key={o.id} href={`/cabinet/objects/${o.id}`}>
                  <td className="tbl-pic">
                    {/* Миниатюра, а не полный снимок: в списке из
                        двенадцати объектов полные кадры — это мегабайты
                        ради картинок размером с ноготь. */}
                    {/* Снимок — ссылка, пустая рамка — нет: подчёркнутое
                        «нет фото» читалось как кнопка, которой оно не
                        является. Не открывшийся снимок показывается так
                        же, как его отсутствие: часть объявлений пришла с
                        чужими ссылками, и чужой хостинг однажды
                        перестаёт их отдавать. */}
                    {firstPhoto(o.photos) ? (
                      <Link href={`/cabinet/objects/${o.id}`} className="tbl-thumb"
                            aria-hidden="true" tabIndex={-1}>
                        <Thumb src={firstPhoto(o.photos) as string} />
                      </Link>
                    ) : (
                      <span className="tbl-thumb"><Thumb src={null} /></span>
                    )}
                  </td>
                  <td>
                    <Link className="tbl-main" href={`/cabinet/objects/${o.id}`}>
                      {o.address}
                    </Link>
                    <span className="tbl-sub">
                      {[
                        o.zone,
                        o.rooms ? `${o.rooms} комн.` : null,
                        o.area ? `${o.area} м²` : null,
                        o.floor ? `этаж ${o.floor}` : null,
                      ].filter(Boolean).join(' · ') || 'без характеристик'}
                    </span>
                    <span className="tbl-sub fold fold-1">
                      {o.deal_type === 'sale' ? 'продажа' : 'аренда'}
                      {o.matches_count > 0 ? ` · подборов ${o.matches_count}` : ''}
                    </span>
                  </td>
                  <td className="col-deal" data-l="Сделка">{o.deal_type === 'sale' ? 'продажа' : 'аренда'}</td>
                  <td data-l="Состояние">
                    <span className="tag" data-tone={
                      // Черновик серый: это состояние, а не предупреждение.
                      o.publication_state === 'published' ? 'ok' : 'muted'
                    }>
                      {stateLabel(o.publication_state, o.withdrawn_reason, o.deal_type as 'rent' | 'sale')}
                    </span>
                    {/* Состояние мандата важнее остального: публиковать без
                        него теперь можно, но условия с собственником тогда
                        нигде не записаны — и это надо видеть в списке. */}
                    {!o.mandate_id ? (
                      <span className="tbl-note">
                        <span className="warn">без договора</span>
                      </span>
                    ) : o.contract_confirmed === false ? (
                      <span className="tbl-note">
                        <span className="warn">устно, без бумаги</span>
                      </span>
                    ) : null}
                    {/* Не уйдёт на house.kg. Только у опубликованного:
                        у черновика пробелы — это ещё не заполненная
                        карточка, и говорить о выгрузке рано. Чего именно
                        не хватает, видно в title и на карточке: в строку
                        списка перечень не влезает, а оборванный на
                        половине слова хуже отсутствующего. */}
                    {o.house_gap ? (
                      <span className="tbl-note">
                        <span className="warn">{HOUSE_GAP_SHORT[o.house_gap]}</span>
                      </span>
                    ) : o.publication_state === 'published' && o.on_house ? (
                      <span className="tbl-note" title="Объявление привезено с house.kg: там оно уже стоит, и назад в выгрузку не идёт">
                        уже на house.kg
                      </span>
                    ) : o.publication_state === 'published' && o.feed_gaps.length > 0 ? (
                      <span className="tbl-note">
                        <span className="warn" title={`Не хватает: ${o.feed_gaps.join(', ')}`}>
                          не уйдёт на house.kg
                        </span>
                      </span>
                    ) : null}
                    {o.actual_at ? (
                      <span className="tbl-note fold fold-2">
                        <span className={
                          o.publication_state === 'published' && staleAge(o.actual_at) ? 'warn' : 'nowrap'
                        }>
                          актуально {day(o.actual_at)}
                        </span>
                      </span>
                    ) : null}
                  </td>
                  <td className="num" data-l="Цена">
                    {money(o.price, o.currency)}
                    <span className="fold fold-3">
                      {o.commission_total !== null ? (
                        <span className="tbl-sub">
                          <span className="nowrap">комиссия</span>{' '}
                          <span className="nowrap">{money(o.commission_total, o.currency)}</span>
                        </span>
                      ) : null}
                      {share}
                    </span>
                  </td>
                  <td className="num col-fee" data-l="Комиссия">
                    {money(o.commission_total, o.currency)}
                    {/* Доля партнёра — то, ради чего в этот список
                        заглядывает агент из другого агентства: она
                        решает, звонить ему по объекту или нет. */}
                    {/* Доля партнёра — ДВЕ строки, и это задумано, а не
                        случайный перенос. Одной строкой «партнёру половина ·
                        282 510 сом» колонке не хватало ширины, и она рвалась
                        где попало: «половина ·» в одной строке, «282 510 сом»
                        в другой, а в худшем случае пополам рвалось само
                        число. Разорванное число читатель собирает вручную и
                        чаще собирает неверно.

                        Поэтому условие и сумма разведены нарочно, и каждое
                        не переносится. */}
                    {share}
                  </td>
                  <td className="num col-match" data-l="Подборов">{o.matches_count}</td>
                  <td data-l="Собственник">
                    {o.owner_name ?? <span className="hidden-contact">скрыт</span>}
                    {/* Телефон под именем, а не отдельным столбцом:
                        столбцов и так девять, а имя без номера всё равно
                        заставляет открывать карточку. Ссылкой — чтобы с
                        телефона звонок шёл нажатием. */}
                    {o.owner_phone ? (
                      <a className="tbl-sub mono" href={telHref(o.owner_phone)}>
                        {phoneText(o.owner_phone) ?? o.owner_phone}
                      </a>
                    ) : null}
                  </td>
                  {/* Фамилия и имя — по строке: одной строкой «Жумакадыров
                      Дастан» забирал ширину у адреса. По слогам не рвётся,
                      за это отвечает .obj-table в стилях. */}
                  {/* Имя БЕЗ отчества: колонка держала «Жумакадыров Дастан
                      Русланович» в одну строку и занимала 343 пикселя —
                      больше, чем адрес, — из-за чего таблица уезжала вбок
                      и собственника приходилось доставать прокруткой.
                      Отчество в списке не читают: нужно понять, кто ведёт. */}
                  <td data-l="Ведёт">
                    {o.responsible_name ? nameShort(o.responsible_name) : '—'}
                    <span className="tbl-sub">
                      {o.responsible_org_name ?? 'частный агент'}
                    </span>
                  </td>
                  {/* Срок с пометкой: дата сама по себе ничего не
                      говорит — «04.12» читается как «недавно», пока не
                      посчитаешь дни. */}
                  <td className="nowrap col-actual" data-l="Актуально">
                    {day(o.actual_at)}
                    {o.publication_state === 'published' && staleAge(o.actual_at) ? (
                      <span className="tbl-sub warn">{staleAge(o.actual_at)}</span>
                    ) : null}
                  </td>
                </RowLink>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Pager base={BASE} filters={f} total={total} />
    </>
  );
}
