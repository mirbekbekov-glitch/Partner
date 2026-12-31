import type { ReactNode } from 'react';
import Link from 'next/link';
import {
  Building2, CheckCircle2,
  Filter, Globe, Handshake, MailQuestion, PhoneIncoming, Users, type LucideIcon,
} from 'lucide-react';
import { DashPop } from './DashPop';
import { Roll } from './Roll';
import { DayDial } from './DayDial';
import { WeekRace } from './WeekRace';
import type { WeekRace as WeekRaceData } from '@/lib/db/week-race';
import { Pipeline } from './Pipeline';
import type { Dashboard as Data, DashMode, DashPeriod } from '@/lib/db/dashboard';
import { OPEN_STAGE_RU as STAGE_RU } from '@/lib/deal-stages';
import { plural } from '@/lib/plural';

const usd = (n: number) => '$' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

const PERIODS: Array<{ id: DashPeriod; label: string }> = [
  { id: 'today', label: 'Сегодня' },
  { id: 'yesterday', label: 'Вчера' },
  { id: 'week', label: 'Неделя' },
  { id: 'month', label: 'Месяц' },
  { id: 'quarter', label: 'Квартал' },
];

/** С чем сравнивают число: «вчера было 3». */
const BEFORE: Record<DashPeriod, string> = {
  today: 'вчера', yesterday: 'днём раньше', week: 'на прошлой неделе',
  month: 'в прошлом месяце', quarter: 'в прошлом квартале',
};

/** Ссылка-переключатель: режим и период живут в адресе, а не в состоянии
 *  страницы, поэтому вид можно переслать и обновить, а JS не нужен. */
function href(mode: DashMode, period: DashPeriod, isAdmin: boolean) {
  const q = new URLSearchParams();
  if (mode !== (isAdmin ? 'team' : 'mine')) q.set('mode', mode);
  if (period !== 'week') q.set('period', period);
  const s = q.toString();
  return s ? `/cabinet?${s}` : '/cabinet';
}

/** Инициалы для кружка: две первые буквы слов, а у почты — одна. */
function initials(name: string): string {
  const words = name.trim().split(/[\s.]+/).filter(Boolean);
  if (!words.length) return '?';
  if (name.includes('@')) return name[0].toUpperCase();
  return words.slice(0, 2).map((w) => w[0].toUpperCase()).join('');
}

const SOURCE_LOOK: Array<{ icon: LucideIcon; hue: string }> = [
  { icon: Globe, hue: 'violet' }, { icon: Building2, hue: 'amber' }, { icon: PhoneIncoming, hue: 'blue' },
];

/** То же для строк «Откуда приходят», в порядке, в котором их отдаёт база. */
const SOURCE_HREF = ['/cabinet/requests', '/cabinet/leads', '/cabinet/funnels?f=calls'];

/** Число плиткой: что считаем, сколько и к чему это относится. */
function Tile({ label, n, note, hue, href: to }: {
  label: string; n: number; note: string; hue: string; href: string;
}) {
  return (
    <Link className="card dash-tile" href={to} data-hue={hue}>
      <span>{label}</span>
      <b><Roll n={n} /></b>
      <small>{note}</small>
    </Link>
  );
}

/**
 * Дашборд: сверху вся воронка, под ней четыре числа, дальше гонка и дела.
 *
 * Вид выбрал Мирбек 29.12.2026 из двух эскизов. Главный блок один —
 * воронка: по ней видно и сколько клиентов на каждом этапе, и сколько из
 * них забыто. Справки, которые смотрят раз в неделю, — плашками внизу.
 */
