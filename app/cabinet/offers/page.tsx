import Link from 'next/link';
import { RowLink } from '../RowLink';
import { Pager } from '../Pager';
import { offerList, offerTally, type OfferListItem } from '@/lib/db/owner-offers';
import {
  offerOutcomeTitle, offerOutcomeTone, offerReason, OFFER_OUTCOME_RU,
} from '@/lib/offer-labels';
import { day, parseFilters, PAGE_SIZE } from '@/lib/list-params';

export const metadata = { title: 'Предложения собственников' };

const BASE = '/cabinet/offers';

/**
 * Предложения собственников: что нам предлагали и чем это кончилось.
 *
 * Обратная сторона потребностей. Там клиент ищет, здесь собственник
 * предлагает, и объекта у такой записи может не быть вовсе: в Битриксе
 * от неё остался только заголовок, написанный агентом от руки.
 *
 * ГЛАВНЫЙ ВОПРОС ЭТОГО ЭКРАНА — «кому перезвонить». Отбор по отказу от
 * сотрудничества даёт собственников, которые не захотели с нами
 * работать и которых ещё будут уговаривать. Такого списка не
 * существовало нигде: в Битриксе они разбросаны по двум одинаково
 * названным стадиям, на одной открытые, на другой провальные.
 *
 * Второй вопрос — «не работали ли по этому адресу раньше». Поэтому
 * поиск идёт по заголовку, а не по имени собственника: агент берётся за
 * объект, а не за человека.
 */
export default async function OffersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  // Общий разбор ссылки: он же проверяет вид сделки, страницу и поиск, и
  // он же нужен постраничнику — свой разбор рядом с ним разъехался бы.
  const f = parseFilters(sp);
  // Исход — поле общего разбора: постраничник строит ссылку сам, из
  // полей, которые знает, и своё поле страницы он потерял бы на второй
  // странице.
  const { deal, q, outcome } = f;

  let rows: OfferListItem[] = [];
  let total = 0;
  let tally = { total: 0, won: 0, lost: 0, self_found: 0, refused: 0, open: 0 };
  let error: string | null = null;

  try {
    [{ rows, total }, tally] = await Promise.all([
      offerList({ outcome, deal, q, page: f.page, perPage: PAGE_SIZE }),
      offerTally(),
    ]);
  } catch (e) {
    error = e instanceof Error ? e.message : 'Не удалось загрузить список.';
  }

  return (
    <>
      <div className="head">
        <h1>Предложения собственников</h1>
      </div>
      <p className="sub">
        Что нам предлагали сдать или продать и чем это кончилось. Всего{' '}
        {tally.total}: через нас {tally.won}, не вышло {tally.lost}, собственник
        справился сам {tally.self_found}, в работе {tally.open}.
      </p>

      {/* ОТКАЗ ВЫНЕСЕН ОТДЕЛЬНОЙ КНОПКОЙ, а не спрятан в список исходов.
          Это не ещё один фильтр, а работа: собственники, которые не
          захотели с нами работать, но которых ещё можно переубедить.
          Спрятанный в выпадающем списке, такой перечень не существует. */}
      {tally.refused > 0 ? (
        <p>
          <Link className="btn" href={`${BASE}?outcome=refused`}>
            Отказались работать с нами: {tally.refused} — позвонить ещё раз
          </Link>
        </p>
      ) : null}

      <form className="filters" method="get">
        <label className="fld">
          <span>Объект</span>
          <input name="q" type="search" defaultValue={q ?? ''} placeholder="адрес или название" />
        </label>
        <label className="fld">
          <span>Исход</span>
          <select name="outcome" defaultValue={outcome ?? ''}>
            <option value="">любой</option>
            {Object.entries(OFFER_OUTCOME_RU).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <label className="fld">
          <span>Сделка</span>
          <select name="deal" defaultValue={deal ?? ''}>
            <option value="">любая</option>
            <option value="rent">аренда</option>
            <option value="sale">продажа</option>
          </select>
        </label>
        <button type="submit" className="ghost">Фильтр</button>
        {outcome || deal || q ? (
          <Link href={BASE} className="key reset">сбросить</Link>
        ) : null}
      </form>

      {error ? <p className="error">{error}</p> : null}

      {rows.length === 0 ? (
        <p className="empty">
          {tally.total === 0
            ? 'Предложений пока нет. Они приезжают переносом из Битрикса.'
            : 'Под эти условия ничего не подошло.'}
        </p>
      ) : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Объект</th>
                <th>Собственник</th>
                <th>Сделка</th>
                <th>Исход</th>
                <th>Ведёт</th>
                <th>Заведено</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <RowLink key={o.id} href={`/cabinet/contacts/${o.contact_id}`}>
                  <td>
                    <span className="tbl-main">{o.title}</span>
                    {/* Причина под названием, а не в столбце исхода:
                        «СЛИШКОМ ДОРОГО» и «ВЫБРАЛИ ДРУГИХ» — это разные
                        истории, и агенту важнее они, чем слово «провал».
                        У прочих исходов причина лишь пересказывает метку
                        рядом, и её здесь нет. */}
                    {offerReason(o.outcome, o.closed_reason) ? (
                      <span className="tbl-sub">{o.closed_reason}</span>
                    ) : null}
                  </td>
                  <td data-l="Собственник">
                    <Link href={`/cabinet/contacts/${o.contact_id}`}>{o.contact_name}</Link>
                  </td>
                  <td data-l="Сделка">{o.deal_type === 'sale' ? 'продажа' : 'аренда'}</td>
                  <td data-l="Исход">
                    <span className="tag" data-tone={offerOutcomeTone(o.outcome)}>
                      {offerOutcomeTitle(o.outcome, o.deal_type)}
                    </span>
                  </td>
                  <td data-l="Ведёт">{o.agent_name ?? '—'}</td>
                  <td data-l="Заведено">{day(o.origin_at)}</td>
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
