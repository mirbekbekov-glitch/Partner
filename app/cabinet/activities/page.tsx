import Link from 'next/link';
import {
  myActivities, myActivityCounts, myReminders, taskOwners, type ActivityScope,
} from '@/lib/db/cabinet';
import { approvedColleagues } from '@/lib/db/agents';
import { currentAgent } from '@/lib/db/session';
import {
  ActivityActions,
  type ActivityRow, type Colleague,
} from '../Activities';
import { KIND_RU } from '@/lib/activity-kinds';
import { activityWhen } from '@/lib/activity-format';
import { pageHref, parseFilters } from '@/lib/list-params';
import { MANY_FINDS } from '@/lib/track-finds';
import { Finds } from '../Finds';
import { Pager } from '../Pager';

export const metadata = { title: 'Задачи' };

const BASE = '/cabinet/activities';

/**
 * Разделы стали вкладками.
 *
 * Раньше все три показывались сразу, но список брал из базы двести записей
 * и делился уже в браузере: на двести первой просроченная задача просто
 * перестала бы показываться. Теперь условие ушло в запрос, вкладка
 * листается страницами, а числа в подписях считает база — они не зависят
 * от того, что уместилось на экране.
 */
const TABS: [ActivityScope, string][] = [
  ['overdue', 'Просрочено'],
  ['due', 'Со сроком'],
  ['nodate', 'Без срока'],
];

const ENTITY_PATH: Record<string, string> = {
  object: 'objects',
  requirement: 'requirements',
  deal: 'deals',
};

/**
 * Личный список дел.
 *
 * Собирает активности по всем сущностям, а не по одной карточке: иначе
 * просроченную задачу можно увидеть только зайдя на тот объект, про который
 * уже забыл.
 *
 * Только дела: заметки остаются на карточках. Чьи дела показать, выбирают
 * сверху; чужие видит админ и коллеги по подтверждённому агентству.
 */
export default async function ActivitiesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const f = parseFilters(sp);
  const tab = (TABS.find(([v]) => v === f.tab)?.[0] ?? 'overdue') as ActivityScope;

  // Свои — по умолчанию и без метки в адресе: старые ссылки ведут сюда же.
  const whose = f.src && f.src !== 'me' ? f.src : null;

  let rows: ActivityRow[] = [];
  let total = 0;
  let counts = { overdue: 0, due: 0, nodate: 0 };
  let reminders: Array<{
    activity_id: string; kind: string; status: string;
    channel: string | null; last_error: string | null;
  }> = [];
  let colleagues: Colleague[] = [];
  let owners: Awaited<ReturnType<typeof taskOwners>> = [];
  let me: Awaited<ReturnType<typeof currentAgent>> = null;
  let failed: string | null = null;

  try {
    // Состояние напоминаний рядом со списком: молчание хуже всего — агент
    // должен видеть, отправлено ли напоминание и если нет, то почему.
    const [listed, rem, mates, tallies, people, agent] = await Promise.all([
      myActivities(tab, f.page, null, whose),
      myReminders(),
      approvedColleagues(),
      myActivityCounts(whose),
      taskOwners(),
      currentAgent(),
    ]);
    rows = listed.rows;
    total = listed.total;
    reminders = rem;
    colleagues = mates;
    counts = tallies;
    owners = people;
    me = agent;
  } catch (e) {
    failed = e instanceof Error ? e.message : 'Не удалось загрузить задачи.';
  }

  if (failed) {
    return (
      <>
        <h1>Задачи</h1>
        <p className="error">{failed}</p>
      </>
    );
  }

  const byActivity = new Map(reminders.map((r) => [r.activity_id, r]));

  return (
    <>
      <h1>Задачи</h1>
      <p className="sub">
        Задачи и показы по всем объектам, потребностям и сделкам. Новую ставят на
        карточке — там видно, к чему она относится. Заметки остаются на карточках.
      </p>

      {/* Выбор «чьи» появляется, когда есть из кого выбирать. Число рядом с
          именем — все незакрытые дела человека, а не только эта вкладка. */}
      {owners.length > 1 ? (
        <div className="tabs-row" role="group" aria-label="Чьи задачи">
          <span className="key" style={{ alignSelf: 'center' }}>Чьи:</span>
          {[
            ...owners.map((o) => ({
              key: o.id, src: o.mine ? null : o.id,
              label: o.mine ? 'Мои' : o.name, open: o.open,
            })),
            {
              key: 'all', src: 'all', label: 'Все',
              open: owners.reduce((n, o) => n + o.open, 0),
            },
          ].map((o) => (
            <Link
              key={o.key}
              href={pageHref(BASE, { ...f, src: o.src }, 1)}
              className="chip"
              aria-current={whose === o.src ? 'true' : undefined}
            >
              {o.label} {o.open}
            </Link>
          ))}
        </div>
      ) : null}

      <div className="tabs-row">
        {/* Задачу без срока поставить нельзя, поэтому «Без срока» видна,
            только если такие дела остались с прежних времён. */}
        {TABS.filter(([v]) => v !== 'nodate' || counts.nodate > 0 || tab === v).map(([v, label]) => (
          <Link
            key={v}
            href={pageHref(BASE, { ...f, tab: v === 'overdue' ? null : v }, 1)}
            className="chip"
            aria-current={tab === v ? 'true' : undefined}
          >
            {label} {counts[v]}
          </Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="empty">
          {counts.overdue + counts.due + counts.nodate === 0
            ? 'Незакрытых задач нет. Задачу и показ ставят на карточке объекта, потребности или сделки.'
            : 'В этой вкладке пусто.'}
        </p>
      ) : (
        <Section
          rows={rows}
          reminders={byActivity}
          colleagues={colleagues}
          me={me ? { id: me.id, admin: me.role === 'admin' } : null}
          own={whose === null}
        />
      )}

      <Pager base={BASE} filters={{ ...f, tab }} total={total} />
    </>
  );
}

