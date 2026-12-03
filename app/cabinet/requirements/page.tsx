import Link from 'next/link';
import { requirementList, type RequirementListItem } from '@/lib/db/cabinet';
import { PAGE_SIZE, parseFilters, exportHref, money, day } from '@/lib/list-params';
import { Pager } from '../Pager';
import { SortTh } from '../SortTh';
import { ZoneFilter } from '../ZoneFilter';
import { KIND_LABEL, areaText } from '@/lib/request-labels';
import { RequirementBoard } from './Board';

export const metadata = { title: 'Потребности' };

const BASE = '/cabinet/requirements';

/** Доска показывает состояния целиком, поэтому берёт больше страницы. */
const BOARD_SIZE = 200;


const STATUS_RU: Record<string, string> = {
  new: 'новая',
  qualified: 'квалифицирована',
  in_showings: 'в показах',
  in_deal: 'в сделке',
  closed: 'закрыта',
  lost: 'отвал',
};

export default async function RequirementsList({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const f = parseFilters(sp);
  const board = (Array.isArray(sp.view) ? sp.view[0] : sp.view) === 'board';
  // Чужие потребности видны — это нормально, подбор объекта чужому клиенту
  // полезен. Закрыто имя клиента: его открывает инвариант 4, и решает это
  // запрос, а не страница.
  let rows: RequirementListItem[] = [];
  let total = 0;
  let error: string | null = null;

  try {
    // Доска показывает состояния целиком: страница с половиной
    // потребностей вводила бы в заблуждение — колонка выглядела бы
    // короче, чем она есть. Фильтры при этом работают и на ней: доска
    // по району — обычное дело.
    ({ rows, total } = await requirementList({
      status: board ? null : f.status, deal: f.deal, zone: f.zone, q: f.q,
      open: board,
      sort: f.sort, dir: f.dir,
      page: board ? 1 : f.page, perPage: board ? BOARD_SIZE : null,
    }));
  } catch (e) {
    error = e instanceof Error ? e.message : 'Не удалось загрузить потребности.';
  }

  const count = total;

  return (
    <>
      <div className="head">
        <h1>Потребности</h1>
        <span className="actions">
          <a className="btn ghostlink" href={exportHref(BASE, f)}>CSV</a>
          <Link className="btn" href="/cabinet/requirements/new">Новая потребность</Link>
        </span>
      </div>
      <p className="sub">Всего {count ?? 0}. Клиент виден тем, кому он положен.</p>

      <form className="filters" method="get">
        <label className="fld">
          <span>Текст требований</span>
          <input name="q" type="search" defaultValue={f.q ?? ''} />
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
            {Object.entries(STATUS_RU).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <label className="fld">
          <span>Район</span>
          <ZoneFilter value={f.zone} />
        </label>
        {/* Сортировка переживает фильтрацию: форма отправляется методом
            get, и всё, чего в ней нет, из адреса пропадает. */}
        {f.sort ? (
          <>
            <input type="hidden" name="sort" value={f.sort} />
            <input type="hidden" name="dir" value={f.dir} />
          </>
        ) : null}
        <button type="submit">Фильтр</button>
        {f.deal || f.status || f.zone || f.q ? (
          <Link href="/cabinet/requirements" className="key reset">сбросить</Link>
        ) : null}
      </form>

      {/* Переключатель вида. Доска и таблица отвечают на разные
          вопросы: «где кто застрял» и «сравнить построчно», — и разводить
          их по двум пунктам меню незачем. */}
      <div className="tabs-row">
        <Link href={BASE} className="chip" aria-current={!board ? 'true' : undefined}>
          Таблицей
        </Link>
        <Link href={`${BASE}?view=board`} className="chip"
              aria-current={board ? 'true' : undefined}>
          Доской
        </Link>
      </div>

      {rows.length === 0 ? (
        <p className="empty">
          {total > 0 || f.deal || f.status || f.zone || f.q
            ? 'Под эти условия ничего не подошло. Попробуйте ослабить фильтр.'
            : board
              // Доска не врёт про пустоту: закрытых и отвалившихся на ней
              // нет, и «потребностей нет» было бы неправдой, пока они
              // лежат в таблице.
              ? 'В работе ничего нет. Закрытые и отвалившиеся видны таблицей.'
              : 'Потребностей пока нет.'}
        </p>
      ) : board ? (
        <RequirementBoard rows={rows} />
      ) : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <SortTh base={BASE} f={f} col="budget" label="Бюджет" className="num" />
                <SortTh base={BASE} f={f} col="deal" label="Сделка" />
                <SortTh base={BASE} f={f} col="status" label="Статус" />
                <th>Клиент</th>
                <SortTh base={BASE} f={f} col="agent" label="Ведёт" />
                <th>Что ищет</th>
                <SortTh base={BASE} f={f} col="matches" label="Подборов" className="num" />
                <SortTh base={BASE} f={f} col="showings" label="Показов" className="num" />
                <SortTh base={BASE} f={f} col="deadline" label="Срок" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="num" data-l="Бюджет">
                    <Link className="tbl-main" href={`/cabinet/requirements/${r.id}`}>
                      {money(r.budget_min, r.budget_currency)}
                      {' – '}
                      {money(r.budget_max, r.budget_currency)}
                    </Link>
                  </td>
                  <td data-l="Сделка">{r.deal_type === 'sale' ? 'покупка' : 'аренда'}</td>
                  <td data-l="Статус">
                    <span className="tag">{STATUS_RU[r.status] ?? r.status}</span>
                    {r.deals_count > 0 ? (
                      <span className="tbl-note"><span className="tag">в сделке</span></span>
                    ) : null}
                  </td>
                  <td data-l="Клиент">
                    {r.client_name ?? <span className="hidden-contact">скрыт</span>}
                  </td>
                  <td data-l="Ведёт">{r.agent_name ?? '—'}</td>
                  <td data-l="Что ищет">
                    {[
                      r.zones?.length ? r.zones.join(', ') : null,
                      r.kinds?.length
                        ? r.kinds.map((k) => KIND_LABEL[k] ?? k).join(', ')
                        : null,
                      r.rooms?.length ? `${r.rooms.join(', ')} комн.` : null,
                      areaText(r.area_min, r.area_max) || null,
                    ].filter(Boolean).join(' · ') || '—'}
                    {r.requirements_text ? (
                      <span className="tbl-sub">{r.requirements_text}</span>
                    ) : null}
                  </td>
                  <td className="num" data-l="Подборов">{r.matches_count}</td>
                  <td className="num" data-l="Показов">{r.showings_count}</td>
                  <td className="nowrap" data-l="Срок">
                    {r.deadline ? day(r.deadline) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* На доске страниц нет: она показывает состояния целиком. */}
      {board ? null : <Pager base={BASE} filters={f} total={total} />}
    </>
  );
}
