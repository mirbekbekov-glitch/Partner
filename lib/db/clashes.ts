import 'server-only';
import { all, newId, now, one, run } from './sql';
import { DEMAND_STAGE } from './demand-stage';
import { normalizePhone } from './normalize';
import { requireAgent } from './session';
import { isStubName } from '@/lib/call-name';
import { phoneText } from '@/lib/contact-links';
import { demandStageTitle } from '@/lib/request-labels';
import { siteUrl } from '@/lib/site';

/**
 * ОДИН КЛИЕНТ — ДВА АГЕНТА.
 *
 * Клиент обзванивает объявления и попадает к разным агентам агентства.
 * Карточку завёл первый, а второму звонок не показывался нигде: в «Новые
 * звонки» попадают только номера без контакта. Оба работали с одним
 * человеком и не знали друг о друге. Теперь узнают оба: в Telegram и в
 * кабинете.
 *
 * КТО ВЕДЁТ. Живая заявка, потом объект собственника, потом тот, за кем
 * записан контакт. Если у того, кому позвонили, есть своя живая работа с
 * этим человеком, это его клиент, и сообщать не о чем.
 *
 * ИМЯ КЛИЕНТА второму агенту не называем: инвариант 4 держит чужих клиентов
 * закрытыми. Номер у него есть и так, из его же звонка.
 *
 * ОБЕ СТОРОНЫ. Агент, который сам набрал чужого клиента, — тот же случай:
 * двое работают с одним человеком (попросил Мирбек 30.12.2026).
 *
 * РАЗ В НЕДЕЛЮ НА ПАРУ. Клиент набрал трижды или ему перезвонили — один
 * повод поговорить.
 */

/** Звонки до запуска не поднимаем: о них договорились или забыли. */
const SINCE = '2026-12-30T08:00:00.000Z';
/** Насколько старый звонок ещё повод: карточку заводят не в ту же минуту. */
const FRESH_MS = 3 * 86_400_000;
/** Чаще этого об одной паре не пишем. */
const QUIET_DAYS = 7;
const MAX_ATTEMPTS = 3;
/** Сколько уведомление висит в кабинете, если «Понятно» не нажали. */
const SHOWN_DAYS = 14;

const ago = (at: Date, ms: number) => new Date(at.getTime() - ms).toISOString();

type Lead = {
  agent_id: string; path: string | null;
  /** «Снять в аренду», этап «КП отправлено». */
  where: string;
};

const DEMAND = { rent: 'Снять в аренду', sale: 'Покупка' } as const;
const SUPPLY = { rent: 'Сдать в аренду', sale: 'Продажа' } as const;

/** Кто ведёт этого человека, кроме того, кому он позвонил. */
async function leadOf(contactId: string, ownerId: string, callerId: string): Promise<Lead | null> {
  const need = (extra: string, ...args: string[]) => one<{
    id: string; agent_id: string; deal_type: 'rent' | 'sale'; stage: string;
  }>(
    `select r.id, r.agent_id, r.deal_type, ${DEMAND_STAGE('r')} as stage
       from requirements r
      where (r.contact_id = ?1
             or exists (select 1 from requirement_contacts rc
                         where rc.requirement_id = r.id and rc.contact_id = ?1))
        and ${extra}
      order by coalesce(r.origin_at, r.created_at) desc limit 1`,
    contactId, ...args,
  );
  const demand = (r: NonNullable<Awaited<ReturnType<typeof need>>>): Lead => ({
    agent_id: r.agent_id, path: `/cabinet/requirements/${r.id}`,
    where: `воронка «${DEMAND[r.deal_type]}», этап «${demandStageTitle(r.deal_type, r.stage)}»`,
  });

  const live = await need("r.agent_id <> ?2 and r.status not in ('closed', 'lost')", callerId);
  if (live) return demand(live);

  const object = await one<{ id: string; agent_id: string; deal_type: 'rent' | 'sale'; address: string | null }>(
    `select o.id, o.deal_type, o.address,
            coalesce(m.listing_agent_id, o.created_by_agent_id) as agent_id
       from object_ownerships oo
       join objects o on o.id = oo.object_id
       left join mandates m on m.object_id = o.id and m.status = 'active'
      where oo.contact_id = ?1 and o.publication_state <> 'withdrawn'
        and coalesce(m.listing_agent_id, o.created_by_agent_id) <> ?2
      order by o.updated_at desc limit 1`,
    contactId, callerId,
  );
  if (object) {
    return {
      agent_id: object.agent_id, path: `/cabinet/objects/${object.id}`,
      where: `воронка «${SUPPLY[object.deal_type]}», это собственник объекта`,
    };
  }

  if (ownerId === callerId) return null;
  const past = await need('r.agent_id = ?2', ownerId);
  return past ? demand(past)
    : { agent_id: ownerId, path: null, where: 'карточка есть, заявки пока нет' };
}

