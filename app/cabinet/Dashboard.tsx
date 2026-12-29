import type { ReactNode } from 'react';
import Link from 'next/link';
import {
  AlertTriangle, ArrowDownRight, ArrowUpRight, Building2, CheckCircle2, ChevronRight, Clock,
  Filter, Globe, Handshake, MailQuestion, PhoneIncoming, Trophy, Users, type LucideIcon,
} from 'lucide-react';
import { DashPop } from './DashPop';
import { DayDial } from './DayDial';
import { WeekRace } from './WeekRace';
import type { WeekRace as WeekRaceData } from '@/lib/db/week-race';
import { nameShort } from '@/lib/person-name';
import { percent } from '@/lib/race';
import type { Dashboard as Data, DashMode, DashPeriod, Kpi } from '@/lib/db/dashboard';
import { OPEN_STAGE_RU as STAGE_RU } from '@/lib/deal-stages';
import { plural } from '@/lib/plural';

const usd = (n: number) => '$' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

const PERIODS: Array<{ id: DashPeriod; label: string }> = [
  { id: 'week', label: 'Неделя' },
  { id: 'month', label: 'Месяц' },
  { id: 'quarter', label: 'Квартал' },
];

const PREV: Record<DashPeriod, string> = {
  week: 'к прошлой неделе', month: 'к прошлому месяцу', quarter: 'к прошлому кварталу',
};

/** Ссылка-переключатель: режим и период живут в адресе, а не в состоянии
 *  страницы, поэтому вид можно переслать и обновить, а JS не нужен. */
