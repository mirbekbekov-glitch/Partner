import { whenDate } from '@/lib/when';
import { isStubName } from '@/lib/call-name';
import Link from 'next/link';
import { usdRate } from '@/lib/db/fx';
import { RowLink } from '../RowLink';
import { requirementList, type RequirementListItem } from '@/lib/db/cabinet';
import {
  GAP_FILTER, PAGE_SIZE, parseFilters, exportHref, money, day, type Filters,
} from '@/lib/list-params';
import { Pager } from '../Pager';
import { SortTh } from '../SortTh';
import { ZoneFilter } from '../ZoneFilter';
import {
  KIND_LABEL, KIND_FILTER, REQ_STATUS_FILTER,
  demandStageTitle, demandStageTone, areaText, splitRequirementText,
} from '@/lib/request-labels';
import { requirementQuery } from '@/lib/requirement-query';
import { phoneText, telHref } from '@/lib/contact-links';
import { clientWish, missingLine, nameWithoutPhone } from '@/lib/requirement-title';

export const metadata = { title: 'Потребности' };

const BASE = '/cabinet/requirements';

/** Порядок списка: ключ в адресе и подпись в поле. */
const SORTS: Record<string, string> = {
  updated: 'по изменению',
  origin: 'дате заведения',
  deadline: 'сроку',
  budget: 'бюджету',
  matches: 'числу подборов',
};

/** Бюджет словами: «до 700 $» вместо «— – 700 $». */
function budgetOf(r: RequirementListItem): string {
  const { budget_min: lo, budget_max: hi, budget_currency: cur } = r;
  if (lo != null && hi != null) return `${money(lo, cur)} – ${money(hi, cur)}`;
  if (hi != null) return `до ${money(hi, cur)}`;
  return lo != null ? `от ${money(lo, cur)}` : '';
}

/**
 * Что ищет: слова клиента, а без них — условия.
 *
 * Первой и ссылкой стояла вилка бюджета, а он пуст почти у всех: список
 * читался «— – —» строка за строкой, а суть была шестым столбцом.
 */
function wantOf(r: RequirementListItem) {
  const facts = [
    r.kinds.map((k) => KIND_LABEL[k] ?? k).join(', '),
    r.zones.join(', '),
    r.rooms.length ? `${r.rooms.join(', ')} комн.` : '',
    areaText(r.area_min, r.area_max),
  ].filter(Boolean).join(' · ');
  const wish = clientWish(
    splitRequirementText(r.requirements_text).wish, r.client_name !== null);
  const live = r.status !== 'closed' && r.status !== 'lost';
  const gaps = live ? missingLine(r) : '';
  return {
    title: wish || facts || 'Условия не записаны',
    facts: wish ? facts : '',
    // Когда неизвестно ничего, об этом уже сказал заголовок.
    gaps: !wish && !facts && gaps === 'условия не записаны' ? '' : gaps,
  };
}

/** Что включено в свёрнутой части фильтров — словами, для её кнопки. */
function hiddenPicks(f: Filters): string[] {
  const span = (lo: number | null, hi: number | null, unit: string) => [
    lo != null ? `от ${lo.toLocaleString('ru-RU')}` : '',
    hi != null ? `до ${hi.toLocaleString('ru-RU')}` : '',
    unit,
  ].filter(Boolean).join(' ');
  const kind = KIND_FILTER.find((k) => k.key === f.kind);
  const sort = f.sort ?? 'updated';
  return [
    f.budgetFrom != null || f.budgetTo != null
      ? `бюджет ${span(f.budgetFrom, f.budgetTo, f.cur === 'USD' ? '$' : 'сом')}` : '',
    f.areaFrom != null || f.areaTo != null
      ? `площадь ${span(f.areaFrom, f.areaTo, 'м²')}` : '',
    f.rooms != null ? `комнат: ${f.rooms}` : '',
    kind ? `тип: ${kind.label}` : '',
    f.zone ?? '',
    // Порядок «как всегда» не называем: он ничего не меняет.
    SORTS[sort] && (sort !== 'updated' || f.dir === 'asc')
      ? `по ${SORTS[sort].replace(/^по /, '')} ${f.dir === 'asc' ? '↑' : '↓'}` : '',
  ].filter(Boolean);
}

