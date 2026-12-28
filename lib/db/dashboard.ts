import 'server-only';
import { all, batch, newId, now, one, stmt } from './sql';
import { auditStmt } from './audit';
import { requireAdmin, requireAgent } from './session';
import { usdRate } from './fx';
import { MINOR } from './money';
import { commissionShares, commissionTotal, parseRule } from './commission';
import { Invalid, NotFound } from './errors';
import { plural } from '../plural';
import { contactVisible } from './visibility';
import { OPEN_STAGE_RU } from '../deal-stages';
import { dayDial, type Dial } from '../day-dial';

/**
 * Дашборд кабинета: сколько заработано, что будет, что горит.
 *
 * ДВА РЕЖИМА. «Мои» — только сделки, где агент сторона (listing или
 * closing), и только его доля. «Команда» — все агенты разом, и это ТОЛЬКО
 * админу: та же граница, что у сводки в stats.ts. Сделку видят её
 * стороны (isDealParty), и общая сумма по агентству обошла бы это правило
 * с чёрного хода. Проверка — первой строкой, а не на странице.
 *
 * ДЕНЬГИ В ДОЛЛАРАХ. Сомовые сделки сводятся по текущему курсу, как в
 * stats.ts: истории курсов нет, пересчёт приблизителен. Сделка в сомах
 * при неизвестном курсе пропускается и считается в skipped, чтобы
 * страница могла честно сказать, что сумма неполная.
 *
 * ПРОГНОЗ. Факт плюс доли по открытым сделкам, умноженные на вес этапа.
 * До закрытия комиссия индикативна (инвариант 3), поэтому прогноз — это
 * ориентир, а не обещание, и называется на странице со знаком «≈».
 */

export type DashMode = 'mine' | 'team';
export type DashPeriod = 'week' | 'month' | 'quarter';

/** Вес этапа: насколько вероятно, что сделка на нём дойдёт до денег. */
export const STAGE_WEIGHT: Record<OpenStatus, number> = {
  deposit: 0.3,
  documents: 0.5,
  signing: 0.85,
  settlement: 0.95,
};
type OpenStatus = 'deposit' | 'documents' | 'signing' | 'settlement';

export const STAGE_RU: Record<OpenStatus, string> = OPEN_STAGE_RU;

/** Сколько дней сделка может стоять на этапе, прежде чем это тревога. */
export const STUCK_DAYS = 7;

/** Норматив первого ответа на заявку — час, как в requests.ts. */
const RESPONSE_NORM_MIN = 60;

/** Бишкек живёт в UTC+6 без перехода на летнее время. */
const TZ_MS = 6 * 60 * 60 * 1000;

const MONTH_RU = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн',
  'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];

/**
 * Начало периода, отступив back периодов назад от текущего. Границы —
 * по местному времени: «неделя» начинается в понедельник в полночь по
 * Бишкеку, а не по Гринвичу, иначе сделка, закрытая в понедельник в пять
 * утра, попала бы в прошлую неделю.
 */
export function periodStart(kind: DashPeriod, ref: Date, back = 0): Date {
  const local = new Date(ref.getTime() + TZ_MS);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  let utc: number;
  if (kind === 'month') {
    utc = Date.UTC(y, m - back, 1);
  } else if (kind === 'quarter') {
    utc = Date.UTC(y, Math.floor(m / 3) * 3 - back * 3, 1);
  } else {
    const dow = (local.getUTCDay() + 6) % 7;
    utc = Date.UTC(y, m, local.getUTCDate() - dow - 7 * back);
  }
  return new Date(utc - TZ_MS);
}

