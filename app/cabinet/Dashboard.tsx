import type { ReactNode } from 'react';
import Link from 'next/link';
import {
  AlertTriangle, ArrowDownRight, ArrowUpRight, Building2, CheckCircle2, ChevronRight, Clock,
  Globe, Handshake, MailQuestion, Percent, PhoneIncoming, Timer, UserPlus, type LucideIcon,
} from 'lucide-react';
import { DayDial } from './DayDial';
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

function Sparkline({ series, label }: { series: Array<number | null>; label: string }) {
  const w = 96; const h = 28; const pad = 3;
  const vals = series.filter((v): v is number => v !== null);
  if (vals.length < 2) return <span className="dash-spark-empty" aria-hidden />;
  const max = Math.max(...vals); const min = Math.min(...vals);
  const span = max - min || 1;
  const x = (i: number) => pad + (i * (w - pad * 2)) / (series.length - 1);
  const y = (v: number) => h - pad - ((v - min) / span) * (h - pad * 2);
  // Пропуск в данных — разрыв линии, а не провал в ноль: «не было заявок»
  // и «некому было считать» — разные вещи.
  const parts: string[][] = [[]];
  series.forEach((v, i) => {
    if (v === null) { if (parts[parts.length - 1].length) parts.push([]); return; }
    parts[parts.length - 1].push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  });
  const last = series.length - 1;
  return (
    <svg className="dash-spark" viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="img"
      aria-label={`${label}: последние ${series.length} периодов`}>
      {/* Заливка под линией — не украшение: по голой линии в 28 пикселей
          высотой трудно понять, где верх, а где низ. Заливка даёт форму,
          которую видно боковым зрением, не вчитываясь в цифры. Рисуется
          только у сплошного куска: протянуть заливку через разрыв значит
          соврать о тех периодах, где данных не было. */}
      {parts.filter((p) => p.length > 1).map((p, i) => (
        <polygon key={`f${i}`} className="dash-spark-fill"
          points={`${p[0].split(',')[0]},${h} ${p.join(' ')} ${p[p.length - 1].split(',')[0]},${h}`} />
      ))}
      {parts.filter((p) => p.length > 1).map((p, i) => (
        <polyline key={i} points={p.join(' ')} fill="none" />
      ))}
      {series[last] !== null ? (
        <circle cx={x(last)} cy={y(series[last] as number)} r={2.5} />
      ) : null}
    </svg>
  );
}

/** Инициалы для кружка: две первые буквы слов, а у почты — одна. */
function initials(name: string): string {
  const words = name.trim().split(/[\s.]+/).filter(Boolean);
  if (!words.length) return '?';
  if (name.includes('@')) return name[0].toUpperCase();
  return words.slice(0, 2).map((w) => w[0].toUpperCase()).join('');
}

/**
 * Плитка «Новые звонки» — первая в ряду показателей.
 *
 * Стоит там, где раньше был блок комиссии: с комиссией на главной нечего
 * делать, а неразобранный звонок — это человек, которому ещё не
 * ответили. Число то же, что на вкладке «Новые звонки» в воронках, и
 * считает его тот же запрос, так что разойтись они не могут.
 *
 * Сравнения с прошлым периодом у неё нет намеренно: это не итог за
 * период, а очередь на сейчас.
 */
