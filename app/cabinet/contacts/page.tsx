import Link from 'next/link';
import { isStubName } from '@/lib/call-name';
import { RowLink } from '../RowLink';
import { contactDuplicates, contactList, type ContactListItem } from '@/lib/db/cabinet';
import { ROLE_RU } from '@/lib/contact-roles';
import { isLeadCode, LEAD_SOURCES, leadSourceTitle } from '@/lib/lead-source';
import { exportHref, pageHref, parseFilters } from '@/lib/list-params';
import { phoneText, telHref, waHref } from '@/lib/contact-links';
import { Pager } from '../Pager';
import { SortTh } from '../SortTh';

export const metadata = { title: 'Контакты' };

const BASE = '/cabinet/contacts';

/** Номера контакта: запрос отдаёт их одной строкой через запятую. */
const phonesOf = (c: ContactListItem) => (c.phones ? c.phones.split(', ') : []);


export default async function ContactsList({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() || null;
  };
  const q = one('q');
  const role = one('role');
  // Разбор фильтров — общий: порядок колонок и постраничные ссылки живут
  // там же, где у остальных списков.
  const f = parseFilters(sp);
  const lead = f.lead === 'none' || isLeadCode(f.lead) ? f.lead : null;
  const only = { mine: f.src === 'me', open: f.open, lead };
  const picked = Boolean(q || role || only.mine || only.open || lead);

  // Видимость стоит в самом запросе: чужие контакты закрыты инвариантом 4.
  // Раньше их отсекала политика базы, и условия здесь не было.
  let rows: ContactListItem[] = [];
  let total = 0;
  let dupes: Array<{ a_id: string; b_id: string }> = [];
  let error: string | null = null;

  try {
    // Пары дубликатов — рядом со списком: пометить их полезнее, чем ждать,
    // пока кто-то зайдёт на карточку и заметит сам.
    const [listed, pairs] = await Promise.all([
      contactList(q, f.sort, f.dir, f.page, role && role in ROLE_RU ? role : null, null, only),
      contactDuplicates(),
    ]);
    rows = listed.rows;
    total = listed.total;
    dupes = pairs;
  } catch (e) {
    error = e instanceof Error ? e.message : 'Не удалось загрузить контакты.';
  }

  const count = total;

  // Запись участвует в паре с любой стороны.
  const dupeIds = new Set<string>();
  for (const d of dupes) {
    dupeIds.add(d.a_id);
    dupeIds.add(d.b_id);
  }

  return (
    <>
      <div className="head">
        <h1>Контакты</h1>
        <span className="actions">
          <a className="btn ghostlink" href={exportHref(BASE, { ...f, role })}>CSV</a>
          <Link className="btn" href="/cabinet/contacts/new">Новый контакт</Link>
        </span>
      </div>
      <p className="sub">
        Всего {count ?? 0}. Видны те, кого привели вы, и те, по объектам которых у вас
        идёт сделка.
      </p>

      {/* key: «сбросить» меняет адрес без перезагрузки, а выбранное в списках
          браузер держит сам. Без новой формы следующий «Фильтр» молча
          применял старые условия. */}
      <form key={pageHref('', f, 1)} className="filters need-filters" method="get">
        <label className="fld">
          <span>Поиск</span>
          <input name="q" type="search" placeholder="Имя, компания, 0555…" defaultValue={q ?? ''} />
        </label>
        <label className="fld">
          <span>Чьи</span>
          <select name="src" defaultValue={only.mine ? 'me' : ''}>
            <option value="">все</option>
            <option value="me">только мои</option>
          </select>
        </label>
        {/* Кому звонить: у контакта есть потребность, которую ведут. */}
        <label className="fld">
          <span>Потребность</span>
          <select name="open" defaultValue={only.open ? '1' : ''}>
            <option value="">неважно</option>
            <option value="1">есть в работе</option>
          </select>
        </label>
        <label className="fld">
          <span>Роль</span>
          <select name="role" defaultValue={role ?? ''}>
            <option value="">любая</option>
            {Object.entries(ROLE_RU).map(([v, t]) => (
              <option key={v} value={v}>{t}</option>
            ))}
          </select>
        </label>
        <label className="fld">
          <span>Откуда пришёл</span>
          <select name="lead" defaultValue={lead ?? ''}>
            <option value="">неважно</option>
            {LEAD_SOURCES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            <option value="none">не указано</option>
          </select>
        </label>
        {/* Сортировка переживает фильтрацию: форма отправляется методом
            get, и всё, чего в ней нет, из адреса пропадает. */}
        {f.sort ? (
          <>
            <input type="hidden" name="sort" value={f.sort} />
            <input type="hidden" name="dir" value={f.dir} />
          </>
        ) : null}
        <button type="submit" className="ghost">Фильтр</button>
        {picked ? (
          <Link href="/cabinet/contacts" className="key reset">сбросить</Link>
        ) : null}
      </form>

      {rows.length === 0 ? (
        <p className="empty">
          {total === 0 && !picked
            ? 'Контактов пока нет. Собственник или клиент заводится вместе с объектом или потребностью — либо здесь.'
            : 'Под эти условия ничего не подошло.'}
        </p>
      ) : (
        <div className="tbl-wrap">
          <table className="tbl people-table">
            <thead>
              <tr>
                <SortTh base={BASE} f={f} col="name" label="Имя" />
                <th>Роли</th>
                <th>Телефон</th>
                <SortTh base={BASE} f={f} col="objects" label="Объектов" className="num" />
                <SortTh base={BASE} f={f} col="requirements" label="Потребностей"
                        className="num" />
                <SortTh base={BASE} f={f} col="source" label="Источник" />
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <RowLink key={c.id} href={`/cabinet/contacts/${c.id}`}>
                  <td>
                    {/* Та же заглушка, что на доске: «Без имени» стоит у
                        3816 записей из 6995, и в книге они шли сплошной
                        страницей одинаковых имён. Телефон — в своей
                        колонке, по нему запись и узнают. */}
                    <Link className="tbl-main" href={`/cabinet/contacts/${c.id}`}>
                      {isStubName(c.name)
                        ? c.company ?? <span className="stub-name">без имени</span>
                        : c.name}
                    </Link>
                    {c.company && !isStubName(c.name) ? (
                      <span className="tbl-sub">{c.company}</span>
                    ) : null}
                    {c.kind === 'company' ? (
                      <span className="tbl-sub">компания</span>
                    ) : null}
                    {!c.mine ? (
                      <span className="tbl-sub">привёл {c.owner_name}</span>
                    ) : null}
                    {dupeIds.has(c.id) ? (
                      <span className="tbl-note">
                        <span
                          className="warn"
                          title="Есть запись с таким же именем — возможно, это один человек"
                        >
                          похоже на дубликат
                        </span>
                      </span>
                    ) : null}
                  </td>
                  <td data-l="Роли" data-zero={(c.roles ?? []).length > 0 ? undefined : true}>
                    {(c.roles ?? []).length > 0 ? (
                      (c.roles ?? []).map((r) => (
                        <span className="tag" key={r}>{ROLE_RU[r] ?? r}</span>
                      ))
                    ) : (
                      <span className="key">не указана</span>
                    )}
                  </td>
                  {/* Номер — ссылкой: по списку обзванивают, а набирать цифры
                      с экрана руками приходилось каждый раз. */}
                  <td data-zero={c.phones || c.telegram ? undefined : true}>
                    {phonesOf(c).map((n) => (
                      <a className="inbox-phone people-phone" key={n} href={telHref(n)}>
                        {phoneText(n) ?? n}
                      </a>
                    ))}
                    {!c.phones && !c.telegram ? '—' : null}
                    {/* Ник есть у единиц: столбцом он пустовал у всех. */}
                    {c.telegram ? <span className="tbl-sub">Telegram: {c.telegram}</span> : null}
                    {telHref(phonesOf(c)[0]) ? (
                      <span className="inbox-call">
                        <a className="btn msg" href={telHref(phonesOf(c)[0])}>Позвонить</a>
                        <a className="btn msg wa" href={waHref(phonesOf(c)[0])}
                           target="_blank" rel="noopener noreferrer">WhatsApp</a>
                      </span>
                    ) : null}
                  </td>
                  <td className="num" data-l="Объектов" data-zero={c.objects_count ? undefined : true}>
                    {c.objects_count}
                  </td>
                  <td className="num" data-l="Потребностей"
                      data-zero={c.requirements_count ? undefined : true}>
                    {c.requirements_count}
                    {c.open_requirements > 0 ? (
                      <span className="tbl-sub">в работе: {c.open_requirements}</span>
                    ) : null}
                  </td>
                  <td data-l="Источник">
                    {leadSourceTitle(c.lead_source) || <span className="key">{c.source ?? '—'}</span>}
                  </td>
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