export function Dashboard({ d, today, extra, newCalls, clashes, tasks, leads, race, team, more = [] }: {
  d: Data;
  /** «Вторник, 29 декабря». */
  today: string;
  /** Строки «требует внимания», которые считает сама главная. */
  extra: Data['attention'];
  /** Сколько номеров ждут разбора; null — посчитать не удалось, числа нет. */
  newCalls: number | null;
  /** «Один клиент у двух агентов». Пусто — карточки нет. */
  clashes?: ReactNode;
  /** Карточка задач. Её собирает главная. */
  tasks: ReactNode;
  /** Новые заявки по объектам: это работа, поэтому на виду. */
  leads?: ReactNode;
  race: WeekRaceData | null;
  /** «Команда сегодня» — только у администратора. */
  team?: ReactNode;
  /** Плашки, которые собирает сама главная. */
  more?: ReactNode;
}) {
  const attention = [...d.attention.filter((a) => a.tone === 'bad'), ...extra,
    ...d.attention.filter((a) => a.tone !== 'bad')];
  const shown = attention.slice(0, 5);
  const top = Math.max(1, ...d.months.map((m) => Math.max(m.fact + m.forecast, m.plan ?? 0)));
  const anyMonths = d.months.some((m) => m.fact || m.forecast || m.plan);
  const first = d.funnel[0]?.n ?? 0;
  const calls = d.dial.totalIn + d.dial.totalOut;
  const came = d.sources.reduce((n, x) => n + x.n, 0);
  const noDeals = d.mode !== 'team' && d.nearest.length === 0 && !anyMonths;
  const topSource = Math.max(1, ...d.sources.map((x) => x.n));

  return (
    <div className="dash">
      <div className="dash-head">
        <div>
          <h1>Дашборд</h1>
          <p className="sub">{today}</p>
        </div>
        <div className="dash-switches">
          {d.isAdmin ? (
            <nav className="seg" aria-label="Чьи цифры" data-hue="green">
              <Link href={href('mine', d.period, true)} aria-current={d.mode === 'mine' ? 'page' : undefined}>Мои</Link>
              <Link href={href('team', d.period, true)} aria-current={d.mode === 'team' ? 'page' : undefined}>Команда</Link>
            </nav>
          ) : null}
          <nav className="seg" aria-label="Период" data-hue="green">
            {PERIODS.map((p) => (
              <Link key={p.id} href={href(d.mode, p.id, d.isAdmin)}
                aria-current={d.period === p.id ? 'page' : undefined}>{p.label}</Link>
            ))}
          </nav>
        </div>
      </div>

      <Pipeline stages={d.pipeline} mine={d.mode === 'mine'} />

      <div className="dash-tiles">
        {newCalls === null ? null : (
          <Tile label="Звонки ждут разбора" n={newCalls} hue={newCalls > 0 ? 'blue' : 'green'}
            href="/cabinet/funnels?f=calls"
            note={newCalls > 0 ? 'звонили, а в воронку не записаны' : 'все разобраны'} />
        )}
        <Tile label="Новые заявки" n={d.fresh.n} hue="ink" href="/cabinet/requirements?sort=origin&dir=desc"
          note={`${BEFORE[d.period]} было ${d.fresh.before}`} />
        <Tile label="Забыты после КП" n={d.hot.quiet} hue={d.hot.quiet > 0 ? 'rose' : 'green'}
          href={`/cabinet/requirements?quiet=hot${d.mode === 'mine' ? '&src=me' : ''}`}
          note={d.hot.n === 0 ? 'после КП никого нет'
            : `из ${d.hot.n}: больше месяца тишина`} />
        <Tile label="Закрыто сделок" n={d.won.n} hue="green"
          href={`/cabinet/requirements?stage=closed&sort=updated&dir=desc${d.mode === 'mine' ? '&src=me' : ''}`}
          note={d.won.who.length ? d.won.who.slice(0, 2).map((w) => `${w.name} ${w.n}`).join(', ')
            : `${BEFORE[d.period]} было ${d.won.before}`} />
      </div>

      {/* Гонка — целиком и всегда на виду: ради неё сюда и смотрят. */}
      <div className="dash-now" data-solo={race ? undefined : ''}>
        {race ? <div className="dash-stack"><WeekRace r={race} /></div> : null}
        <div className="dash-stack">
          {clashes}
          <section className="card dash-att">
            <div className="head"><h2>Требует внимания</h2></div>
            {shown.length === 0 ? (
              <p className="dash-calm"><CheckCircle2 size={22} aria-hidden /> Всё под контролем</p>
            ) : (
              <ul>
                {shown.map((a, i) => (
                  <li key={i}>
                    <Link href={a.href} data-tone={a.tone}>
                      <span>{a.text}</span>
                      <b>{a.tone === 'bad' ? 'Срочно' : 'Проверить'}</b>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {tasks}
          {leads}
        </div>
      </div>

      <h2 className="sr">Подробнее</h2>
      <div className="dash-more">
        {team}
        <DashPop title="Сколько доходит до сделки" hue="blue" icon={<Filter size={20} />}
          note={first === 0 ? 'новых нет' : `${first} ${plural(first, 'новая', 'новые', 'новых')}, до сделки ${d.funnel[3]?.n ?? 0}`}>
        <section className="card">
          <div className="head">
            <h2>Сколько доходит до сделки</h2>
            <p className="key">Новые заявки, {d.periodLabel}: где они сейчас</p>
          </div>
          {first === 0 ? (
            <p className="key dash-empty">За этот период новых потребностей нет.</p>
          ) : (
            <ul className="dash-funnel">
              {/* data-step — не порядковый номер ради номера: цвет полосы
                  идёт по тем же оттенкам, что этапы на досках, и воронка
                  читается тем же взглядом, что канбан. */}
              {d.funnel.map((f, i) => (
                <li key={f.label} data-step={i}>
                  <Link className="dash-funnel-go" href="/cabinet/funnels">
                    <span className="dash-funnel-label">{f.label}</span>
                    <span className="dash-funnel-track">
                      {f.n ? <span style={{ width: `${Math.max(2, (f.n / first) * 100)}%` }} /> : null}
                    </span>
                    <span className="dash-funnel-n">
                      {f.n}<small>{Math.round((f.n / first) * 100)}%</small>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        </DashPop>
        <DashPop title="Откуда приходят" hue="violet" icon={<Globe size={20} />}
          note={came === 0 ? 'обращений за период нет' : `${came} ${plural(came, 'обращение', 'обращения', 'обращений')}`}>
        <section className="card">
          <div className="head">
            <h2>Откуда приходят</h2>
            <p className="key">Обращения за период по каналам</p>
          </div>
          {d.response === null ? null : (
            <p className="key">Ответ на заявку с сайта — в среднем {d.response} мин.</p>
          )}
          <ul className="sources">
            {d.sources.map((x, i) => {
              const { icon: Icon, hue } = SOURCE_LOOK[i] ?? { icon: MailQuestion, hue: 'steel' };
              return (
                <li key={x.label} data-hue={hue}>
                  <Link className="source" href={SOURCE_HREF[i] ?? '/cabinet/requests'}>
                    <span className="nav-mark"><Icon size={22} aria-hidden /></span>
                    <span className="source-main">
                      <span className="source-line"><span>{x.label}</span><b>{x.n}</b></span>
                      <span className="source-track">
                        {x.n ? <span style={{ width: `${(x.n / topSource) * 100}%` }} /> : null}
                      </span>
                      {x.deals ? (
                        <small>{x.deals} {plural(x.deals, 'дошла', 'дошли', 'дошли')} до сделки</small>
                      ) : null}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
        </DashPop>
        <DashPop title="Когда звонят" hue="cyan" icon={<PhoneIncoming size={20} />}
          note={calls === 0 ? 'звонков за период нет'
            : `${d.dial.totalIn} ${plural(d.dial.totalIn, 'входящий', 'входящих', 'входящих')}, без ответа ${d.dial.totalMissed}`}>
          <section className="card">
            <DayDial d={d.dial} periodLabel={d.periodLabel} />
          </section>
        </DashPop>
        {d.mode === 'team' ? (
          <DashPop title="Агенты" hue="green" icon={<Users size={20} />} wide
            note={`${d.agents.length} ${plural(d.agents.length, 'агент', 'агента', 'агентов')}: комиссия и ответ`}>
        <section className="card">
          <div className="head">
            <h2>Агенты, {d.periodLabel}</h2>
            <p className="key">Комиссия, закрытые сделки и скорость ответа</p>
          </div>
          {d.agents.length === 0 ? (
            <p className="key dash-empty">Одобренных агентов пока нет.</p>
          ) : (
            <div className="dash-table-wrap">
              <table className="dash-table">
                <thead>
                  <tr><th>Агент</th><th>Комиссия</th><th>Закрыто</th><th>Ответ на заявку</th></tr>
                </thead>
                <tbody>
                  {d.agents.map((a) => (
                    <tr key={a.id}>
                      <th scope="row">
                        {/* Инициалы кружком: пять строк с почтой и длинными
                            именами сравнивать глазом тяжело, а кружок даёт
                            точку привязки в начале каждой строки. */}
                        <span className="who">
                          <span className="av" aria-hidden>{initials(a.name)}</span>
                          {a.name}
                        </span>
                      </th>
                      <td>{usd(a.fee)}</td>
                      <td>{a.closed}</td>
                      <td className={a.response !== null && a.response > 60 ? 'warn' : ''}>
                        {a.response === null ? '—' : `${a.response} мин`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
          </DashPop>
        ) : null}
        {/* Сделок нет ни открытых, ни закрытых — плашки нет: сказать ей
            нечего, а «Закрыто сделок 0» уже стоит в строке чисел. */}
        {noDeals ? null : (
          <DashPop title="Сделки и комиссия" hue="green" icon={<Handshake size={20} />} wide
            note={d.mode !== 'team' && d.nearest.length
              ? `${d.nearest.length} ${plural(d.nearest.length, 'ближайшая', 'ближайшие', 'ближайших')} к закрытию`
              : 'по месяцам'}>
            {d.mode === 'team' ? null : (
        <section className="card">
          <div className="head">
            <h2>Ближе всего к закрытию</h2>
            <Link className="key" href="/cabinet/deals">все сделки →</Link>
          </div>
          {d.nearest.length === 0 ? (
            <p className="key dash-empty">
              Открытых сделок нет. Сделка начинается из подбора: потребность плюс объект.
            </p>
          ) : (
            <div className="dash-table-wrap">
              {/* Таблица, а не список строк-ссылок: у строки пять значений
                  разного рода, и глазу нужны столбцы, чтобы сравнивать
                  комиссию с комиссией, а срок со сроком. Рамка у каждой
                  ячейки — по просьбе владельца: без неё столбцы на
                  светлом фоне сливались. Ссылка одна, на имени клиента. */}
              <table className="dash-table dash-table-cells">
                <thead>
                  <tr><th>Клиент</th><th>Объект</th><th>Этап</th><th>Комиссия</th><th>На этапе</th></tr>
                </thead>
                <tbody>
                  {d.nearest.map((x) => (
                    <tr key={x.id}>
                      <th scope="row">
                        <Link href={`/cabinet/deals/${x.id}`}>{x.client ?? 'Клиент не указан'}</Link>
                      </th>
                      <td>{x.address}</td>
                      <td><span className="tag" data-stage={x.stage}>{STAGE_RU[x.stage]}</span></td>
                      <td>{x.share === null ? '—' : `≈ ${usd(x.share)}`}</td>
                      <td className={x.days >= 7 ? 'warn' : ''}>
                        {x.days} {plural(x.days, 'день', 'дня', 'дней')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
            )}
        <section className="card">
          <div className="head">
            <h2>Комиссия по месяцам</h2>
            {/* Легенда объясняет цвета столбцов. Нет столбцов — нечего
                объяснять, и три образца цвета над пустой карточкой
                только обещают график, которого не будет. */}
            {anyMonths ? (
              <span className="dash-legend">
                <span><i className="sw fact" />Факт</span>
                <span><i className="sw forecast" />Прогноз</span>
                <span><i className="sw plan" />План</span>
              </span>
            ) : null}
          </div>
          {anyMonths ? (
            <div className="dash-bars" role="table" aria-label="Комиссия по месяцам">
              {d.months.map((m) => (
                <div key={m.label} className={`dash-bar${m.current ? ' current' : ''}`} role="row"
                  title={`${m.label}: факт ${usd(m.fact)}${m.forecast ? `, прогноз ≈ ${usd(m.forecast)}` : ''}${m.plan !== null ? `, план ${usd(m.plan)}` : ''}`}>
                  <div className="dash-bar-col" role="cell">
                    {m.current && (m.fact || m.forecast) ? (
                      <span className="dash-bar-val">{usd(m.fact + m.forecast)}</span>
                    ) : null}
                    {m.fact + m.forecast > 0 ? (
                      <span className="dash-bar-stack"
                        style={{ height: `${((m.fact + m.forecast) / top) * 100}%` }}>
                        {m.forecast ? <span className="dash-bar-forecast" style={{ flex: `${m.forecast} 1 0` }} /> : null}
                        {m.fact ? <span className="dash-bar-fact" style={{ flex: `${m.fact} 1 0` }} /> : null}
                      </span>
                    ) : null}
                    {m.plan !== null ? (
                      <span className="dash-bar-plan" style={{ bottom: `${(m.plan / top) * 100}%` }} />
                    ) : null}
                  </div>
                  <span className="dash-bar-label" role="rowheader">{m.label}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="key dash-empty">
              Закрытых сделок за полгода пока нет. Когда сделка дойдёт до расчёта и закроется,
              её комиссия появится здесь.
            </p>
          )}
        </section>
          </DashPop>
        )}
        {more}
      </div>
    </div>
  );
}
