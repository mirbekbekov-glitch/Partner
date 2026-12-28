import 'server-only';
import { all, batch, now, one, run, stmt } from './sql';
import { Invalid, NotFound } from './errors';
import { requireAgent } from './session';
import { siteUrl } from '@/lib/site';

/**
 * ОТМЕТКИ КОЛЛЕГ В ЗАПИСЯХ.
 *
 * Агенты и раньше писали друг другу прямо в заметке — «Дастан, она ко
 * мне обратилась вроде на аренду, ты уверен, что она хочет купить?».
 * Вопрос был задан, но не доставлен: коллега увидит его, когда откроет
 * карточку, а откроет он её, только если знает, что там вопрос.
 *
 * Отсюда два требования, и второе не очевиднее первого:
 *  1. отметка уходит в Telegram, тем же каналом, что напоминания;
 *  2. отметка хранится, даже когда доставить нечем. Агент без бота
 *     увидит отметку в карточке, и «я не знал» перестаёт быть правдой.
 *
 * Строка одновременно запись и очередь. Отправка пробуется сразу, в том
 * же запросе: вопрос «ты уверен, что она хочет купить?» нужен коллеге
 * сейчас, а не в следующий прогон расписания. Если Telegram не ответил,
 * строка остаётся pending, и её добирает расписание напоминаний.
 */

export type MentionRow = {
  activity_id: string;
  agent_id: string;
  status: 'pending' | 'sent' | 'failed' | 'no_channel';
  body: string;
  attempts: number;
  last_error: string | null;
  created_at: string;
  sent_at: string | null;
};

/** Сколько раз расписание пробует доставить, прежде чем замолчать. */
const MAX_ATTEMPTS = 3;

/** Коллеги, которых можно отметить: одобренные и не я сам. */
export async function mentionable(): Promise<Array<{ id: string; full_name: string }>> {
  const me = await requireAgent();
  return all<{ id: string; full_name: string }>(
    `select id, full_name from agents
      where status = 'approved' and id <> ?
      order by full_name`,
    me.id,
  );
}

/**
 * Отметить коллег в уже записанной активности.
 *
 * Возвращает строки, которые нужно попытаться отправить сейчас же.
 * Отправку делает вызывающий: ходить в Telegram из слоя доступа нельзя —
 * тогда его нельзя будет проверить тестами.
 */
