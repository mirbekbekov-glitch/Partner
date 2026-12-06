import Link from 'next/link';
import { RowLink } from '../RowLink';
import { objectList, type ObjectListItem } from '@/lib/db/cabinet';
import { parseFilters, money, day } from '@/lib/list-params';
import { reasonLabel } from '@/lib/object-state';
import { Pager } from '../Pager';
import { Thumb } from '../Thumb';
import { firstPhoto } from '@/lib/catalog-params';
import { thumbOf } from '@/lib/photo-url';

export const metadata = { title: 'Завершённые' };

const BASE = '/cabinet/closed';

/**
 * Завершённые сделки.
 *
 * Отдельно от рабочего списка, потому что это разные вопросы. Рабочий
 * список отвечает «чем заниматься»; здесь — «что уже сделано»: чем
 * кончилось, когда и на какую комиссию.
 *
 * Сюда попадают только три исхода (продано/сдано нами, собственником,
 * партнёром). Пауза и расторгнутый мандат тоже лежат в архиве, но
 * завершением не являются: по паузе работа продолжится, мандат можно
 * перезаключить. Они достаются фильтром «в архиве» в рабочем списке.
 *
 * Столбцы не те же, что в рабочем списке, и это намеренно: предупреждения
 * про мандат и число подборов у законченной сделки ничего не значат, а
 * исход и дата — значат.
 */
export default async function ClosedObjects({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const f = parseFilters(await searchParams);

  let rows: ObjectListItem[] = [];
  let total = 0;
  let error: string | null = null;

  try {
    ({ rows, total } = await objectList({
      view: 'closed',
      deal: f.deal, zone: f.zone, q: f.q,
      sort: f.sort, dir: f.dir, page: f.page,
    }));
  } catch (e) {
    error = e instanceof Error ? e.message : 'Не удалось загрузить список.';
  }

  return (
    <>
      <div className="head">
        <h1>Завершённые</h1>
        <span className="actions">
          <Link className="btn ghostlink" href="/cabinet/objects">К объектам в работе</Link>
        </span>
      </div>
      <p className="sub">
        Сделок {total}. Пауза и расторгнутый договор сюда не попадают — они
        в архиве рабочего списка.
      </p>

      <form className="filters" method="get">
        <label className="fld">
          <span>Адрес</span>
          <input name="q" type="search" defaultValue={f.q ?? ''} />
        </label>
        <label className="fld">
          <span>Сделка</span>
          <select name="deal" defaultValue={f.deal ?? ''}>
            <option value="">любая</option>
            <option value="sale">продажа</option>
            <option value="rent">аренда</option>
          </select>
        </label>
        <button type="submit">Фильтр</button>
        {f.deal || f.q ? (
          <Link href={BASE} className="key reset">сбросить</Link>
        ) : null}
      </form>

      {error ? <p className="error">{error}</p> : null}

      {rows.length === 0 ? (
        <p className="empty">
          {total === 0 && !f.deal && !f.q
            ? 'Завершённых сделок пока нет.'
            : 'Под эти условия ничего не подошло.'}
        </p>
      ) : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th className="tbl-pic" />
                <th>Адрес</th>
                <th>Сделка</th>
                <th>Исход</th>
                <th className="num">Цена</th>
                <th className="num">Комиссия</th>
                <th>Ведёт</th>
                <th>Завершено</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <RowLink key={o.id} href={`/cabinet/objects/${o.id}`}>
                  <td className="tbl-pic">
                    {firstPhoto(o.photos) ? (
                      <Link href={`/cabinet/objects/${o.id}`} className="tbl-thumb"
                            aria-hidden="true" tabIndex={-1}>
                        <Thumb src={thumbOf(firstPhoto(o.photos) as string)} />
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
                      ].filter(Boolean).join(' · ') || 'без характеристик'}
                    </span>
                  </td>
                  <td data-l="Сделка">{o.deal_type === 'sale' ? 'продажа' : 'аренда'}</td>
                  <td data-l="Исход">
                    <span className="tag">
                      {reasonLabel(
                        o.withdrawn_reason ?? '',
                        o.deal_type as 'rent' | 'sale',
                      ) ?? 'завершено'}
                    </span>
                  </td>
                  <td className="num" data-l="Цена">{money(o.price, o.currency)}</td>
                  <td className="num" data-l="Комиссия">
                    {money(o.commission_total, o.currency)}
                  </td>
                  <td data-l="Ведёт">{o.responsible_name ?? '—'}</td>
                  <td data-l="Завершено">{day(o.actual_at)}</td>
                </RowLink>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pager base={BASE} filters={f} total={total} />
    </>
  );
}
