import 'server-only';
import { all, batch, now, stmt } from './sql';
import { siteUrl } from '@/lib/site';

/**
 * УТРЕННЯЯ СВОДКА ЗАДАЧ: каждому агенту свои.
 *
 * Точечные напоминания у нас были и раньше, но приходили они раз в
 * сутки в три часа дня — когда день уже сложился, — и по одному на
 * задачу. Пять задач означали пять сообщений подряд, а пять сообщений
 * подряд читаются как одно и не читаются вовсе.
 *
 * Поэтому — одно сообщение в начале рабочего дня, списком: просроченное
 * сверху, сегодняшнее следом. Агент видит свой день целиком и решает,
 * с чего начать, а не получает пять требований без порядка.
 *
 * Пустых сводок не бывает. «У вас нет задач» каждое утро приучает
 * пролистывать бота не глядя — и тогда непрочитанным окажется то
 * единственное утро, когда задача была.
 */

/** Конец сегодняшнего дня по Бишкеку, в UTC. */
export function endOfBishkekDay(at = new Date()): string {
  // Бишкек — UTC+6 круглый год, перевода часов нет. Поэтому сутки
  // кончаются в 18:00Z, и нужно ближайшее 18:00Z впереди.
  const bound = new Date(Date.UTC(
    at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate(), 18, 0, 0,
  ));
  if (at.getTime() >= bound.getTime()) bound.setUTCDate(bound.getUTCDate() + 1);
  return bound.toISOString();
}

/** Бишкекская дата строкой: ключ «за какой день сводка». */
export function bishkekDay(at = new Date()): string {
  return new Date(at.getTime() + 6 * 3600 * 1000).toISOString().slice(0, 10);
}

/** Время дня по-бишкекски: «14:30». */
function hhmm(iso: string): string {
  return new Date(iso).toLocaleString('ru-RU', {
    timeZone: 'Asia/Bishkek', hour: '2-digit', minute: '2-digit',
  });
}

export type Digest = { agent_id: string; telegram_id: number; body: string };

/**
 * Собрать сводки на сегодня.
 *
 * Берутся только агенты с привязанным ботом: отправлять некуда, а
 * строка «не доставлено» в сводке никому не поможет — задачи агент и
 * так видит в кабинете.
 *
 * Отметка о том, что сводка ушла, ставится ОТДЕЛЬНЫМ вызовом, после
 * отправки: упади отправщик посередине, непосланная сводка должна
 * уйти следующим прогоном, а не считаться доставленной.
 */
export async function dailyDigests(now?: Date): Promise<Digest[]> {
  /* Точка отсчёта — доводом, а не только из часов.
     Сводка собирает дела ДО конца бишкекского дня, и тест, ставивший
     задачу «через два часа», после 22:00 получал задачу на завтра и
     падал — не из-за сводки, а из-за часа, в который его запустили.
     Тест, падающий по времени суток, кричит «волк» и приучает
     пропускать красное. Прогон в работе зовёт без довода, как и звал. */
  const at = now ?? new Date();
  const day = bishkekDay(at);
  const bound = endOfBishkekDay(at);
  const iso = at.toISOString();

  const rows = await all<{
    agent_id: string; telegram_id: number; activity_id: string;
    kind: string; body: string | null; due_at: string;
    entity_type: string; title: string | null; path: string | null;
  }>(
    `select a.agent_id, ag.telegram_id, a.id as activity_id, a.kind, a.body,
            a.due_at, a.entity_type,
            case a.entity_type
              when 'object'      then (select o.address from objects o where o.id = a.entity_id)
              when 'contact'     then (select c.name from contacts c where c.id = a.entity_id)
              when 'requirement' then (select coalesce(c.name, 'клиент') from requirements r
                                         left join contacts c on c.id = r.contact_id
                                        where r.id = a.entity_id)
              when 'deal'        then (select o.address from deals d
                                         join objects o on o.id = d.object_id
                                        where d.id = a.entity_id)
              when 'match'       then (select o.address from matches m
                                         join objects o on o.id = m.object_id
                                        where m.id = a.entity_id)
              when 'mandate'     then (select o.address from mandates md
                                         join objects o on o.id = md.object_id
                                        where md.id = a.entity_id)
            end as title,
            case a.entity_type
              when 'object'      then '/cabinet/objects/' || a.entity_id
              when 'contact'     then '/cabinet/contacts/' || a.entity_id
              when 'requirement' then '/cabinet/requirements/' || a.entity_id
              when 'deal'        then '/cabinet/deals/' || a.entity_id
              when 'match'       then (select '/cabinet/requirements/' || m.requirement_id
                                         from matches m where m.id = a.entity_id)
              when 'mandate'     then (select '/cabinet/objects/' || md.object_id
                                         from mandates md where md.id = a.entity_id)
            end as path
       from activities a
       join agents ag on ag.id = a.agent_id
      where a.kind in ('task', 'showing')
        and a.done = 0
        and a.due_at is not null
        and a.due_at < ?1
        and ag.status = 'approved'
        and ag.telegram_id is not null
        -- Сегодня этому агенту уже писали — второй раз не пишем.
        and not exists (select 1 from digest_sent d
                         where d.agent_id = a.agent_id and d.day = ?2)
      order by a.agent_id, a.due_at`,
    bound, day,
  );

  const byAgent = new Map<string, typeof rows>();
  for (const r of rows) {
    const list = byAgent.get(r.agent_id) ?? [];
    list.push(r);
    byAgent.set(r.agent_id, list);
  }

  return [...byAgent.entries()].map(([agentId, list]) => {
    const late = list.filter((r) => r.due_at < iso);
    const today = list.filter((r) => r.due_at >= iso);

    const line = (r: typeof list[number]) => {
      const what = r.kind === 'showing' ? 'показ' : 'задача';
      const title = r.title ? ` — ${r.title}` : '';
      const text = r.body ? `\n   ${r.body}` : '';
      const link = r.path ? `\n   ${siteUrl(r.path)}` : '';
      return `• ${hhmm(r.due_at)} ${what}${title}${text}${link}`;
    };

    const parts = [`Ваши дела на сегодня: ${list.length}.`];
    if (late.length > 0) {
      parts.push(`\nПросрочено (${late.length}):\n${late.map(line).join('\n')}`);
    }
    if (today.length > 0) {
      parts.push(`\nСегодня (${today.length}):\n${today.map(line).join('\n')}`);
    }

    return {
      agent_id: agentId,
      telegram_id: list[0].telegram_id,
      body: parts.join('\n'),
    };
  });
}

/** Отметить, что сводка за сегодня ушла. */
export async function markDigestSent(agentIds: string[]): Promise<void> {
  if (agentIds.length === 0) return;
  const day = bishkekDay();
  const at = now();
  await batch(agentIds.map((id) => stmt(
    'insert or ignore into digest_sent (agent_id, day, sent_at) values (?, ?, ?)',
    id, day, at,
  )));
}
