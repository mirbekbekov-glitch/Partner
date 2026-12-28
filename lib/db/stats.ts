import 'server-only';
import { all } from './sql';
import { requireAdmin } from './session';
import { usdRate } from './fx';
import { MINOR } from './money';

/** Показатели, по которым сравниваются агенты. */
export type StatMetric = 'fee' | 'objects' | 'tasks' | 'leads';

export type AgentSeries = {
  id: string;
  name: string;
  /** По одному числу на месяц из months, в том же порядке. */
  fee: number[];
  objects: number[];
  tasks: number[];
  leads: number[];
};

export type AgentMonths = {
  /** Месяцы от старого к новому, 'YYYY-MM'. */
  months: string[];
  agents: AgentSeries[];
  /** Курс, по которому сомовые комиссии сведены к долларам. */
  rate: number | null;
  /** Сколько закрытых сделок пришлось пропустить: валюта не доллары, а курса нет. */
  skipped: number;
};

/** 'YYYY-MM' за n месяцев по текущий включительно. */
function monthKeys(span: number): string[] {
  const now = new Date();
  const out: string[] = [];
  for (let i = span - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

/**
 * Сравнение агентов по месяцам.
 *
 * ТОЛЬКО АДМИНУ, и проверка стоит первой строкой. Это не осторожность
 * сверх меры: слой доступа разрешает видеть сделку лишь её сторонам
 * (isDealParty), и сводка, показывающая заработок всех разом, обошла бы
 * это правило с чёрного хода. Прятать блок на странице — не защита.
 *
 * Комиссия считается ДОЛЯМИ, а не суммой сделки: у сделки две стороны, и
 * listing-агенту принадлежит listing_share, closing-агенту — closing_share.
 * Приписать каждому полную комиссию значило бы удвоить деньги агентства.
 *
 * Берутся только закрытые сделки. До закрытия суммы индикативны
 * (инвариант 3) и в отчёт о заработанном не годятся.
 */
export async function agentMonths(span = 6): Promise<AgentMonths> {
  await requireAdmin();

  const months = monthKeys(span);
  const from = `${months[0]}-01`;
  const idx = new Map(months.map((m, i) => [m, i]));

  const agentsSoon = all<{ id: string; full_name: string | null; email: string }>(
    `select id, full_name, email from agents
      where status = 'approved' order by coalesce(full_name, email)`,
  );

  // Курс нужен, чтобы свести сомовые сделки к долларам: складывать сомы с
  // долларами в одно число — врать. Истории курсов у нас нет, только
  // текущий, поэтому пересчёт приблизителен, и страница это говорит.
  const rateSoon = usdRate();

  const dealsSoon = all<{
    m: string; la: string; ca: string;
    ls: number | null; cs: number | null; cur: string;
  }>(
    `select strftime('%Y-%m', d.closed_at) as m,
            d.listing_agent_id as la, d.closing_agent_id as ca,
            d.listing_share_minor as ls, d.closing_share_minor as cs,
            o.currency as cur
       from deals d join objects o on o.id = d.object_id
      where d.status = 'closed' and d.closed_at >= ?`,
    from,
  );

  const objectsSoon = all<{ m: string; a: string; n: number }>(
    `select strftime('%Y-%m', created_at) as m, created_by_agent_id as a, count(*) as n
       from objects where created_at >= ? group by 1, 2`,
    from,
  );

  // Закрытые задачи, а не заведённые: заводятся они и сами, расписанием,
  // а показателем работы агента служит закрытая.
  const tasksSoon = all<{ m: string; a: string; n: number }>(
    `select strftime('%Y-%m', done_at) as m, agent_id as a, count(*) as n
       from activities where done = 1 and done_at >= ? group by 1, 2`,
    from,
  );

  // Заявка принадлежит тому, кто отвечает за объект: listing-агенту
  // активного мандата, иначе заведшему. Тот же порядок, что при заведении
  // задачи по заявке.
  const leadsSoon = all<{ m: string; a: string; n: number }>(
    `select strftime('%Y-%m', l.created_at) as m,
            coalesce((select mn.listing_agent_id from mandates mn
                       where mn.object_id = l.object_id and mn.status = 'active' limit 1),
                     o.created_by_agent_id) as a,
            count(*) as n
       from leads l join objects o on o.id = l.object_id
      where l.created_at >= ? group by 1, 2`,
    from,
  );

  // Запросы друг от друга не зависят и уходят разом: по очереди это было
  // шесть дорог до базы на каждое открытие главной.
  const [agents, usd, deals, objects, tasks, leads] = await Promise.all([
    agentsSoon, rateSoon, dealsSoon, objectsSoon, tasksSoon, leadsSoon,
  ]);
  const rate = usd?.som_per_unit ?? null;
  let skipped = 0;

  const zero = () => months.map(() => 0);
  const rows: AgentSeries[] = agents.map((a) => ({
    id: a.id,
    // Агент мог не заполнить имя: почта хуже, но честнее пустой строки.
    name: a.full_name?.trim() || a.email,
    fee: zero(), objects: zero(), tasks: zero(), leads: zero(),
  }));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const put = (metric: StatMetric, agentId: string, month: string, n: number) => {
    const r = byId.get(agentId); const i = idx.get(month);
    if (!r || i === undefined) return;
    r[metric][i] += n;
  };

  for (const d of deals) {
    let k = 1;
    if (d.cur !== 'USD') {
      if (!rate) { skipped++; continue; }
      k = 1 / rate;
    }
    if (d.ls) put('fee', d.la, d.m, (d.ls / MINOR) * k);
    if (d.cs) put('fee', d.ca, d.m, (d.cs / MINOR) * k);
  }

  objects.forEach((r) => put('objects', r.a, r.m, r.n));
  tasks.forEach((r) => put('tasks', r.a, r.m, r.n));
  leads.forEach((r) => put('leads', r.a, r.m, r.n));

  return { months, agents: rows, rate, skipped };
}