export async function addMentions(
  activityId: string,
  agentIds: string[],
): Promise<Array<{ agent_id: string; telegram_id: number | null; body: string }>> {
  const me = await requireAgent();
  const wanted = [...new Set(agentIds.filter(Boolean))].filter((id) => id !== me.id);
  if (wanted.length === 0) return [];

  const act = await one<{
    id: string; body: string | null; entity_type: string; entity_id: string;
    title: string | null; path: string | null;
  }>(
    `select a.id, a.body, a.entity_type, a.entity_id,
            /* Куда идти отвечать. У подбора и договора своей страницы
               нет: подбор живёт на карточке заявки, договор — на
               карточке объекта, и ссылка ведёт туда, где коллега
               увидит запись, а не в несуществующий адрес. */
            case a.entity_type
              when 'object'      then '/cabinet/objects/' || a.entity_id
              when 'contact'     then '/cabinet/contacts/' || a.entity_id
              when 'requirement' then '/cabinet/requirements/' || a.entity_id
              when 'deal'        then '/cabinet/deals/' || a.entity_id
              when 'match'       then (select '/cabinet/requirements/' || m.requirement_id
                                         from matches m where m.id = a.entity_id)
              when 'mandate'     then (select '/cabinet/objects/' || md.object_id
                                         from mandates md where md.id = a.entity_id)
            end as path,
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
            end as title
       from activities a where a.id = ?`,
    activityId,
  );
  if (!act) throw new NotFound('Записи нет');

  // Отмеченный должен быть одобренным агентом: иначе отметка висела бы на
  // том, кого выставили за дверь, и ответа никто бы не дождался.
  const people = await all<{ id: string; full_name: string; telegram_id: number | null }>(
    `select id, full_name, telegram_id from agents
      where status = 'approved' and id in (${wanted.map(() => '?').join(', ')})`,
    ...wanted,
  );
  if (people.length === 0) {
    throw new Invalid('Отметить можно только одобренного коллегу');
  }

  const at = now();
  const where = act.title ? ` по «${act.title}»` : '';

  const rows = people.map((p) => ({
    agent_id: p.id,
    telegram_id: p.telegram_id,
    // Текст собирается здесь, чтобы отправщик остался простым. Сама
    // запись идёт целиком: вопрос без вопроса — это просто дёрганье.
    /* Ссылка на карточку — последней строкой. Без неё коллега получал
       вопрос и шёл искать клиента в кабинете руками; вопрос «ты уверен,
       что она хочет купить?» требует посмотреть карточку, а не
       вспомнить её. */
    body: `${me.full_name} отметил вас в записи${where}.`
      + (act.body ? `\n\n${act.body}` : '')
      + (act.path ? `\n\n${siteUrl(act.path)}` : ''),
  }));

  await batch(rows.map((r) => stmt(
    `insert or ignore into activity_mentions
       (activity_id, agent_id, status, body, attempts, created_at)
     values (?, ?, ?, ?, 0, ?)`,
    activityId, r.agent_id,
    r.telegram_id === null ? 'no_channel' : 'pending',
    r.body, at,
  )));

  // Без бота доставлять нечем, и пробовать незачем: строка уже помечена,
  // и в карточке отметка видна.
  return rows.filter((r) => r.telegram_id !== null);
}

/** Отметить доставленной или неудачной — после попытки отправки. */
export async function markMention(
  activityId: string, agentId: string, ok: boolean, error?: string | null,
): Promise<void> {
  await run(
    `update activity_mentions
        set status = case
              when ?3 = 1 then 'sent'
              when attempts + 1 >= ?4 then 'failed'
              else 'pending' end,
            attempts = attempts + 1,
            last_error = ?5,
            sent_at = case when ?3 = 1 then ?6 else sent_at end
      where activity_id = ?1 and agent_id = ?2`,
    activityId, agentId, ok ? 1 : 0, MAX_ATTEMPTS, error ?? null, now(),
  );
}

/**
 * Недоставленные отметки для расписания.
 *
 * Берутся только те, что с каналом: без бота доставлять нечем, и такая
 * строка ждёт не отправки, а того, что агент привяжет Telegram.
 */
export async function pendingMentions(limit = 50): Promise<Array<{
  activity_id: string; agent_id: string; telegram_id: number; body: string;
}>> {
  return all(
    `select m.activity_id, m.agent_id, ag.telegram_id, m.body
       from activity_mentions m
       join agents ag on ag.id = m.agent_id
      where m.status = 'pending' and ag.telegram_id is not null
        and m.attempts < ?
      order by m.created_at
      limit ?`,
    MAX_ATTEMPTS, limit,
  );
}

/** Кто отмечен в этих записях — для карточки. */
export async function mentionsOf(activityIds: string[]): Promise<
  Record<string, Array<{ id: string; name: string; delivered: boolean }>>
> {
  if (activityIds.length === 0) return {};
  const rows = await all<{
    activity_id: string; agent_id: string; full_name: string; status: string;
  }>(
    `select m.activity_id, m.agent_id, ag.full_name, m.status
       from activity_mentions m
       join agents ag on ag.id = m.agent_id
      where m.activity_id in (${activityIds.map(() => '?').join(', ')})
      order by ag.full_name`,
    ...activityIds,
  );

  const out: Record<string, Array<{ id: string; name: string; delivered: boolean }>> = {};
  for (const r of rows) {
    (out[r.activity_id] ??= []).push({
      id: r.agent_id, name: r.full_name, delivered: r.status === 'sent',
    });
  }
  return out;
}