const REMINDER_RU: Record<string, string> = {
  pending: 'напоминание в очереди',
  sending: 'напоминание отправляется',
  sent: 'напоминание отправлено',
  failed: 'напоминание не доставлено',
  cancelled: 'напоминание отменено',
  no_channel: 'напомнить нечем: Telegram не привязан',
};

function Section({
  rows,
  reminders,
  colleagues,
  me,
  own,
}: {
  rows: ActivityRow[];
  reminders: Map<string, { status: string; last_error: string | null }>;
  colleagues: Colleague[];
  me: { id: string; admin: boolean } | null;
  /** Список только своих: «Чья» в нём одна на все строки. */
  own: boolean;
}) {
  if (rows.length === 0) return null;

  // Чужую задачу админ может забрать себе, а нынешнему хозяину передавать
  // её незачем.
  const handTo = (a: ActivityRow): Colleague[] => (a.mine || !me ? colleagues : [
    { id: me.id, full_name: 'мне' },
    ...colleagues.filter((c) => c.id !== a.agent_id),
  ]);

  return (
    <div className="tbl-wrap">
        <table className="tbl task-table">
          <thead>
            <tr>
              <th>К чему</th>
              <th>Тип</th>
              <th>Запись</th>
              <th>Состояние</th>
              {/* Напоминания приходят только про свои дела: в чужих прочерк
                  читался бы как «не напомнят». */}
              <th>{own ? 'Напоминание' : 'Чья'}</th>
              <th>Действия</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => {
              const r = reminders.get(a.id);
              const problem = r?.status === 'no_channel' || r?.status === 'failed';

              return (
                <tr key={a.id}>
                  <td>
                    {a.entity_title && a.entity_title !== MANY_FINDS
                      && a.entity_type && ENTITY_PATH[a.entity_type] ? (
                      <Link
                        className="tbl-main"
                        href={`/cabinet/${ENTITY_PATH[a.entity_type]}/${a.entity_id}`}
                      >
                        {a.entity_title}
                      </Link>
                    ) : (
                      <span className="tbl-main">{a.entity_title ?? 'запись скрыта'}</span>
                    )}
                  </td>
                  <td data-l="Тип">
                    <span className="tag" data-kind={a.kind}>{KIND_RU[a.kind] ?? a.kind}</span>
                  </td>
                  <td data-l="Запись">
                    {/* Строки текста повторяют список находок ниже. */}
                    {a.body ? (
                      <span className="tbl-text">
                        {a.finds?.length ? a.body.split('\n')[0] : a.body}
                      </span>
                    ) : '—'}
                    {a.finds?.length ? <Finds finds={a.finds} /> : null}
                  </td>
                  <td data-l="Состояние">
                    {a.done ? (
                      <span className="key">выполнено {activityWhen(a.done_at)}</span>
                    ) : null}
                    {a.overdue ? (
                      <span className="tbl-note"><span className="warn">просрочено</span></span>
                    ) : null}
                    {a.due_at && !a.done ? (
                      <span className="nowrap">{activityWhen(a.due_at)}</span>
                    ) : null}
                    {a.is_shared ? <span className="tbl-sub">общая</span> : null}
                  </td>
                  {own ? (
                  <td data-l="Напоминание">
                    {r ? (
                      <>
                        <span className={problem ? 'warn' : 'key'}>
                          {REMINDER_RU[r.status] ?? r.status}
                        </span>
                        {r.last_error ? (
                          <span className="tbl-sub">{r.last_error}</span>
                        ) : null}
                        {r.status === 'no_channel' ? (
                          <span className="tbl-note">
                            <Link className="key" href="/cabinet/profile">
                              как это исправить →
                            </Link>
                          </span>
                        ) : null}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  ) : (
                    <td data-l="Чья">{a.mine ? 'моя' : a.agent_name ?? '—'}</td>
                  )}
                  <td data-l="Действия">
                    <ActivityActions a={a} colleagues={handTo(a)} allowed={me?.admin} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
    </div>
  );
}
