import { TIME_ZONE, when } from '@/lib/when';
import { plural } from '@/lib/plural';
import Link from 'next/link';
import { Database, History, LineChart, Users } from 'lucide-react';
import {
  cabinetCounters, myActivities, myActivityCounts, leadFeed, recentActivity,
} from '@/lib/db/cabinet';
import { KIND_RU } from '@/lib/activity-kinds';
import { agentMonths, type AgentMonths } from '@/lib/db/stats';
import { Counter } from './Counter';
import { AgentChart } from './AgentChart';
import { telHref } from '@/lib/contact-links';
import { dashboard, type DashMode, type DashPeriod } from '@/lib/db/dashboard';
import { newCallsCount } from '@/lib/db/calls';
import { teamToday } from '@/lib/db/team-digest';
import { TeamToday } from './TeamToday';
import { weekRace } from '@/lib/db/week-race';
import { Clashes } from './Clashes';
import { myClashes } from '@/lib/db/clashes';
import { Dashboard } from './Dashboard';
import { DashPop } from './DashPop';
import { DigestRow } from './DigestRow';

export const metadata = { title: 'Дашборд' };

const dayName = new Intl.DateTimeFormat('ru-RU', {
  timeZone: TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long',
});

const LEAD_STATUS_RU: Record<string, string> = {
  new: 'новая', in_work: 'в работе', done: 'отработана', spam: 'спам',
};

/**
 * Главная кабинета.
 *
 * Нужна не только для удобства: вход после ссылки из письма ведёт сюда, и
 * без этой страницы он упирался бы в 404.
 */
