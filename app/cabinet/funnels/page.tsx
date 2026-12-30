import Link from 'next/link';
import {
  requirementList, requirementStageCounts, supplyList, supplyStageCounts,
  type RequirementListItem, type SupplyListItem,
} from '@/lib/db/cabinet';
import { Board } from './Board';
import { NewCalls } from './NewCalls';
import { AsideCalls } from './AsideCalls';
import { Clashes } from '../Clashes';
import { myClashes, type ClashNotice } from '@/lib/db/clashes';
import {
  asideCalls, asideCallsCount, newCallAgents, newCalls, newCallsCount,
  type AsideCallRow, type NewCallRow,
} from '@/lib/db/calls';
import { SupplyBoard } from './SupplyBoard';
import { TabStrip } from './TabStrip';
import { BoardMemory } from './BoardMemory';
import { DEMAND_STAGES, KIND_FILTER, kindsOf } from '@/lib/request-labels';
import { parseFilters } from '@/lib/list-params';
import { approvedColleagues } from '@/lib/db/agents';
import { currentAgent } from '@/lib/db/session';

export const metadata = { title: 'Воронки' };

const BASE = '/cabinet/funnels';

/**
 * Четыре воронки — те же, по которым работа идёт на деле.
 *
 * Спрос и предложение разведены не ради симметрии: это разные стороны
 * рынка и разная работа. В спросе ведут клиента до подбора, в
 * предложении — собственника до договора. Смешанная доска заставляла бы
 * каждый раз отделять одно от другого глазами.
 *
 * Порядок повторяет привычный по Битриксу: снять, сдать, купить, продать.
 */
const FUNNELS = [
  { key: 'rent_in', label: 'Снять в аренду', side: 'demand', deal: 'rent' },
  { key: 'rent_out', label: 'Сдать в аренду', side: 'supply', deal: 'rent' },
  { key: 'buy', label: 'Покупка', side: 'demand', deal: 'sale' },
  { key: 'sell', label: 'Продажа', side: 'supply', deal: 'sale' },
] as const;

/**
 * Пятая вкладка — то, что ещё не стало ни спросом, ни предложением.
 *
 * Звонок с незнакомого номера не воронка и не этап: по нему неизвестно
 * даже, клиент это или собственник. Он стоит ПЕРЕД четырьмя воронками,
 * потому что из него они и начинаются — агент разбирает звонок и тем
 * самым заводит заявку или собственника.
 */
const CALLS_TAB = 'calls';

type FunnelKey = (typeof FUNNELS)[number]['key'];

/** Доска держит этапы целиком, поэтому берёт больше одной страницы. */
const BOARD_SIZE = 200;

/**
 * Сколько карточек в одной колонке спроса.
 *
 * Колонки грузятся по отдельности, а не общим списком в 200 строк: пока
 * все заявки стояли в «Новой», разницы не было, а когда они разошлись по
 * семи этапам, общий предел обрезал бы колонки неравномерно — полная
 * «Новая» и пустая «КП отправлено» при сотнях заявок в ней. Полный счёт
 * колонки — в её заголовке.
 */
const PER_COLUMN = 60;

/** Этапы вне доски: у каждой стороны свои. */
const DONE = {
  demand: [['closed', 'закрыто'], ['lost', 'потеряно']],
  supply: [['done', 'сдано или продано'], ['lost', 'потеряно']],
} as const;

const sum = (c: Record<string, number>) =>
  Object.values(c).reduce((a, b) => a + b, 0);