/** 'YYYY-MM' месяца, в который попадает момент, по местному времени. */
function monthKey(d: Date): string {
  const l = new Date(d.getTime() + TZ_MS);
  return `${l.getUTCFullYear()}-${String(l.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Шесть периодов от старого к новому: границы и подписи. */
function buckets(kind: DashPeriod, ref: Date, n = 6) {
  const out: Array<{ from: string; to: string; label: string; months: string[] }> = [];
  for (let back = n - 1; back >= 0; back--) {
    const from = periodStart(kind, ref, back);
    const to = periodStart(kind, ref, back - 1);
    const l = new Date(from.getTime() + TZ_MS);
    const label = kind === 'month'
      ? MONTH_RU[l.getUTCMonth()]
      : kind === 'quarter'
        ? `${Math.floor(l.getUTCMonth() / 3) + 1} кв.`
        : `${l.getUTCDate()}.${String(l.getUTCMonth() + 1).padStart(2, '0')}`;
    // Месяцы, которые период накрывает целиком или частью: по ним
    // складывается план. Неделя берёт план своего месяца долей дней.
    const months: string[] = [];
    if (kind === 'quarter') {
      for (let i = 0; i < 3; i++) {
        months.push(monthKey(new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth() + i, 2))));
      }
    } else {
      months.push(monthKey(from));
    }
    out.push({ from: from.toISOString(), to: to.toISOString(), label, months });
  }
  return out;
}

const idxOf = (bs: Array<{ from: string; to: string }>, at: string | null) => {
  if (!at) return -1;
  for (let i = 0; i < bs.length; i++) if (at >= bs[i].from && at < bs[i].to) return i;
  return -1;
};

export type Kpi = {
  id: 'leads' | 'conversion' | 'response' | 'closed';
  label: string;
  /** Значение текущего периода; null — данных нет (а не ноль). */
  value: number | null;
  unit: '' | '%' | 'мин';
  /** Шесть значений для спарклайна, последнее — текущее. */
  series: Array<number | null>;
  /** Изменение к прошлому периоду; null — сравнивать не с чем. */
  delta: number | null;
  /** Меньше — лучше (время ответа). */
  lowerIsBetter: boolean;
};

export type DashDeal = {
  id: string;
  stage: OpenStatus;
  client: string | null;
  address: string;
  /** Доля в долларах: агента в «Моих», общая комиссия в «Команде». */
  share: number | null;
  days: number;
};

export type Dashboard = {
  mode: DashMode;
  period: DashPeriod;
  isAdmin: boolean;
  /** Подпись периода для заголовков: «декабрь», «эта неделя», «4 квартал». */
  periodLabel: string;
  fee: {
    fact: number;
    forecast: number;
    /** null — плана на период нет. */
    plan: number | null;
    skipped: number;
  };
  kpis: Kpi[];
  months: Array<{ label: string; fact: number; forecast: number; plan: number | null; current: boolean }>;
  attention: Array<{ tone: 'bad' | 'warn'; text: string; href: string }>;
  funnel: Array<{ label: string; n: number }>;
  sources: Array<{ label: string; n: number; deals: number | null }>;
  /** Звонки по часам суток за период. whose — чьи они на самом деле. */
  dial: Dial & { whose: 'mine' | 'team' };
  nearest: DashDeal[];
  agents: Array<{ id: string; name: string; fee: number; closed: number; response: number | null }>;
};

type ClosedRow = {
  closed_at: string; la: string; ca: string; ls: number | null; cs: number | null; cur: string;
};

type OpenRow = {
  id: string; status: OpenStatus; la: string; ca: string; created_at: string;
  deal_type: 'rent' | 'sale'; price_minor: number; cur: string;
  commission_rule: string | null; partner_rate: number | null; partner_fee_minor: number | null; final_price_minor: number | null;
  address: string; client: string | null; moved_at: string | null;
};

export async function dashboard(
  wantMode: DashMode = 'mine',
  period: DashPeriod = 'month',
): Promise<Dashboard> {
  const agent = await requireAgent();
  const isAdmin = agent.role === 'admin';
  // «Команда» — только админу. Не отказ, а тихий возврат к «Моим»: ссылку с
  // ?mode=team мог переслать коллега, и агенту незачем видеть ошибку.
  const mode: DashMode = wantMode === 'team' && isAdmin ? 'team' : 'mine';
  if (mode === 'team') await requireAdmin();
  const me = agent.id;
  const team = mode === 'team';

  const ref = new Date();
  const bs = buckets(period, ref);
  const ms = buckets('month', ref);
  const since = bs[0].from < ms[0].from ? bs[0].from : ms[0].from;
  const cur = bs.length - 1;

  // Доля «в мою пользу»: в «Моих» — то, что принадлежит этому агенту
  // (обе доли, если он и listing, и closing), в «Команде» — вся комиссия.
  const shareOf = (la: string, ca: string, ls: number | null, cs: number | null) => {
    if (team) return (ls ?? 0) + (cs ?? 0);
    return (la === me ? ls ?? 0 : 0) + (ca === me ? cs ?? 0 : 0);
  };

  const visible = contactVisible('c', me, isAdmin);
  const party = team ? '' : 'and (d.listing_agent_id = ?2 or d.closing_agent_id = ?2)';
  const partyParams = team ? [] : [me];

  const nowMs = ref.getTime();
  const norm = new Date(nowMs - RESPONSE_NORM_MIN * 60000).toISOString();

  // Всё разом: ни один запрос не нуждается в ответе другого, а каждое
  // ожидание по очереди — ещё одна дорога до базы.
  const [closed, open, targets, leadRows, requestRows, callRows,
         closedNeeds, dealStarts, reqFunnel, usd, late, lateLeads, overdue, people] =
    await Promise.all([
      all<ClosedRow>(
        `select d.closed_at, d.listing_agent_id as la, d.closing_agent_id as ca,
                d.listing_share_minor as ls, d.closing_share_minor as cs, o.currency as cur
           from deals d join objects o on o.id = d.object_id
          where d.status = 'closed' and d.closed_at >= ?1 ${party}`,
        since, ...partyParams,
      ),
      // Когда сделка в последний раз сменила этап — из журнала: отдельной
      // колонки нет, а setDealStatus пишет каждую смену в audit_log.
      all<OpenRow>(
        `select d.id, d.status, d.listing_agent_id as la, d.closing_agent_id as ca,
                d.created_at, o.deal_type, o.price_minor, o.currency as cur,
                m.commission_rule, m.partner_rate, m.partner_fee_minor, d.final_price_minor, o.address,
                -- Имя клиента — по тому же правилу видимости, что в списке
                -- сделок (инвариант 4): участник сделки ещё не владелец контакта.
                case when ${visible.sql} then c.name end as client,
                (select max(a.at) from audit_log a
                  where a.entity_type = 'deals' and a.entity_id = d.id
                    and json_extract(a.diff, '$.status') is not null) as moved_at
           from deals d
           join objects o on o.id = d.object_id
           join mandates m on m.id = d.mandate_id
           left join requirements r on r.id = d.requirement_id
           left join contacts c on c.id = r.contact_id
          where d.status in ('deposit', 'documents', 'signing', 'settlement')
            ${team ? '' : 'and (d.listing_agent_id = ?1 or d.closing_agent_id = ?1)'}`,
        me,
      ),
      all<{ month: string; fee_minor: number }>(
        team
          ? `select month, sum(fee_minor) as fee_minor from agent_targets
              where month >= ?1 group by month`
          : `select month, fee_minor from agent_targets where month >= ?1 and agent_id = ?2`,
        monthKey(new Date(since)), ...partyParams,
      // Таблица планов появляется миграцией 0059, а миграции применяются
      // ПОСЛЕ выкладки кода. В эти секунды запроса ещё не к чему делать, и
      // дашборд показывает «план не задан», а не падает.
      ).catch(() => [] as Array<{ month: string; fee_minor: number }>),
      // Заявка по объекту принадлежит тому, кто отвечает за объект:
      // listing-агенту активного мандата, иначе заведшему. Тот же порядок,
      // что в stats.ts.
      all<{ created_at: string; owner: string | null }>(
        `select l.created_at,
                coalesce((select mn.listing_agent_id from mandates mn
                           where mn.object_id = l.object_id and mn.status = 'active' limit 1),
                         o.created_by_agent_id) as owner
           from leads l join objects o on o.id = l.object_id
          where l.created_at >= ?1 and l.status <> 'spam'`,
        bs[0].from,
      ),
      all<{
        created_at: string; agent_id: string | null; first_response_at: string | null;
        in_deal: number;
      }>(
        `select q.created_at, q.agent_id, q.first_response_at,
                case when rq.status in ('in_deal', 'closed') then 1 else 0 end as in_deal
           from requests q left join requirements rq on rq.id = q.requirement_id
          where q.created_at >= ?1`,
        bs[0].from,
      ),
      all<{ started_at: string; agent_id: string | null; direction: string; answered: number }>(
        `select started_at, agent_id, direction, answered from calls
          where started_at >= ?1 and started_at < ?2`,
        // Только текущий период: прошлые в числах звонков не участвуют, а
        // полгода — это восемь тысяч строк на каждое открытие главной.
        bs[cur].from, bs[cur].to,
      ),
      /* Комиссия из воронки. Сделка отдельной сущностью у агентства не
         прижилась — ноль заведённых при 274 закрытых заявках, — и
         заработок записывают на самой заявке. Считать его здесь надо
         потому же, почему он там записывается: иначе дашборд показывает
         ноль при работающем агентстве.

         Заявки со сделкой исключены: сделка закрывает свою заявку, и
         без этого условия одна и та же комиссия легла бы дважды. */
      all<{ closed_at: string; agent_id: string; fee_minor: number; cur: string }>(
        `select r.closed_at, r.agent_id, r.fee_minor,
                coalesce(r.fee_currency, 'USD') as cur
           from requirements r
          where r.status = 'closed' and r.fee_minor is not null
            and r.closed_at is not null and r.closed_at >= ?1
            and not exists (select 1 from deals d where d.requirement_id = r.id)
            ${team ? '' : 'and r.agent_id = ?2'}`,
        // Та же граница, что у сделок: месяцы графика начинаются раньше
        // периода, и по bs[0] часть месяцев осталась бы пустой.
        since, ...(team ? [] : [me]),
      ),
      all<{ created_at: string }>(
        `select d.created_at from deals d where d.created_at >= ?1 ${party}`,
        bs[0].from, ...partyParams,
      ),
      all<{ status: string; n: number }>(
        `select status, count(*) as n from requirements
          where created_at >= ?1 and created_at < ?2 ${team ? '' : 'and agent_id = ?3'}
          group by status`,
        bs[cur].from, bs[cur].to, ...partyParams,
      ),
      usdRate(),
      // Что требует внимания: без ответа дольше нормы и просроченные дела.
      one<{ n: number }>(
        `select count(*) as n from requests
          where status in ('new', 'in_work') and first_response_at is null and created_at < ?1
            ${team ? '' : 'and (agent_id = ?2 or agent_id is null)'}`,
        norm, ...partyParams,
      ),
      one<{ n: number }>(
        `select count(*) as n from leads l join objects o on o.id = l.object_id
          where l.status = 'new' and l.created_at < ?1
            ${team ? '' : `and ?2 = coalesce((select mn.listing_agent_id from mandates mn
                             where mn.object_id = l.object_id and mn.status = 'active' limit 1),
                           o.created_by_agent_id)`}`,
        norm, ...partyParams,
      ),
      one<{ n: number }>(
        `select count(*) as n from activities
          where kind in ('task', 'showing')
            and done = 0 and due_at is not null and due_at < ?1 ${team ? '' : 'and agent_id = ?2'}`,
        ref.toISOString(), ...partyParams,
      ),
      // Список людей нужен только «Команде».
      team
        ? all<{ id: string; full_name: string | null; email: string | null }>(
          `select id, full_name, email from agents where status = 'approved'
            order by coalesce(full_name, email)`,
        )
        : [],
    ]);

  const rate = usd?.som_per_unit ?? null;
  const toUsd = (minor: number | null, currency: string): number | null => {
    if (minor === null) return null;
    if (currency === 'USD') return minor / MINOR;
    return rate ? minor / MINOR / rate : null;
  };

  // ── Комиссия: факт по периодам и по месяцам ────────────────────────
  let skipped = 0;
  const factBy = bs.map(() => 0);
  const factMonth = ms.map(() => 0);
  const closedBy = bs.map(() => 0);
  for (const d of closed) {
    const usd = toUsd(shareOf(d.la, d.ca, d.ls, d.cs), d.cur);
    const i = idxOf(bs, d.closed_at);
    if (i >= 0) closedBy[i] += 1;
    if (usd === null) { skipped += 1; continue; }
    if (i >= 0) factBy[i] += usd;
    const j = idxOf(ms, d.closed_at);
    if (j >= 0) factMonth[j] += usd;
  }

  /* Комиссии из воронки — в те же корзины, что и доли сделок. Это один
     и тот же заработок, просто записанный там, где агентство работает;
     разводить их по разным числам значило бы показывать два факта и
     заставлять складывать в уме.

     Валюта у комиссии своя: в работе и сомы, и доллары. Нет курса —
     заявка считается пропущенной, как и сделка в такой же валюте: лучше
     честный недосчёт с пометкой, чем сумма, собранная по выдуманному
     курсу. */
  for (const r of closedNeeds) {
    const usd = toUsd(r.fee_minor, r.cur);
    const i = idxOf(bs, r.closed_at);
    if (i >= 0) closedBy[i] += 1;
    if (usd === null) { skipped += 1; continue; }
    if (i >= 0) factBy[i] += usd;
    const j = idxOf(ms, r.closed_at);
    if (j >= 0) factMonth[j] += usd;
  }

  // ── Прогноз: открытые сделки × вес этапа ───────────────────────────
  const openDeals: Array<DashDeal & { weighted: number }> = open.map((d) => {
    const price = d.final_price_minor ?? d.price_minor;
    const total = commissionTotal(d.deal_type, price, parseRule(d.commission_rule));
    const sh = commissionShares(total, { priceMinor: price, rate: d.partner_rate, fee: d.partner_fee_minor });
    const usd = toUsd(shareOf(d.la, d.ca, sh.listing, sh.closing), d.cur);
    const moved = Date.parse(d.moved_at ?? d.created_at);
    return {
      id: d.id,
      stage: d.status,
      client: d.client,
      address: d.address,
      share: usd === null ? null : Math.round(usd),
      days: Math.max(0, Math.floor((nowMs - moved) / 86_400_000)),
      weighted: (usd ?? 0) * STAGE_WEIGHT[d.status],
    };
  });
  const pipeline = openDeals.reduce((s, d) => s + d.weighted, 0);

  const planByMonth = new Map(targets.map((t) => [t.month, t.fee_minor / MINOR]));
  const planFor = (months: string[], from: string, to: string): number | null => {
    const got = months.filter((m) => planByMonth.has(m));
    if (!got.length) return null;
    let sum = got.reduce((s, m) => s + (planByMonth.get(m) ?? 0), 0);
    if (period === 'week') {
      // Неделя берёт долю месячного плана по числу дней.
      const l = new Date(Date.parse(from) + TZ_MS);
      const days = new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth() + 1, 0)).getUTCDate();
      sum = sum * ((Date.parse(to) - Date.parse(from)) / 86_400_000) / days;
    }
    return Math.round(sum);
  };

  const fact = Math.round(factBy[cur]);
  const fee = {
    fact,
    forecast: Math.round(factBy[cur] + pipeline),
    plan: planFor(bs[cur].months, bs[cur].from, bs[cur].to),
    skipped,
  };

  const curMonth = ms.length - 1;
  const months = ms.map((b, i) => ({
    label: b.label,
    fact: Math.round(factMonth[i]),
    forecast: i === curMonth ? Math.round(pipeline) : 0,
    plan: planByMonth.has(b.months[0]) ? Math.round(planByMonth.get(b.months[0]) ?? 0) : null,
    current: i === curMonth,
  }));

  // ── Входящие: заявки по объектам, заявки на подбор, звонки ─────────
  const mineLead = (owner: string | null) => team || owner === me;
  const leadsBy = bs.map(() => 0);
  for (const l of leadRows) {
    if (!mineLead(l.owner)) continue;
    const i = idxOf(bs, l.created_at); if (i >= 0) leadsBy[i] += 1;
  }
  const respSum = bs.map(() => 0);
  const respN = bs.map(() => 0);
  let reqCur = 0; let reqDeals = 0;
  for (const q of requestRows) {
    // Свободная заявка ничья: в «Моих» считается только взятая этим агентом.
    if (!team && q.agent_id !== me) continue;
    const i = idxOf(bs, q.created_at);
    if (i < 0) continue;
    leadsBy[i] += 1;
    if (i === cur) { reqCur += 1; reqDeals += q.in_deal; }
    if (q.first_response_at) {
      respSum[i] += Math.max(0, (Date.parse(q.first_response_at) - Date.parse(q.created_at)) / 60000);
      respN[i] += 1;
    }
  }
  let callsCur = 0;
  for (const c of callRows) {
    if (c.direction !== 'in') continue;
    if (!team && c.agent_id !== me) continue;
    if (idxOf(bs, c.started_at) === cur) callsCur += 1;
  }

  /* Круг суток — звонки текущего периода по часам.
     Администратор сам трубку может не брать: у него в «Моих» круг был бы
     пустым всегда. Тогда показываем команду и говорим об этом на
     карточке. Только администратору: агенту чужие звонки не видны. */
  const nowCalls = callRows.filter((c) => idxOf(bs, c.started_at) === cur);
  const myCalls = nowCalls.filter((c) => c.agent_id === me);
  const dialTeam = team || (isAdmin && myCalls.length === 0);
  const dial = {
    ...dayDial(dialTeam ? nowCalls : myCalls),
    whose: dialTeam ? 'team' as const : 'mine' as const,
  };
  const startsBy = bs.map(() => 0);
  for (const d of dealStarts) { const i = idxOf(bs, d.created_at); if (i >= 0) startsBy[i] += 1; }

  const conv = bs.map((_, i) => (leadsBy[i] ? Math.round((startsBy[i] / leadsBy[i]) * 100) : null));
  const resp = bs.map((_, i) => (respN[i] ? Math.round(respSum[i] / respN[i]) : null));
  const delta = (s: Array<number | null>) =>
    s[cur] === null || s[cur - 1] === null ? null : (s[cur] as number) - (s[cur - 1] as number);

  const kpis: Kpi[] = [
    { id: 'leads', label: 'Новые лиды', value: leadsBy[cur], unit: '', series: leadsBy,
      delta: leadsBy[cur] - leadsBy[cur - 1], lowerIsBetter: false },
    { id: 'conversion', label: 'Конверсия лид → сделка', value: conv[cur], unit: '%', series: conv,
      delta: delta(conv), lowerIsBetter: false },
    { id: 'response', label: 'Ответ на заявку в среднем', value: resp[cur], unit: 'мин', series: resp,
      delta: delta(resp), lowerIsBetter: true },
    { id: 'closed', label: 'Закрыто сделок', value: closedBy[cur], unit: '', series: closedBy,
      delta: closedBy[cur] - closedBy[cur - 1], lowerIsBetter: false },
  ];

  // ── Воронка потребностей текущего периода ──────────────────────────
  const fc = new Map(reqFunnel.map((r) => [r.status, r.n]));
  const at = (...s: string[]) => s.reduce((a, k) => a + (fc.get(k) ?? 0), 0);
  const funnel = [
    { label: 'Потребности', n: at('new', 'qualified', 'in_showings', 'in_deal', 'closed', 'lost') },
    { label: 'Квалифицированы', n: at('qualified', 'in_showings', 'in_deal', 'closed') },
    { label: 'Показы', n: at('in_showings', 'in_deal', 'closed') },
    { label: 'Сделка', n: at('in_deal', 'closed') },
    { label: 'Закрыты', n: at('closed') },
  ];

  const leadsCur = leadRows.filter((l) => mineLead(l.owner) && idxOf(bs, l.created_at) === cur).length;
  const sources = [
    { label: 'Заявки с сайта на подбор', n: reqCur, deals: reqDeals },
    { label: 'Заявки по объектам', n: leadsCur, deals: null },
    { label: 'Входящие звонки', n: callsCur, deals: null },
  ];

  // ── Что требует внимания ───────────────────────────────────────────
  const attention: Dashboard['attention'] = [];
  if (late?.n) {
    // «Заявка» в кабинете — два разных потока: с сайта на подбор (requests,
    // страница «Заявки клиентов») и с карточки объекта (leads, страница
    // «Заявки по объектам»). Без уточнения строка внимания и дайджест ниже
    // читаются как противоречие: «9 ждут ответа» и «неразобранных нет».
    attention.push({ tone: 'bad', href: '/cabinet/requests',
      text: `${late.n} ${plural(late.n, 'заявка клиента ждёт', 'заявки клиентов ждут', 'заявок клиентов ждут')} ответа дольше часа` });
  }
  if (lateLeads?.n) {
    attention.push({ tone: 'bad', href: '/cabinet/leads',
      text: `${lateLeads.n} ${plural(lateLeads.n, 'заявка по объекту ждёт', 'заявки по объектам ждут', 'заявок по объектам ждут')} ответа дольше часа` });
  }
  if (overdue?.n) {
    // Число команды обещает задачи команды: ссылка ведёт в список всех.
    attention.push({ tone: 'bad', href: team ? '/cabinet/activities?src=all' : '/cabinet/activities',
      text: `${overdue.n} ${plural(overdue.n, 'задача просрочена', 'задачи просрочены', 'задач просрочено')}` });
  }
  const stuck = openDeals.filter((d) => d.days >= STUCK_DAYS).sort((a, b) => b.days - a.days);
  for (const d of stuck.slice(0, 3)) {
    attention.push({ tone: 'warn', href: `/cabinet/deals/${d.id}`,
      text: `${d.client ?? d.address}: ${d.days} ${plural(d.days, 'день', 'дня', 'дней')} без движения, этап «${STAGE_RU[d.stage]}»` });
  }

  // ── Нижний ряд: ближайшие к закрытию или агенты ────────────────────
  const nearest = openDeals
    .slice()
    .sort((a, b) => STAGE_WEIGHT[b.stage] - STAGE_WEIGHT[a.stage] || (b.share ?? 0) - (a.share ?? 0))
    .slice(0, 4)
    .map(({ weighted: _w, ...d }) => d);

  let agents: Dashboard['agents'] = [];
  if (team) {
    agents = people.map((p) => {
      let feeSum = 0; let n = 0;
      for (const d of closed) {
        if (idxOf(bs, d.closed_at) !== cur) continue;
        const own = (d.la === p.id ? d.ls ?? 0 : 0) + (d.ca === p.id ? d.cs ?? 0 : 0);
        if (!own) continue;
        n += 1;
        feeSum += toUsd(own, d.cur) ?? 0;
      }
      // И комиссии с заявок этого агента — тем же счётом.
      for (const r of closedNeeds) {
        if (r.agent_id !== p.id || idxOf(bs, r.closed_at) !== cur) continue;
        n += 1;
        feeSum += toUsd(r.fee_minor, r.cur) ?? 0;
      }

      let rs = 0; let rn = 0;
      for (const q of requestRows) {
        if (q.agent_id !== p.id || !q.first_response_at || idxOf(bs, q.created_at) !== cur) continue;
        rs += (Date.parse(q.first_response_at) - Date.parse(q.created_at)) / 60000; rn += 1;
      }
      return {
        id: p.id, name: p.full_name?.trim() || p.email || 'Без имени',
        fee: Math.round(feeSum), closed: n, response: rn ? Math.round(rs / rn) : null,
      };
    }).sort((a, b) => b.fee - a.fee || b.closed - a.closed);

    for (const a of agents) {
      if (a.response !== null && a.response > RESPONSE_NORM_MIN) {
        attention.push({ tone: 'warn', href: '/cabinet/admin/agents',
          text: `${a.name} отвечает на заявки в среднем за ${a.response} мин` });
      }
    }
  }

  const l = new Date(Date.parse(bs[cur].from) + TZ_MS);
  const MONTH_FULL = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль',
    'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
  const periodLabel = period === 'week' ? 'эта неделя'
    : period === 'month' ? MONTH_FULL[l.getUTCMonth()]
    : `${Math.floor(l.getUTCMonth() / 3) + 1} квартал`;

  return {
    mode, period, isAdmin, periodLabel, fee, kpis, months,
    attention: attention.slice(0, 6), funnel, sources, dial, nearest, agents,
  };
}


// ── План по комиссии ───────────────────────────────────────────────────

/** Планы всех одобренных агентов на месяц — для формы админа. */
export async function monthTargets(month: string): Promise<Array<{
  agent_id: string; name: string; fee: number | null;
}>> {
  await requireAdmin();
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Invalid('Месяц указан неверно');
  const rows = await all<{ id: string; full_name: string | null; email: string | null; fee_minor: number | null }>(
    `select a.id, a.full_name, a.email, t.fee_minor
       from agents a left join agent_targets t on t.agent_id = a.id and t.month = ?1
      where a.status = 'approved'
      order by coalesce(a.full_name, a.email)`,
    month,
  );
  return rows.map((r) => ({
    agent_id: r.id,
    name: r.full_name?.trim() || r.email || 'Без имени',
    fee: r.fee_minor === null ? null : r.fee_minor / MINOR,
  }));
}

/**
 * Задать план агенту на месяц. Пустое значение снимает план: «нет плана»
 * и «план ноль» — разные вещи, и дашборд показывает их по-разному.
 */
export async function setTarget(agentId: string, month: string, usd: number | null): Promise<void> {
  const admin = await requireAdmin();
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Invalid('Месяц указан неверно');
  if (usd !== null && (!Number.isFinite(usd) || usd < 0 || usd > 10_000_000)) {
    throw new Invalid('План — сумма в долларах, не меньше нуля');
  }
  const who = await one<{ id: string }>(`select id from agents where id = ?1`, agentId);
  if (!who) throw new NotFound('Агент не найден');

  const before = await one<{ fee_minor: number }>(
    `select fee_minor from agent_targets where agent_id = ?1 and month = ?2`, agentId, month);
  const at = now();
  const minor = usd === null ? null : Math.round(usd * MINOR);

  await batch([
    minor === null
      ? stmt(`delete from agent_targets where agent_id = ?1 and month = ?2`, agentId, month)
      : stmt(
        `insert into agent_targets (id, agent_id, month, fee_minor, created_at, updated_at)
         values (?1, ?2, ?3, ?4, ?5, ?5)
         on conflict (agent_id, month) do update set fee_minor = excluded.fee_minor,
                                                     updated_at = excluded.updated_at`,
        newId(), agentId, month, minor, at),
    auditStmt('agent_targets', `${agentId}:${month}`, 'update', admin.id,
      { fee_minor: { from: before?.fee_minor ?? null, to: minor } }),
  ]);
}
