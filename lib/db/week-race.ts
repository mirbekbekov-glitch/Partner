import 'server-only';
import { all } from './sql';
import { requireAgent } from './session';
import { periodStart } from './dashboard';
import { planFailed, planAlarm, runsByPlan, standings, type Runner, type Score } from '../race';

/**
 * Гонка недели — видна всем агентам, на то она и гонка.
 *
 * Денег здесь нет намеренно: комиссию по сделке видят её стороны и
 * администратор. Количество закрытых и звонков этого правила не касается.
 *
 * Считаются РАЗНЫЕ номера, а не звонки: десять наборов одного номера —
 * это один человек, и очки за них научили бы жать на повтор.
 */
export type WeekRace = {
  me: string;
  /** Первый и последний день недели по Бишкеку, «2026-12-28». */
  from: string; to: string;
  now: Runner[];
  last: Runner[];
  /** Недобор плана пора подсвечивать: с четверга, в выходные — сильнее. */
  alarm: 'soon' | 'last' | null;
  /** Кто не выполнил прошлый план и ещё не выполнил этот. */
  failed: string[];
};

const localDay = (d: Date) => new Date(d.getTime() + 6 * 3600_000).toISOString().slice(0, 10);

export async function weekRace(ref = new Date()): Promise<WeekRace> {
  const me = await requireAgent();
  return { me: me.id, ...await countWeek(ref, me.id) };
}

/**
 * Те же бегуны без входа в кабинет — для утреннего сообщения бота.
 * Наружу отдавать нельзя: своих ворот у функции нет.
 */
export const weekRunners = async (ref: Date): Promise<Runner[]> => (await countWeek(ref, '')).now;

/** also — кого взять, даже если он ещё не звонил: себя в кабинете видят всегда. */
async function countWeek(ref: Date, also: string): Promise<Omit<WeekRace, 'me'>> {
  const start = periodStart('week', ref);
  const before = periodStart('week', ref, 1).toISOString();
  const end = periodStart('week', ref, -1);
  const from = start.toISOString();
  const to = end.toISOString();

  // Объект: кто его ведёт — listing-агент последнего договора, а нет
  // договора — кто завёл. Активным договор искать нельзя: к закрытию
  // объекта он часто уже расторгнут.
  //
  // Заявка со сделкой считается сделкой, иначе одно закрытие дало бы
  // очки дважды.
  const [people, calls, closed, shown] = await Promise.all([
    all<{ id: string; name: string; whole: number }>(
      // В гонке — кто хоть раз звонил или принимал через нашу телефонию.
      // Заведённый и ни разу не работавший сидел бы на скамейке вечно.
      `select a.id, coalesce(nullif(trim(a.full_name), ''), a.email, 'Без имени') as name,
              -- Пришёл посреди прошлой недели — плана за неё не спрашиваем.
              a.created_at < ?2 as whole
         from agents a
        where a.status = 'approved' and a.role = 'agent'
          and (a.id = ?1 or exists (select 1 from calls c where c.agent_id = a.id)
               or exists (select 1 from activities v
                           where v.agent_id = a.id and v.kind = 'showing' and v.done = 1)
               or exists (select 1 from requirements r
                           where r.agent_id = a.id and r.closed_at is not null))`,
      also, before,
    ),
    all<{ id: string; now: number; taken: number; made: number; out: number }>(
      `select agent_id as id, started_at >= ?2 as now,
              count(distinct case when direction = 'in' and answered = 1
                                  then client_phone_normalized end) as taken,
              count(distinct case when direction = 'out'
                                  then client_phone_normalized end) as made,
              sum(direction = 'out') as out
         from calls
        where started_at >= ?1 and started_at < ?3
          and agent_id is not null and client_phone_normalized <> ''
        group by 1, 2`,
      before, from, to,
    ),
    all<{ id: string; now: number; n: number }>(
      `select id, at >= ?2 as now, count(*) as n from (
         select r.agent_id as id, r.closed_at as at from requirements r
          where r.status = 'closed' and r.closed_at >= ?1 and r.closed_at < ?3
            and not exists (select 1 from deals d
                             where d.requirement_id = r.id and d.status = 'closed')
         union all
         select coalesce((select m.listing_agent_id from mandates m
                           where m.object_id = o.id order by m.created_at desc limit 1),
                         o.created_by_agent_id), o.withdrawn_at
           from objects o
          where o.withdrawn_reason = 'closed_by_us'
            and o.withdrawn_at >= ?1 and o.withdrawn_at < ?3
            and not exists (select 1 from deals d
                             where d.object_id = o.id and d.status = 'closed'
                               and d.closed_at >= ?1)
         union all
         select d.closing_agent_id, d.closed_at from deals d
          where d.status = 'closed' and d.closed_at >= ?1 and d.closed_at < ?3
         union all
         select d.listing_agent_id, d.closed_at from deals d
          where d.status = 'closed' and d.closed_at >= ?1 and d.closed_at < ?3
            and d.listing_agent_id <> d.closing_agent_id
       ) group by 1, 2`,
      before, from, to,
    ),
    // Показ засчитан, когда отмечен сделанным: назначенный мог сорваться.
    all<{ id: string; now: number; n: number }>(
      `select agent_id as id, done_at >= ?2 as now, count(*) as n
         from activities
        where kind = 'showing' and done = 1 and done_at >= ?1 and done_at < ?3
        group by 1, 2`,
      before, from, to,
    ),
  ]);

  const lastFrom = localDay(new Date(before));
  const week = (now: 0 | 1): Runner[] => standings(people.map((p): Score => {
    const c = calls.find((x) => x.id === p.id && x.now === now);
    const d = closed.find((x) => x.id === p.id && x.now === now);
    const v = shown.find((x) => x.id === p.id && x.now === now);
    return {
      id: p.id, name: p.name, deals: d?.n ?? 0, taken: c?.taken ?? 0, made: c?.made ?? 0,
      shows: v?.n ?? 0, out: c?.out ?? 0,
    };
  }), runsByPlan(now ? localDay(start) : lastFrom));
  const [now, last] = [week(1), week(0)];

  return {
    from: localDay(start), to: localDay(new Date(end.getTime() - 1)),
    now, last, alarm: planAlarm(ref),
    failed: people.filter((p) => {
      const a = last.find((x) => x.id === p.id);
      const b = now.find((x) => x.id === p.id);
      return p.whole === 1 && a && b && planFailed(a, b, lastFrom);
    }).map((p) => p.id),
  };
}