export default async function Funnels({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const asked = typeof sp.f === 'string' ? sp.f : null;
  const onCalls = asked === CALLS_TAB;
  /* Воронка по умолчанию — первая, но только когда спрашивают воронку.
     На вкладке звонков ни одна воронка не выбрана: откат на первую
     подсвечивал в шапке сразу две вкладки. */
  const current = FUNNELS.find((f) => f.key === asked) ?? FUNNELS[0];
  const q = (typeof sp.q === 'string' ? sp.q : '').trim();
  /* Отбор по полям — те же параметры адреса, что в списках потребностей и
     объектов (bmin, bmax, cur, amin, amax, rooms, kind), чтобы ссылку с
     доски можно было открыть списком и наоборот. Бюджет спроса и цена
     предложения — одни и те же поля: и то и другое «сколько денег». */
  const f = parseFilters(sp);
  const agentId = typeof sp.agent === 'string' && sp.agent ? sp.agent : null;
  // Отбор звонков живёт в адресе, как и всё остальное: вкладку с
  // «исходящими Кайрата» пересылают коллеге и открывают из закладки.
  const callDir = sp.cdir === 'in' || sp.cdir === 'out' ? sp.cdir : null;
  // Отложенные «не по делу» — вид той же вкладки, а не отдельная страница.
  const onAside = onCalls && sp.cview === 'aside';
  const callAgent = typeof sp.cagent === 'string' && sp.cagent ? sp.cagent : null;
  const callsHref = (next: { dir?: 'in' | 'out' | null; agent?: string | null }) => {
    const p = new URLSearchParams({ f: CALLS_TAB });
    const dir = next.dir === undefined ? callDir : next.dir;
    const who = next.agent === undefined ? callAgent : next.agent;
    if (dir) p.set('cdir', dir);
    if (who) p.set('cagent', who);
    return `${BASE}?${p.toString()}`;
  };

  const kinds = kindsOf(f.kind);
  const filtered = Boolean(q || f.kind || f.budgetFrom != null || f.budgetTo != null
    || f.areaFrom != null || f.areaTo != null || f.rooms != null || agentId);
  // Админ двигает карточки коллег: так разрешает слой доступа, и доска
  // не должна быть строже него.
  const me = await currentAgent();
  const isAdmin = me?.role === 'admin';
  const colleagues = await approvedColleagues().catch(() => []);

  let demandRows: RequirementListItem[] = [];
  let supplyRows: SupplyListItem[] = [];
  let total = 0;
  let truncated = false;
  let counts: Record<string, number> = {};
  let tallies: Record<FunnelKey, number> = {
    rent_in: 0, rent_out: 0, buy: 0, sell: 0,
  };
  let error: string | null = null;
  let calls: NewCallRow[] = [];
  let callsWaiting = 0;
  let aside: AsideCallRow[] = [];
  let asideTotal = 0;
  let callAgents: { id: string; name: string; n: number }[] = [];
  let clashes: ClashNotice[] = [];

  // Счётчик новых звонков считается всегда, как и подписи воронок:
  // вкладка, в которую не заходили, обязана сказать, сколько в ней
  // работы. Сбой не роняет доску — воронки важнее колонки разбора.
  try {
    callsWaiting = await newCallsCount();
    if (onCalls) {
      [calls, callAgents, aside, asideTotal, clashes] = await Promise.all([
        onAside ? [] : newCalls(100, { agentId: callAgent, direction: callDir }),
        // Список агентов — БЕЗ учёта выбранного агента, иначе выбранный
        // остался бы в фильтре один и переключиться было бы некуда.
        newCallAgents(),
        onAside ? asideCalls() : [],
        asideCallsCount(),
        myClashes().catch(() => []),
      ]);
    }
  } catch {
    callsWaiting = 0;
  }

  try {
    /* КОЛОНКИ СПРОСА: рабочие этапы, «в сделке» и два завершённых.
       Завершённых на доске раньше не было — считалось, что доска
       показывает работу. Но агент приходит на воронку в том числе
       посмотреть, чем кончилось: без этих колонок успешные и провальные
       сделки были двумя числами внизу, и какие именно — не видно.
       Колонки читаются сверху вниз от свежего, по 60 в каждой. */
    const DEMAND_COLUMNS = [
      ...DEMAND_STAGES[current.deal].map((s) => ({ key: s.key, stages: [s.key] })),
      { key: 'in_deal', stages: ['in_deal'] },
      { key: 'closed', stages: ['closed'] },
      // Провал записан тремя этапами, а колонка одна.
      { key: 'lost', stages: ['lost', 'self_found', 'refused'] },
    ];

    // Подписи вкладок считаются всегда: воронка, в которую не заходили,
    // обязана сказать, сколько в ней работы, иначе её не откроют.
    const [tabs, board] = await Promise.all([
      Promise.all(FUNNELS.map((f) => (f.side === 'demand'
        ? requirementStageCounts(f.deal)
        : supplyStageCounts(f.deal)))),
      onCalls ? Promise.resolve([]) : current.side === 'demand'
        ? Promise.all(DEMAND_COLUMNS.map((col) => requirementList({
          deal: current.deal,
          stage: col.stages.length === 1 ? col.stages[0] : null,
          stages: col.stages.length > 1 ? col.stages : null,
          perPage: col.stages.length === 1 ? PER_COLUMN : PER_COLUMN,
          q,
          kinds, budgetFrom: f.budgetFrom, budgetTo: f.budgetTo, cur: f.cur,
          areaFrom: f.areaFrom, areaTo: f.areaTo, rooms: f.rooms, agentId,
        })))
        : supplyList(current.deal, BOARD_SIZE, q, {
          kinds, priceFrom: f.budgetFrom, priceTo: f.budgetTo, cur: f.cur,
          areaFrom: f.areaFrom, areaTo: f.areaTo, rooms: f.rooms, agentId,
        }),
    ]);

    FUNNELS.forEach((f, i) => { tallies[f.key] = sum(tabs[i]); });
    counts = tabs[FUNNELS.indexOf(current)];

    if (onCalls) {
      // Колонка разбора живёт своей жизнью: ни этапов, ни отбора.
    } else if (current.side === 'demand') {
      const pages = board as Array<Awaited<ReturnType<typeof requirementList>>>;
      /* Складывать «нашли сами» и «отказ» в провал здесь больше не надо:
         их сводит само выражение колонки (DEMAND_STAGE), и счётчики
         приходят уже слитыми. Сложение осталось бы прибавлением нуля и
         обещало бы разделение, которого нет. */
      demandRows = pages.flatMap((pg) => pg.rows);
      total = pages.reduce((a, pg) => a + pg.total, 0);
      truncated = pages.some((pg) => pg.total > pg.rows.length);
      // При отборе заголовок колонки говорит, сколько НАЙДЕНО в этапе, а не
      // сколько в нём всего: иначе «Новая 125» над тремя карточками.
      if (filtered) {
        counts = {
          ...counts,
          ...Object.fromEntries(DEMAND_COLUMNS.map((c, i) => [c.key, pages[i].total])),
        };
      }
    } else {
      supplyRows = board as SupplyListItem[];
      total = supplyRows.length;
      if (filtered) {
        const found: Record<string, number> = {};
        for (const r of supplyRows) found[r.stage] = (found[r.stage] ?? 0) + 1;
        counts = { ...counts, ...found };
      }
    }
  } catch (e) {
    error = e instanceof Error ? e.message : 'Не удалось загрузить воронки.';
  }

  // Доска целиком, со вкладкой и отбором: на неё вернёт крестик карточки.
  const here = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) =>
    [v].flat().filter((x): x is string => Boolean(x)).map((x) => [k, x]))).toString();

  const more = current.side === 'demand'
    ? '/cabinet/requirements'
    : '/cabinet/objects';

  return (
    <>
      <BoardMemory href={here ? `${BASE}?${here}` : BASE} />
      {/* Заголовок и фильтры — в одной строке: на доске каждая строка
          шапки отнимается у карточек. Раскрытые фильтры переносятся на
          свою строку целиком, иначе форма не помещается рядом с
          заголовком. */}
      <div className="boardtop">
        <h1>Воронки</h1>

      {/* ПОИСК ПО ДОСКЕ. Карточек на доске сотни, и до сих пор нужную
          искали глазами по колонкам: доска не умела искать вовсе.
          Ищет по тому же, по чему списки, — адрес и текст заявки, имя
          и номер клиента или собственника, — и по тому же предикату
          видимости: чужого клиента по номеру не найти и здесь.

          Форма несёт воронку скрытым полем: иначе поиск с вкладки
          «Продажа» выбрасывал бы на первую вкладку. */}
      {/* Фильтры убраны под щелчок. Развёрнутая форма занимала четверть
          экрана на доске, где смотрят карточки, а не фильтруют: из-за неё
          в колонке помещалось две-три карточки. Когда фильтр применён,
          форма открыта — иначе было бы непонятно, почему на доске пусто. */}
      {onCalls ? null : (
      <details className="boardfilters" open={filtered}>
      <summary>
        Поиск и фильтры{filtered ? <span className="key"> · применены</span> : null}
      </summary>
      <form className="filters" method="get">
        <input type="hidden" name="f" value={current.key} />
        <label className="fld">
          <span>Поиск по доске</span>
          <input
            name="q"
            type="search"
            placeholder="адрес, имя, 0555…"
            defaultValue={q}
          />
        </label>
        {/* Числа — своими полями, как в списках: «600» в строке поиска не
            отличить от площади и номера дома. У спроса это бюджет клиента,
            у предложения — цена объекта. */}
        <label className="fld">
          <span>{current.side === 'demand' ? 'Бюджет от' : 'Цена от'}</span>
          <input name="bmin" type="number" min="0" step="any" defaultValue={f.budgetFrom ?? ''} />
        </label>
        <label className="fld">
          <span>до</span>
          <input name="bmax" type="number" min="0" step="any" defaultValue={f.budgetTo ?? ''} />
        </label>
        <label className="fld">
          <span>Валюта</span>
          <select name="cur" defaultValue={f.cur}>
            <option value="KGS">сом</option>
            <option value="USD">$</option>
          </select>
        </label>
        <label className="fld">
          <span>Площадь от, м²</span>
          <input name="amin" type="number" min="0" step="any" defaultValue={f.areaFrom ?? ''} />
        </label>
        <label className="fld">
          <span>до, м²</span>
          <input name="amax" type="number" min="0" step="any" defaultValue={f.areaTo ?? ''} />
        </label>
        <label className="fld">
          <span>Комнат</span>
          <input name="rooms" type="number" min="0" step="1" defaultValue={f.rooms ?? ''} />
        </label>
        <label className="fld">
          <span>Тип недвижимости</span>
          <select name="kind" defaultValue={f.kind ?? ''}>
            <option value="">любой</option>
            {KIND_FILTER.map((k) => (
              <option key={k.key} value={k.key}>{k.label}</option>
            ))}
          </select>
        </label>
        <label className="fld">
          <span>Ведёт</span>
          <select name="agent" defaultValue={agentId ?? ''}>
            <option value="">все</option>
            {me ? <option value={me.id}>я</option> : null}
            {colleagues.map((a) => (
              <option key={a.id} value={a.id}>{a.full_name}</option>
            ))}
          </select>
        </label>
        <button type="submit">Найти</button>
        {filtered ? (
          <a className="btn ghostlink" href={`/cabinet/funnels?f=${current.key}`}>
            Сбросить
          </a>
        ) : null}
      </form>
      </details>
      )}
      </div>

      {/* Чем спрос отличается от предложения, говорят сами вкладки —
          «Снять» и «Сдать». Здесь остаётся только то, чего по вкладкам
          не видно: карточку можно тащить. */}
      <p className="sub">Перетащите карточку или нажмите кнопку на ней.</p>

      {!onCalls && filtered ? (
        <p className="sub">
          Найдено {total}. В колонках — сколько найдено в этапе; на вкладках —
          вся воронка.
        </p>
      ) : null}

      <TabStrip active={onCalls ? CALLS_TAB : current.key}>
        <Link
          href={`${BASE}?f=${CALLS_TAB}`}
          className="tab"
          aria-current={onCalls ? 'page' : undefined}
        >
          Новые звонки <span className="key">{callsWaiting}</span>
        </Link>
        {FUNNELS.map((f) => (
          <Link
            key={f.key}
            href={f.key === FUNNELS[0].key ? BASE : `${BASE}?f=${f.key}`}
            className="tab"
            aria-current={!onCalls && current.key === f.key ? 'page' : undefined}
          >
            {f.label} <span className="key">{tallies[f.key]}</span>
          </Link>
        ))}
      </TabStrip>

      {error ? <p className="error">{error}</p> : null}

      {!error && !onCalls && (current.side === 'demand' ? truncated : total >= BOARD_SIZE) ? (
        <p className="sub">
          {current.side === 'demand'
            ? `В колонке показаны первые ${PER_COLUMN}, полный счёт — в заголовке. Остальные — в разделе `
            : `На доске первые ${BOARD_SIZE}. Остальные — в разделе `}
          <Link href={more}>{current.side === 'demand' ? 'Потребности' : 'Объекты'}</Link>.
        </p>
      ) : null}

      {onCalls ? (
        <>
          <Clashes rows={clashes} />
          {onAside ? (
            <p className="sub">
              Номера, которые отметили «не по делу». Послушайте запись: если это
              клиент или собственник, верните номер в новые звонки. Позвонит
              снова — вернётся сам.
            </p>
          ) : (
          <p className="sub">
            Звонки на ваш номер с тех, кого ещё нет ни у одного контакта.
            «Снять» и «Купить» заводят заявку клиента, «Сдать» и «Продать» —
            собственника и форму объекта. Чужие звонки сюда не попадают:
            клиент остаётся у того, кто с ним говорил.
          </p>
          )}
          {/* ФИЛЬТРЫ — ссылками, со счётчиками. Направление и «чей
              звонок» — два вопроса, которые задают каждый раз: «кто мне
              звонил, пока меня не было» и «кому я не дозвонился».
              Выбор, ведущий в пустоту, не предлагается: агента без
              неразобранных звонков в списке нет вовсе. */}
          <div className="callfilters">
            <span className="views">
              <Link className={callDir || onAside ? 'view' : 'view on'} href={callsHref({ dir: null })}>
                Все
              </Link>
              <Link className={callDir === 'in' ? 'view on' : 'view'}
                    href={callsHref({ dir: 'in' })}>Входящие</Link>
              <Link className={callDir === 'out' ? 'view on' : 'view'}
                    href={callsHref({ dir: 'out' })}>Исходящие</Link>
              <Link className={onAside ? 'view on' : 'view'}
                    href={`${BASE}?f=${CALLS_TAB}&cview=aside`}>
                Не по делу <b className="mono">{asideTotal}</b>
              </Link>
            </span>

            {!onAside && callAgents.length > 1 ? (
              <span className="zonerow">
                <Link className="zone" aria-current={!callAgent ? 'true' : undefined}
                      href={callsHref({ agent: null })}>
                  Все агенты <b className="mono">{callsWaiting}</b>
                </Link>
                {callAgents.map((a) => (
                  <Link key={a.id ?? 'none'} className="zone"
                        aria-current={callAgent === a.id ? 'true' : undefined}
                        href={callsHref({ agent: a.id })}>
                    {a.name} <b className="mono">{a.n}</b>
                  </Link>
                ))}
              </span>
            ) : null}
          </div>

          {onAside ? <AsideCalls rows={aside} /> : <NewCalls rows={calls} />}
        </>
      ) : current.side === 'demand'
        ? <Board rows={demandRows} isAdmin={isAdmin} deal={current.deal} counts={counts} />
        : <SupplyBoard rows={supplyRows} isAdmin={isAdmin} />}

      {/* У спроса завершённые этапы теперь стоят колонками и считаются в
          их заголовках — вторая строка с теми же числами внизу только
          заставляла бы сверять, почему они расходятся. У предложения
          колонок нет, и строка остаётся единственным словом об исходах. */}
      {onCalls || current.side === 'demand' ? null : (
      <p className="sub">
        {DONE[current.side].map(([key, label], i) => (
          <span key={key}>
            {i ? ' · ' : null}
            {label}: {counts[key] ?? 0}
          </span>
        ))}
      </p>
      )}
    </>
  );
}