/** Время звонка по Бишкеку: «30.12 в 13:10». */
const callTime = (iso: string) => new Date(iso).toLocaleString('ru-RU', {
  timeZone: 'Asia/Bishkek', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
}).replace(', ', ' в ');

/**
 * Найти такие звонки и поставить уведомления в очередь.
 *
 * Прав здесь нет: зовут приём звонка, разбор звонка и расписание. Последнее
 * нужно и тогда, когда карточку завели уже после звонков.
 */
export async function findClashes(at = new Date()): Promise<number> {
  const from = [SINCE, ago(at, FRESH_MS)].sort()[1];
  const calls = await all<{
    call_id: string; caller_id: string; started_at: string; answered: number;
    direction: 'in' | 'out';
    phone: string; key: string; contact_id: string; name: string; owner_id: string;
  }>(
    `select c.id as call_id, c.agent_id as caller_id, c.started_at, c.answered, c.direction,
            c.client_phone as phone, c.client_phone_normalized as key,
            ct.id as contact_id, ct.name, ct.owner_agent_id as owner_id
       from calls c
       join contact_phones p on p.phone_normalized = c.client_phone_normalized
       join contacts ct on ct.id = p.contact_id
       join agents ca on ca.id = c.agent_id and ca.status = 'approved'
      where c.started_at >= ?1 and c.client_phone_normalized <> ''
        and not exists (
              select 1 from client_clashes x
               where x.contact_id = ct.id and x.caller_id = c.agent_id
                 and x.called_at >= strftime('%Y-%m-%dT%H:%M:%fZ', c.started_at, '-${QUIET_DAYS} days'))
        -- Своя живая работа с этим человеком: это его клиент.
        and not exists (
              select 1 from requirements r
               where r.agent_id = c.agent_id and r.status not in ('closed', 'lost')
                 and (r.contact_id = ct.id
                      or exists (select 1 from requirement_contacts rc
                                  where rc.requirement_id = r.id and rc.contact_id = ct.id)))
        and not exists (
              select 1 from object_ownerships oo
                join objects o on o.id = oo.object_id
                left join mandates m on m.object_id = o.id and m.status = 'active'
               where oo.contact_id = ct.id and o.publication_state <> 'withdrawn'
                 and coalesce(m.listing_agent_id, o.created_by_agent_id) = c.agent_id)
      -- Клиент звонил и ему перезвонили: рассказываем с его звонка.
      order by c.direction = 'in' desc, c.started_at desc`,
    from,
  );
  if (calls.length === 0) return 0;

  const people = await all<{
    id: string; full_name: string; phone: string | null; status: string; tg: number;
  }>('select id, full_name, phone, status, telegram_id is not null as tg from agents');
  const byId = new Map(people.map((a) => [a.id, a]));
  // Агент, позвонивший коллеге, — не клиент, даже если записан контактом.
  const ours = new Set(people.map((a) => normalizePhone(a.phone)).filter(Boolean));

  const done = new Set<string>();
  let made = 0;
  for (const c of calls) {
    const pair = `${c.contact_id} ${c.caller_id}`;
    if (done.has(pair) || ours.has(c.key)) continue;
    done.add(pair);

    const lead = await leadOf(c.contact_id, c.owner_id, c.caller_id);
    const boss = lead ? byId.get(lead.agent_id) : undefined;
    const caller = byId.get(c.caller_id);
    if (!lead || !boss || !caller) continue;

    const number = phoneText(c.phone) ?? c.phone;
    const reach = (a: { full_name: string; phone: string | null }) =>
      `${a.full_name}${a.phone ? `, ${phoneText(a.phone) ?? a.phone}` : ''}`;
    const when = `${callTime(c.started_at)}, ${c.answered ? 'поговорили' : 'не дозвонился'}`;
    const client = isStubName(c.name) ? number : `${c.name} (${number})`;
    const byClient = c.direction === 'in';
    const works = boss.status === 'approved';

    const rows = [{
      to: caller, path: lead.path,
      body: `Клиент ${number} уже есть в базе. ${byClient ? 'Он звонил вам' : 'Вы звонили ему'}: ${when}.\n`
        + `${works ? 'Ведёт' : 'Раньше вёл'}: ${works ? reach(boss) : boss.full_name}\n`
        + `Где: ${lead.where}`,
    }, ...(works ? [{
      to: boss, path: lead.path ?? `/cabinet/contacts/${c.contact_id}`,
      body: `${byClient ? `Ваш клиент ${client} звонил другому агенту`
        : `Ваш клиент ${client}: ему звонил другой агент`}, ${when}.\n`
        + `${byClient ? 'Кому' : 'Кто'}: ${reach(caller)}\n`
        + `У вас: ${lead.where}`,
    }] : [])];

    for (const r of rows) {
      made += await run(
        // Звонок приходит дважды, вебхуком и добором: вторую строку не пустит индекс.
        `insert or ignore into client_clashes
           (id, call_id, contact_id, lead_agent_id, caller_id, agent_id, called_at,
            body, path, status, created_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        newId(), c.call_id, c.contact_id, lead.agent_id, c.caller_id, r.to.id, c.started_at,
        r.body, r.path, r.to.tg ? 'pending' : 'no_channel', now(),
      );
    }
  }
  return made;
}

/**
 * Забрать то, что пора отправить.
 *
 * Отметка о выдаче ставится тем же запросом: приём звонка и расписание могут
 * сойтись в одну секунду, а два одинаковых сообщения подряд путают. Зависшую
 * выдачу через десять минут берут снова.
 */
export async function claimClashes(at = new Date()): Promise<Array<{
  id: string; telegram_id: number; text: string;
}>> {
  const rows = await all<{ id: string; telegram_id: number | null; body: string; path: string | null }>(
    `update client_clashes set claimed_at = ?1, attempts = attempts + 1
      where status = 'pending' and attempts < ${MAX_ATTEMPTS}
        and (claimed_at is null or claimed_at < ?2)
      returning id, body, path,
                (select telegram_id from agents a where a.id = client_clashes.agent_id) as telegram_id`,
    at.toISOString(), ago(at, 10 * 60_000),
  );
  return rows.flatMap((r) => (r.telegram_id === null ? [] : [{
    id: r.id, telegram_id: r.telegram_id,
    text: `👥 Один клиент у двух агентов\n\n${r.body}${r.path ? `\n\n${siteUrl(r.path)}` : ''}`
      + '\n\nСозвонитесь и решите, кто продолжает.',
  }]));
}

export async function markClash(id: string, error: string | null): Promise<void> {
  await run(
    `update client_clashes
        set status = case when ?2 is null then 'sent'
                          when attempts >= ${MAX_ATTEMPTS} then 'failed' else 'pending' end,
            last_error = ?2, sent_at = case when ?2 is null then ?3 else sent_at end
      where id = ?1`,
    id, error, now(),
  );
}

export type ClashNotice = { id: string; body: string; path: string | null };

/** Мои неотмеченные уведомления: на дашборде и во вкладке звонков. */
export async function myClashes(): Promise<ClashNotice[]> {
  const me = await requireAgent();
  return all<ClashNotice>(
    `select id, body, path from client_clashes
      where agent_id = ? and seen_at is null and created_at >= ?
      order by called_at desc limit 5`,
    me.id, ago(new Date(), SHOWN_DAYS * 86_400_000),
  );
}

/** «Понятно» — только своё: условие в самом запросе. */
export async function seeClash(id: string): Promise<void> {
  const me = await requireAgent();
  await run(
    'update client_clashes set seen_at = ? where id = ? and agent_id = ? and seen_at is null',
    now(), id, me.id,
  );
}

/** Кому ещё из агентов звонил клиент — строкой в его карточке. */
export async function clashesOf(contactId: string): Promise<Array<{ name: string; called_at: string }>> {
  await requireAgent();
  return all<{ name: string; called_at: string }>(
    `select a.full_name as name, max(x.called_at) as called_at
       from client_clashes x join agents a on a.id = x.caller_id
      where x.contact_id = ? and x.called_at >= ?
      group by a.id order by 2 desc`,
    contactId, ago(new Date(), 60 * 86_400_000),
  );
}