export default async function RequirementsList({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const f = parseFilters(await searchParams);
  // Чужие потребности видны — это нормально, подбор объекта чужому клиенту
  // полезен. Закрыто имя клиента: его открывает инвариант 4, и решает это
  // запрос, а не страница.
  let rows: RequirementListItem[] = [];
  let total = 0;
  let error: string | null = null;
  // Пересчёт должен быть виден: человек вправе знать, по какому курсу
  // и на какое число сведён порядок.
  const rate = await usdRate().catch(() => null);

  try {
    ({ rows, total } = await requirementList({ ...requirementQuery(f), page: f.page }));
  } catch (e) {
    error = e instanceof Error ? e.message : 'Не удалось загрузить потребности.';
  }

  const count = total;
  const hidden = hiddenPicks(f);

  // Срок не назван ни у одной строки — столбец прочерков не нужен. Когда по
  // нему сортируют, он остаётся: иначе пропал бы и сам порядок.
  const withDeadline = f.sort === 'deadline' || rows.some((r) => r.deadline);

  return (
    <>
      <div className="head">
        <h1>Потребности</h1>
        <span className="actions">
          {/* «Новая потребность» убрана: то же самое делает «Создать» в
              шапке, одинаково на каждой странице и с горячей клавишей.
              Две красные кнопки в одном углу спорили, какая главная, а
              правило 1 макета разрешает одну. Ссылка осталась там, где
              она единственный разумный шаг, — в пустом списке. */}
          <a className="btn ghostlink" href={exportHref(BASE, f)}>CSV</a>
        </span>
      </div>
      <p className="sub">Всего {count ?? 0}. Клиент виден тем, кому он положен.</p>

      {/* noValidate: браузер не отправит форму с негодным числом в свёрнутой
          части и не скажет почему. Негодное число отбросит parseFilters. */}
      <form className="filters need-filters" method="get" noValidate>
        {/* Одно поле на всё, что словами: имя клиента, номер телефона,
            текст заявки. Раньше оно звалось «текст требований» и искало
            только в нём — по имени клиента не находило ничего, и
            название честно об этом предупреждало. */}
        <label className="fld">
          <span>Имя, телефон, текст</span>
          <input
            name="q"
            type="search"
            placeholder="Айгуль, 0555…, «срочно»"
            defaultValue={f.q ?? ''}
          />
        </label>
        <label className="fld">
          <span>Сделка</span>
          <select name="deal" defaultValue={f.deal ?? ''}>
            <option value="">любая</option>
            <option value="sale">покупка</option>
            <option value="rent">аренда</option>
          </select>
        </label>
        <label className="fld">
          <span>Статус</span>
          <select name="status" defaultValue={f.status ?? ''}>
            <option value="">любой</option>
            {Object.entries(REQ_STATUS_FILTER).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        {/* По этим агент и садится за телефон: открыл свои без бюджета —
            обзвонил подряд. */}
        <label className="fld">
          <span>Не заполнено</span>
          <select name="gap" defaultValue={f.gap ?? ''}>
            <option value="">неважно</option>
            {Object.entries(GAP_FILTER).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <label className="fld">
          <span>Чьи</span>
          <select name="src" defaultValue={f.src === 'me' ? 'me' : ''}>
            <option value="">все</option>
            <option value="me">только мои</option>
          </select>
        </label>
        <button type="submit" className="ghost">Фильтр</button>
        {/* ЭТАП ПРИШЁЛ ССЫЛКОЙ С ДОСКИ. Поля для него в форме нет: на
            доске этап выбирают колонкой, и дублировать её выпадающим
            списком незачем. Но молчать об отборе нельзя — список
            укоротился бы без видимой причины, поэтому этап назван
            рядом, а сбросить его можно ссылкой справа. */}
        {f.stage ? <input type="hidden" name="stage" value={f.stage} /> : null}
        {f.stage ? (
          <span className="tag" data-tone={demandStageTone(f.stage)}>
            этап: {demandStageTitle(f.deal ?? 'rent', f.stage)}
          </span>
        ) : null}
        {f.deal || f.status || f.stage || f.zone || f.q || f.budgetFrom != null
          || f.budgetTo != null || f.areaFrom != null || f.areaTo != null
          || f.rooms != null || f.kind || f.gap || f.src === 'me' ? (
          <Link href="/cabinet/requirements" className="key reset">сбросить</Link>
        ) : null}
        {/* ОСТАЛЬНОЕ СВЁРНУТО: пятнадцать полей занимали пол-экрана, и
            список начинался под ними. Включённое названо на самой кнопке —
            иначе список укорачивался бы без видимой причины. */}
        <details className="filters-fold need-more">
          <summary>
            Ещё фильтры
            {hidden.length ? <span className="filters-on">{hidden.join(' · ')}</span> : null}
          </summary>
          <div className="need-grid">
            {/* Числа — своими полями. «600» в строке поиска не отличить от
                площади, этажа и дома номер 600; валюта тоже своя, потому
                что в работе и сомы и доллары. */}
            <label className="fld">
              <span>Бюджет от</span>
              <input name="bmin" type="number" min="0" step="any"
                defaultValue={f.budgetFrom ?? ''} />
            </label>
            <label className="fld">
              <span>Бюджет до</span>
              <input name="bmax" type="number" min="0" step="any"
                defaultValue={f.budgetTo ?? ''} />
            </label>
            <label className="fld">
              <span>Валюта бюджета</span>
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
            {/* ПОРЯДОК — видимым полем, а не только щелчком по заголовку.
                Щелчок по заголовку остался и работает как раньше: это те же
                два параметра в адресе, и оба способа показывают одно и то
                же состояние. Но догадаться о щелчке можно, только если
                знаешь, что он есть, — а «сначала новые» спрашивают вслух.

                Прятать их в скрытые поля, как было, уже нельзя: тогда
                значение жило бы в двух местах сразу. */}
            <label className="fld">
              <span>Сортировать по</span>
              <select name="sort" defaultValue={f.sort ?? 'updated'}>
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

      {f.gap && !f.status && !f.stage ? (
        <p className="tbl-note">
          Без закрытых и проигранных. Нужны они — выберите статус.
        </p>
      ) : null}

      {f.sort === 'budget' ? (
        <p className="tbl-note">
          {rate
            ? `Бюджеты сведены к сому по курсу Нацбанка: ${rate.som_per_unit} с за доллар на ${whenDate(rate.as_of)}.`
            : 'Курса Нацбанка в базе нет, поэтому порядок считается по самому числу и смешивает валюты.'}
        </p>
      ) : null}

      {rows.length === 0 ? (
        <p className="empty">
          {total === 0 && !f.deal && !f.status && !f.stage && !f.zone && !f.q
            && f.budgetFrom == null && f.budgetTo == null
            && f.areaFrom == null && f.areaTo == null && f.rooms == null
            && !f.kind && !f.gap && f.src !== 'me'
            ? <>Потребностей пока нет. <Link href="/cabinet/requirements/new">Завести первую</Link>.</>
            : 'Под эти условия ничего не подошло. Попробуйте ослабить фильтр.'}
        </p>
      ) : (
        <div className="tbl-wrap">
          <table className="tbl need-table">
            <thead>
              <tr>
                <th>Что ищет</th>
                <SortTh base={BASE} f={f} col="budget" label="Бюджет" className="num" />
                <SortTh base={BASE} f={f} col="deal" label="Сделка" />
                <SortTh base={BASE} f={f} col="status" label="Статус" />
                <th>Клиент</th>
                <SortTh base={BASE} f={f} col="agent" label="Ведёт" />
                <SortTh base={BASE} f={f} col="matches" label="Подборов" className="num" />
                <SortTh base={BASE} f={f} col="showings" label="Показов" className="num" />
                <SortTh base={BASE} f={f} col="origin" label="Заведена" />
                {withDeadline ? <SortTh base={BASE} f={f} col="deadline" label="Срок" /> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const want = wantOf(r);
                return (
                <RowLink key={r.id} href={`/cabinet/requirements/${r.id}`}>
                  {/* Пожелание бывает в абзац: три строки на экране,
                      остальное — по наведению и на карточке. */}
                  <td className="need-want">
                    <Link className="tbl-main clamp3" title={want.title}
                          href={`/cabinet/requirements/${r.id}`}>
                      {want.title}
                    </Link>
                    {want.facts ? <span className="tbl-sub">{want.facts}</span> : null}
                    {want.gaps ? <span className="tbl-sub">{want.gaps}</span> : null}
                  </td>
                  <td className="num" data-l="Бюджет">{budgetOf(r)}</td>
                  <td data-l="Сделка">{r.deal_type === 'sale' ? 'покупка' : 'аренда'}</td>
                  <td data-l="Статус">
                    <span className="tag" data-tone={r.stage === 'new' ? 'info' : demandStageTone(r.stage)}>{demandStageTitle(r.deal_type, r.stage)}</span>
                    {r.deals_count > 0 ? (
                      <span className="tbl-note"><span className="tag">в сделке</span></span>
                    ) : null}
                  </td>
                  {/* Имя и номер рядом: по лиду звонят из списка, а не
                      открывают карточку ради телефона. Номер — ссылкой
                      tel:, чтобы с телефона звонок шёл в одно касание. */}
                  <td data-l="Клиент">
                    {r.client_name === null
                      ? <span className="hidden-contact">скрыт</span>
                      : isStubName(r.client_name)
                        ? <span className="stub-name">без имени</span>
                        : nameWithoutPhone(r.client_name)}
                    {r.client_phone ? (
                      <>
                        <br />
                        <a className="tbl-note" href={telHref(r.client_phone)}>
                          {phoneText(r.client_phone) ?? r.client_phone}
                        </a>
                      </>
                    ) : null}
                  </td>
                  <td data-l="Ведёт">{r.agent_name ?? '—'}</td>
                  <td className="num" data-l="Подборов" data-zero={r.matches_count === 0 || undefined}>{r.matches_count}</td>
                  <td className="num" data-l="Показов" data-zero={r.showings_count === 0 || undefined}>{r.showings_count}</td>
                  {/* КОГДА ЗАВЕДЕНА. У перенесённых заявок дата создания в
                      нашей базе — день импорта, один и тот же у всех 1343:
                      такая колонка не отличала бы позавчерашнюю заявку от
                      позапрошлогодней. Поэтому показываем дату из Битрикса,
                      а свою — только у тех, кто заведён здесь. */}
                  <td className="nowrap" data-l="Заведена">
                    {day(r.origin_at ?? r.created_at)}
                  </td>
                  {withDeadline ? (
                    <td className="nowrap" data-l="Срок">{r.deadline ? day(r.deadline) : ''}</td>
                  ) : null}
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