export default async function CabinetHome({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  // Без указания — как принято у роли: администратору команда, агенту своё.
  const mode: DashMode | null = sp.mode === 'team' || sp.mode === 'mine' ? sp.mode : null;
  const period = (['today', 'yesterday', 'month', 'quarter'] as DashPeriod[]).find((p) => p === sp.period) ?? 'week';

  // Числа — одним запросом, а три списка — параллельно с ними и друг с
  // другом: последовательно это было бы четыре раза по кругу до первой
  // отрисовки.
  const [dash, n, overdueTasks, dueTasks, nodateTasks, taskCounts, leads, recent, callsWaiting, stats, team, race, clashes] = await Promise.all([
    // Дашборд сверху: сколько заработано, что будет и что горит. Режим
    // «Команда» он проверяет сам и молча отдаёт «Мои» не-админу.
    // Сбой дашборда не должен отнимать у агента главную: списки ниже
    // работают и без него. Ошибка уходит в журнал Worker.
    dashboard(mode, period).catch((e) => { console.error('dashboard', e); return null; }),
    cabinetCounters(),
    // В выжимку идут сначала просроченные, потом ближайшие по сроку:
    // список дел разложен по вкладкам, а на главной важна срочность, а не
    // вкладка. Пять строк — больше в выжимку и не помещается.
    myActivities('overdue', 1, 5),
    myActivities('due', 1, 5),
    // Дела без срока — на случай, когда дел со сроком нет вовсе. Без них
    // выжимка печатала один хвост «и ещё 54» и ни одной строки: счётчик
    // берётся из базы и считает ВСЕ незакрытые, а список — только те, у
    // которых назначен срок. Блок обещал пятьдесят четыре дела и не
    // показывал ни одного.
    myActivities('nodate', 1, 5),
    myActivityCounts(),
    // Со страницей: leadFeed теперь отдаёт срез со счётчиком, а не массив.
    leadFeed('new', 1),
    recentActivity(),
    // Плитка «Новые звонки» на дашборде. Сбой телефонии не должен
    // ронять главную: без числа плитка просто не рисуется.
    newCallsCount().catch(() => null),
    // Отказ — обычный исход для не-админа, а не авария: ловим его и просто
    // не показываем блок. Улетевшее исключение показало бы агенту пятисотку
    // на его собственной главной.
    agentMonths(6).catch((): AgentMonths | null => null),
    // Тоже только администратору, и отказ — тоже обычный исход.
    teamToday().catch(() => null),
    // Гонка — украшение: её сбой главную не роняет.
    weekRace().catch((e) => { console.error('гонка недели', e); return null; }),
    myClashes().catch((e) => { console.error('общие клиенты', e); return []; }),
  ]);

  // Сначала просроченное, потом ближайшее по сроку, и только если ни того
  // ни другого нет — записи без срока. Порядок — по срочности, а не по
  // вкладке, из которой запись взята.
  const tasks = [...overdueTasks.rows, ...dueTasks.rows, ...nodateTasks.rows]
    .slice(0, 5);
  // Всего незакрытых — из базы, а не длина выжимки: «и ещё N» должно
  // считать все задачи, включая те, что без срока.
  const tasksTotal = taskCounts.overdue + taskCounts.due + taskCounts.nodate;

  const objects = n?.objects ?? 0;
  const published = n?.published ?? 0;
  const needMandate = n?.need_mandate ?? 0;
  const verbalOld = n?.verbal_old ?? 0;
  const contacts = n?.contacts ?? 0;
  const requirements = n?.requirements ?? 0;
  const openReq = n?.open_requirements ?? 0;
  const matches = n?.matches ?? 0;
  const openDeals = n?.open_deals ?? 0;

  const tasksCard = (
      <section className="card cab-digest">
        <div className="head">
          <h2>Задачи</h2>
          <Link className="key" href="/cabinet/activities">все задачи →</Link>
        </div>
        {tasksTotal === 0 ? (
          <p className="key">
            Незакрытых задач нет. Звонок, показ или задача записывается на
            карточке объекта, потребности или сделки.
          </p>
        ) : (
          <ul className="digest">
            {tasks.map((a) => (
              <DigestRow key={a.id} type={a.entity_type} id={a.entity_id} title={a.entity_title} body={a.body}>
                <span>{KIND_RU[a.kind] ?? a.kind}</span>
                {a.overdue ? <span className="warn">просрочено</span> : null}
                {a.due_at ? <span>срок {when(a.due_at)}</span> : null}
              </DigestRow>
            ))}
          </ul>
        )}
        {tasksTotal > tasks.length ? (
          <p className="key">и ещё {tasksTotal - tasks.length}</p>
        ) : null}
      </section>
  );

  const recentCard = (
      <section className="card cab-digest">
        {/* Ссылки «все задачи» здесь нет намеренно: она уже стоит в списке
            дел выше и вела бы туда же. */}
        <div className="head">
          <h2>Последние действия</h2>
        </div>
        {recent.length === 0 ? (
          <p className="key">
            Закрытых записей пока нет. Здесь появится то, что вы отметили
            выполненным, и заметки.
          </p>
        ) : (
          <ul className="digest">
            {recent.map((a) => (
              <DigestRow key={a.id} type={a.entity_type} id={a.entity_id} title={a.entity_title} body={a.body}>
                <span>{KIND_RU[a.kind] ?? a.kind}</span>
                <span>{a.done ? `выполнено ${when(a.done_at)}` : `записано ${when(a.created_at)}`}</span>
              </DigestRow>
            ))}
          </ul>
        )}
      </section>
  );

  const base = (
    <>
      {/* Плитки — в порядке рабочего дня: что сдаём, кому, за сколько и с
          кем. «Контакты» последние: число красивое, но делать с ним нечего.

          Подборы отдельной плиткой были мёртвым местом — страницы за ними
          нет, щёлкнуть некуда, а соседние четыре открываются. Число не
          пропало: оно ушло в строку потребностей, рядом с тем, к чему
          относится. */}
      {/* data-hue: у каждой плитки свой оттенок числа. Четыре одинаковых
          серых числа подряд приходится читать; четыре цветных — узнаёшь,
          и взгляд идёт сразу к нужному. */}
      <div className="tiles">
        <Link className="tile" href="/cabinet/objects" data-hue="blue">
          <span className="tile-n"><Counter value={objects} /></span>
          <span className="tile-t">объектов</span>
          <span className="key">{published} опубликовано</span>
        </Link>

        <Link className="tile" href="/cabinet/requirements" data-hue="violet">
          <span className="tile-n"><Counter value={requirements} /></span>
          <span className="tile-t">потребностей</span>
          <span className="key">{openReq} в работе · подборов {matches}</span>
        </Link>

        <Link className="tile" href="/cabinet/deals" data-hue="amber">
          <span className="tile-n"><Counter value={openDeals} /></span>
          <span className="tile-t">сделок в работе</span>
          <span className="key">комиссия до закрытия индикативна</span>
        </Link>

        <Link className="tile" href="/cabinet/contacts" data-hue="cyan">
          <span className="tile-n"><Counter value={contacts} /></span>
          <span className="tile-t">контактов</span>
          <span className="key">один человек — одна запись</span>
        </Link>
      </div>

    </>
  );

  /* Пусто — блока нет. */
  const leadsCard = leads.rows.length === 0 ? null : (
      <div className="cab-digest">
        <section className="card">
          <div className="head">
            {/* «По объектам» в заголовке — не украшение: заявки клиентов на
                подбор живут на другой странице, и без уточнения этот блок
                спорит со строкой внимания на дашборде. */}
            <h2>Новые заявки по объектам</h2>
            <Link className="key" href="/cabinet/leads">все →</Link>
          </div>
            <ul className="digest">
              {leads.rows.slice(0, 3).map((l) => (
                <li key={l.id}>
                  <div className="row">
                    <span className="tag" data-lead={l.status}>{LEAD_STATUS_RU[l.status] ?? l.status}</span>
                    <span className="key">{when(l.created_at)}</span>
                  </div>
                  <div className="digest-main">
                    <strong>{l.name}</strong>{' '}
                    {/* Телефон целиком и сразу: сюда дошли только те, кому он
                        положен, — выдача заявок ограничена объектами агента. */}
                    <a href={telHref(l.phone)}>{l.phone}</a>
                    {l.address ? (
                      <>
                        <span className="key"> · </span>
                        <Link href={`/cabinet/objects/${l.object_id}`}>{l.address}</Link>
                      </>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          {leads.total > 3 ? (
            <p className="key">и ещё {leads.total - 3}</p>
          ) : null}
        </section>
      </div>
  );

  const teamBusy = team?.people.filter((p) => p.busy).length ?? 0;

  /* Справки главной — плашками, рядом со справками дашборда. */
  const more = (
    <>
      <DashPop title="Последние действия" hue="steel" icon={<History size={20} />}
        note={recent.length === 0 ? 'записей пока нет' : 'выполненное и заметки'}>
        {recentCard}
      </DashPop>
      <DashPop title="База" hue="blue" icon={<Database size={20} />} wide
        note={`${objects} ${plural(objects, 'объект', 'объекта', 'объектов')}, ${requirements} ${plural(requirements, 'потребность', 'потребности', 'потребностей')}`}>
        <section className="card">
          <div className="head"><h2>База</h2></div>
          {base}
        </section>
      </DashPop>
      {/* Сравнение агентов — только админу, и это не оформление, а правило
          доступа: сделку видят её стороны или админ (isDealParty), и сводка
          по заработку всех разом обошла бы его стороной. Проверку делает
          слой данных; здесь блок просто не запрашивается. */}
      {stats ? (
        <DashPop title="Сравнение агентов" hue="violet" icon={<LineChart size={20} />} wide note="полгода по месяцам">
          <AgentChart
            months={stats.months}
            agents={stats.agents}
            rate={stats.rate}
            skipped={stats.skipped}
          />
        </DashPop>
      ) : null}
    </>
  );

  return (
    <>
      {/* Строки, которые раньше стояли отдельным списком над плитками,
          теперь в блоке «Требует внимания» дашборда: два списка срочного
          на одном экране спорили бы друг с другом. Просроченные задачи и
          заявки без ответа дашборд считает сам. */}
      {dash ? (
        <Dashboard
          d={dash}
          today={dayName.format(new Date())}
          newCalls={callsWaiting}
          clashes={<Clashes rows={clashes} />}
          tasks={tasksCard}
          leads={leadsCard}
          race={race}
          team={team ? (
            <DashPop title="Команда сегодня" hue="green" icon={<Users size={20} />} wide
              note={teamBusy ? `копится у ${teamBusy} из ${team.people.length}` : 'ни у кого не копится'}>
              <TeamToday t={team} />
            </DashPop>
          ) : null}
          more={more}
          extra={[
            // Новых заявок по объектам здесь нет: они целиком стоят рядом
            // карточкой, а просроченные ответы дашборд считает сам.
            ...(needMandate ? [{
              tone: 'warn' as const, href: '/cabinet/objects?state=draft',
              // Публиковать их теперь можно — строка осталась потому, что
              // объект без договора остаётся риском: условия с собственником
              // не записаны, и спорить о комиссии будет нечем.
              text: `${needMandate} ${plural(needMandate, 'объект без договора', 'объекта без договора', 'объектов без договора')}: условия не записаны`,
            }] : []),
            ...(verbalOld ? [{
              tone: 'warn' as const, href: '/cabinet/objects',
              // Работать по устной договорённости — нормально, и объект за это
              // ничего не теряет. Но через месяц это уже не «пока не дошли
              // руки»: либо бумага, либо решение работать без неё сознательно.
              text: `${verbalOld} ${plural(verbalOld, 'договор держится', 'договора держатся', 'договоров держатся')} на устной договорённости дольше месяца`,
            }] : []),
          ]}
        />
      ) : (
        <>
          <h1>Дашборд</h1>
          <p className="error">Сводку сейчас посчитать не удалось. Списки ниже работают.</p>
          <div className="dash">
            <Clashes rows={clashes} />
            {tasksCard}
            {leadsCard}
            <div className="dash-more">{more}</div>
          </div>
        </>
      )}
    </>
  );
}