function CallsCard({ n }: { n: number }) {
  return (
    <Link className="dash-kpi card" href="/cabinet/funnels?f=calls" data-hue="blue">
      <span className="dash-kpi-label">
        <span className="nav-mark"><PhoneIncoming size={22} aria-hidden /></span>Новые звонки
      </span>
      <div className="dash-kpi-row">
        <span className="dash-kpi-value">{n}</span>
      </div>
      {n > 0 ? (
        <>
          <span className="dash-delta wait">
            {plural(n, 'ждёт', 'ждут', 'ждут')} разбора →
          </span>
        </>
      ) : (
        <span className="dash-delta">все разобраны</span>
      )}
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

/** Свой значок и цвет: пять одинаковых плиток приходилось читать, чтобы
 *  найти нужную, а не узнавать. */
const KPI_LOOK: Record<Kpi['id'], { icon: LucideIcon; hue: string }> = {
  leads: { icon: UserPlus, hue: 'violet' },
  conversion: { icon: Percent, hue: 'cyan' },
  response: { icon: Timer, hue: 'amber' },
  closed: { icon: Handshake, hue: 'green' },
};

const SOURCE_LOOK: Array<{ icon: LucideIcon; hue: string }> = [
  { icon: Globe, hue: 'violet' }, { icon: Building2, hue: 'amber' }, { icon: PhoneIncoming, hue: 'blue' },
];

/** То же для строк «Откуда приходят», в порядке, в котором их отдаёт база. */
const SOURCE_HREF = ['/cabinet/requests', '/cabinet/leads', '/cabinet/funnels?f=calls'];

function KpiCard({ k, period }: { k: Kpi; period: DashPeriod }) {
  const good = k.delta === null || k.delta === 0 ? null
    : (k.delta > 0) !== k.lowerIsBetter;
  const { icon: Icon, hue } = KPI_LOOK[k.id];
  return (
    <Link className="dash-kpi card" href={KPI_HREF[k.id]} data-hue={hue}>
      <span className="dash-kpi-label">
        <span className="nav-mark"><Icon size={22} aria-hidden /></span>{k.label}
      </span>
      <div className="dash-kpi-row">
        <span className="dash-kpi-value">
          {k.value === null ? '—' : k.value}
          {k.value !== null && k.unit ? <small>{k.unit === '%' ? '%' : ' мин'}</small> : null}
        </span>
        <Sparkline series={k.series} label={k.label} />
      </div>
      <span className={`dash-delta ${good === null ? '' : good ? 'up' : 'down'}`}>
        {k.delta === null || k.delta === 0 ? (
          k.value === null ? 'пока нет данных' : 'без изменений'
        ) : (
          <>
            {k.delta > 0 ? <ArrowUpRight size={14} aria-hidden /> : <ArrowDownRight size={14} aria-hidden />}
            {k.delta > 0 ? '+' : '−'}{Math.abs(k.delta)}{k.unit === '%' ? ' п.п.' : k.unit ? ' мин' : ''} {PREV[period]}
          </>
        )}
      </span>
    </Link>
  );
}

export function Dashboard({ d, extra, newCalls, team, race, side, children }: {
  d: Data;
  /** Строки «требует внимания», которые считает сама главная. */
  extra: Data['attention'];
  /** Сколько номеров ждут разбора; null — посчитать не удалось, плитки нет. */
  newCalls: number | null;
  /** «Команда сегодня» — только у администратора. */
  team?: ReactNode;
  /** «Гонка недели» — у всех. */
  race?: ReactNode;
  /** Правая колонка: задачи и лента. Их собирает главная. */
  side: ReactNode;
  /** Блоки главной, которые идут под сводкой в основной колонке. */
  children?: ReactNode;
}) {
  const attention = [...d.attention.filter((a) => a.tone === 'bad'), ...extra,
    ...d.attention.filter((a) => a.tone !== 'bad')];
  const top = Math.max(1, ...d.months.map((m) => Math.max(m.fact + m.forecast, m.plan ?? 0)));
  const anyMonths = d.months.some((m) => m.fact || m.forecast || m.plan);
  const first = d.funnel[0]?.n ?? 0;
  // Сделок нет ни открытых, ни закрытых: две карточки «пока пусто» подряд
  // занимали пол-экрана и говорили одно и то же — хватает строки.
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

      {/* Числа — во всю ширину, над обеими колонками. Внутри основной
          колонки пять плиток сжимались до 146 px, и подписи
          («Конверсия лид → сделка») ломались в четыре строки: проверено
          на живых данных при ширине окна 1536. */}
      <div className="dash-kpis">
        {newCalls === null ? null : <CallsCard n={newCalls} />}
        {d.kpis.map((k) => <KpiCard key={k.id} k={k} period={d.period} />)}
      </div>

      {/* Сводка слева, задачи и лента справа. Раньше задачи и «Последние
          действия» лежали внизу страницы, под графиками, и до них надо
          было листать; это то, с чем агент работает весь день. На узком
          экране колонка уходит под сводку — см. .dash-shell. */}
      <div className="dash-shell">
      <div className="dash-main">

      {/* ДВА СТОЛБЦА, каждый своей высоты. Слева — за что браться: что
          горит и где застревает. Справа — откуда идёт работа: когда
          звонят и каким каналом приходят. Одной сеткой по рядам короткий
          список оставлял под собой пустоту в высоту круга. */}
      <div className="dash-cols">
        <div className="dash-stack">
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
        </div>
        <div className="dash-stack">
          {race}
          <section className="card">
            <DayDial d={d.dial} periodLabel={d.periodLabel} />
          </section>
        </div>
      </div>

      {/* Гонка — под плитками, сводка команды — следом: так просил Мирбек. */}
      {team}

      {d.mode === 'team' ? (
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
      ) : noDeals ? (
        <p className="card dash-quiet">
          Сделок пока нет: ни открытых, ни закрытых за полгода. Сделка начинается из
          подбора. <Link href="/cabinet/deals">Все сделки →</Link>
        </p>
      ) : (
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


      {noDeals ? null : (
      <div className="dash-grid">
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
      </div>
      )}

      </div>

      {/* Порядок в разметке — сводка, задачи с лентой, остальное — и есть
          порядок на телефоне: задачи не должны оказываться под графиками
          и плитками. На широком экране колонка встаёт справа на всю
          высоту сеткой, см. .dash-shell. */}
      <aside className="dash-side" aria-label="Задачи и лента">
        {side}
      </aside>

      <div className="dash-below">
        {children}
      </div>
      </div>
    </div>
  );
}
