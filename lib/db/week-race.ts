import 'server-only';
import { all } from './sql';
import { requireAgent } from './session';
import { periodStart } from './dashboard';
import { standings, type Runner, type Score } from '../race';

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
};

const localDay = (d: Date) => new Date(d.getTime() + 6 * 3600_000).toISOString().slice(0, 10);

export async function weekRace(ref = new Date()): Promise<WeekRace> {
  const me = await requireAgent();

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
  const [people, calls, closed] = await Promise.all([
    all<{ id: string; name: string }>(
      `select id, coalesce(nullif(trim(full_name), ''), email, 'Без имени') as name
         from agents where status = 'approved' and role = 'agent'`,
    ),
    all<{ id: string; now: number; taken: number; made: number }>(
      `select agent_id as id, started_at >= ?2 as now,
              count(distinct case when direction = 'in' and answered = 1
                                  then client_phone_normalized end) as taken,
              count(distinct case when direction = 'out'
                                  then client_phone_normalized end) as made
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
  ]);

  const week = (now: 0 | 1): Runner[] => standings(people.map((p): Score => {
    const c = calls.find((x) => x.id === p.id && x.now === now);
    const d = closed.find((x) => x.id === p.id && x.now === now);
    return { ...p, deals: d?.n ?? 0, taken: c?.taken ?? 0, made: c?.made ?? 0 };
  }));

  return {
    me: me.id, from: localDay(start), to: localDay(new Date(end.getTime() - 1)),
    now: week(1), last: week(0),
  };
}