function href(mode: DashMode, period: DashPeriod) {
  const q = new URLSearchParams();
  if (mode !== 'mine') q.set('mode', mode);
  if (period !== 'month') q.set('period', period);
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

/**
 * «Новые звонки» — первое из чисел.
 *
 * Стоит там, где раньше был блок комиссии: с комиссией на главной нечего
 * делать, а неразобранный звонок — это человек, которому ещё не
 * ответили. Число то же, что на вкладке «Новые звонки» в воронках, и
 * считает его тот же запрос, так что разойтись они не могут.
 *
 * Сравнения с прошлым периодом у него нет намеренно: это не итог за
 * период, а очередь на сейчас.
 */
function CallsCell({ n }: { n: number }) {
  return (
    <Link className="strip-cell" href="/cabinet/funnels?f=calls" data-hue="blue" data-wait={n > 0 ? '' : undefined}>
      <span className="strip-label">Новые звонки</span>
      <span className="strip-value">{n}</span>
      <span className="strip-note">
        {n > 0 ? `${plural(n, 'ждёт', 'ждут', 'ждут')} разбора` : 'все разобраны'}
      </span>
    </Link>
  );
}

/**
 * Куда ведёт плитка: в раздел, где лежат записи, из которых сложилось
 * число. Не точная выборка «за этот период» — у разделов свои фильтры, —
 * а место, где с этим числом работают.
 */
const KPI_HREF: Record<Kpi['id'], string> = {
  leads: '/cabinet/requests',
  conversion: '/cabinet/funnels',
  response: '/cabinet/requests',
  closed: '/cabinet/deals',
};

const SOURCE_LOOK: Array<{ icon: LucideIcon; hue: string }> = [
  { icon: Globe, hue: 'violet' }, { icon: Building2, hue: 'amber' }, { icon: PhoneIncoming, hue: 'blue' },
];

/** То же для строк «Откуда приходят», в порядке, в котором их отдаёт база. */
const SOURCE_HREF = ['/cabinet/requests', '/cabinet/leads', '/cabinet/funnels?f=calls'];

function KpiCell({ k, period }: { k: Kpi; period: DashPeriod }) {
  const good = k.delta === null || k.delta === 0 ? null
    : (k.delta > 0) !== k.lowerIsBetter;
  return (
    <Link className="strip-cell" href={KPI_HREF[k.id]}>
      <span className="strip-label">{k.label}</span>
      <span className="strip-value">
        {k.value === null ? '—' : k.value}
        {k.value !== null && k.unit ? <small>{k.unit === '%' ? '%' : ' мин'}</small> : null}
      </span>
      {/* «Без изменений» и «пока нет данных» под каждым нулём были шумом:
          прочерк и ноль говорят это сами. */}
      {good === null ? null : (
        <span className={`strip-note dash-delta ${good ? 'up' : 'down'}`} title={PREV[period]}>
          {k.delta! > 0 ? <ArrowUpRight size={14} aria-hidden /> : <ArrowDownRight size={14} aria-hidden />}
          {k.delta! > 0 ? '+' : '−'}{Math.abs(k.delta!)}{k.unit === '%' ? ' п.п.' : k.unit ? ' мин' : ''}
          <span className="sr"> {PREV[period]}</span>
        </span>
      )}
    </Link>
  );
}

/** «1 Эржан 33% · 2 Нурлан 1%» шкалами: видно, кто где, не открывая гонку. */
function RacePeek({ r }: { r: WeekRaceData }) {
  const rows = r.now.filter((a) => a.points > 0 || a.shows > 0).slice(0, 3);
  if (!rows.length) return null;
  return (
    <span className="race-peek">
      {rows.map((a) => (
        <span key={a.id} data-first={a.place === 1 ? '' : undefined}>
          <span>{a.place}. {nameShort(a.name)}{a.id === r.me ? ' (вы)' : ''}</span>
          <i><i style={{ width: `${Math.max(2, percent(a.progress))}%` }} /></i>
          <b>{percent(a.progress)}%</b>
        </span>
      ))}
    </span>
  );
}

/**
 * Дашборд: на виду — за что браться, остальное плашками.
 *
 * Сверху числа одной строкой, под ними «Требует внимания» и задачи рядом.
 * Справки — воронка, каналы, звонки по часам, лента, гонка, сделки,
 * итоги команды — открываются окном по щелчку: каждая нужна, но не каждый
 * раз, а стоя на экране все вместе, они прятали первое.
 */
export function Dashboard({ d, extra, newCalls, tasks, leads, race, team, more = [] }: {
  d: Data;
  /** Строки «требует внимания», которые считает сама главная. */
  extra: Data['attention'];
  /** Сколько номеров ждут разбора; null — посчитать не удалось, числа нет. */
  newCalls: number | null;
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
          <p className="sub">
            {d.mode === 'team' ? 'Вся команда' : 'Ваши сделки и заявки'}, {d.periodLabel}
          </p>
        </div>
        <div className="dash-switches">
          {d.isAdmin ? (
            <nav className="seg" aria-label="Чьи цифры" data-hue="green">
              <Link href={href('mine', d.period)} aria-current={d.mode === 'mine' ? 'page' : undefined}>Мои</Link>
              <Link href={href('team', d.period)} aria-current={d.mode === 'team' ? 'page' : undefined}>Команда</Link>
            </nav>
          ) : null}
          <nav className="seg" aria-label="Период" data-hue="green">
            {PERIODS.map((p) => (
              <Link key={p.id} href={href(d.mode, p.id)}
                aria-current={d.period === p.id ? 'page' : undefined}>{p.label}</Link>
            ))}
          </nav>
        </div>
      </div>

      <div className="card dash-strip">
        {newCalls === null ? null : <CallsCell n={newCalls} />}
        {d.kpis.map((k) => <KpiCell key={k.id} k={k} period={d.period} />)}
      </div>

      {/* Гонка — под числами, сводка команды — первой из плашек: так просил
          Мирбек. Здесь одна строка, вся гонка — в окне. */}
      {race ? (
        <DashPop title="Гонка недели" hue="amber" icon={<Trophy size={20} />}
          note={race.alarm ? 'план недели горит' : 'кто впереди по плану'}
          preview={<RacePeek r={race} />}>
          <WeekRace r={race} />
        </DashPop>
      ) : null}

      {/* Рабочее: что горит и что я должен. Порядок в разметке — он же
          порядок на телефоне. */}
      <div className="dash-now">
          <section className="card today">
          <div className="head">
            <h2>Требует внимания</h2>
            <p className="key">Просроченное и то, что держит работу</p>
          </div>
          {attention.length === 0 ? (
            <p className="dash-calm"><CheckCircle2 size={22} aria-hidden /> Всё под контролем</p>
          ) : (
            <ul>
              {attention.map((a, i) => (
                <li key={i}>
                  <Link className="today-row" href={a.href} data-hue={a.tone === 'bad' ? 'rose' : 'amber'}>
                    <span className="nav-mark">
                      {a.tone === 'bad' ? <AlertTriangle size={22} aria-hidden /> : <Clock size={22} aria-hidden />}
                    </span>
                    <span className="today-text">{a.text}</span>
                    <span className="today-chip">{a.tone === 'bad' ? 'Срочно' : 'Проверить'}</span>
                    <ChevronRight size={18} aria-hidden className="today-go" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          </section>
        <div className="dash-stack">
          {tasks}
          {leads}
        </div>
      </div>

      <h2 className="sr">Подробнее</h2>
      <div className="dash-more">
        {team}
        <DashPop title="Воронка потребностей" hue="blue" icon={<Filter size={20} />}
          note={first === 0 ? 'новых нет' : `${first} ${plural(first, 'новая', 'новые', 'новых')}, до сделки ${d.funnel[3]?.n ?? 0}`}>
        <section className="card">
          <div className="head">
            <h2>Воронка потребностей</h2>
            <p className="key">Сколько доходит до каждого этапа</p>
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
