import 'server-only';
import { all } from './sql';
import { splitRequirementText } from '@/lib/request-labels';
import { byHand, DEMAND_STAGE, HOT_STAGES, quietSince, quietSql } from './demand-stage';

/**
 * ЗАБЫТЫЕ ПОСЛЕ КП — по агентам.
 *
 * Клиенту отправили предложение или показали объект, и больше месяца
 * тишина: таких на 29.12.2026 было 67 из 79. Ждать, пока агент сам откроет
 * отбор в списке, бесполезно, поэтому по трое в день приносит бот.
 *
 * Отдельной отметки «выдано» нет. Список складывается из самих записей:
 * позвонил или написал на карточке — клиент из него ушёл, и утром на его
 * месте следующий. Не позвонил — тот же клиент придёт завтра снова.
 */

/** Сколько клиентов называть за день: больше трёх — и не позвонят никому. */
export const FORGOTTEN_PER_DAY = 3;

export type Forgotten = {
  id: string; name: string; phone: string | null; wish: string | null;
  stage: string; /** Когда по нему в последний раз что-то было. */ last_at: string;
};

export type ForgottenOf = {
  /** Забытые прямо сейчас: сначала ближе к сделке, внутри — свежие. */
  clients: Forgotten[];
  /** Скольких забытых к утру агент сегодня уже вспомнил. */
  done: number;
};

/** Начало бишкекских суток, в UTC. */
const dayStart = (at: Date): string => {
  const day = new Date(at.getTime() + 6 * 3_600_000).toISOString().slice(0, 10);
  return new Date(`${day}T00:00:00+06:00`).toISOString();
};

/** Прав здесь нет: зовёт расписание. Странице — через teamToday(). */
export async function forgottenByAgent(
  at = new Date(), only?: string,
): Promise<Map<string, ForgottenOf>> {
  const hot = HOT_STAGES.map((s) => `'${s}'`).join(', ');
  const rows = await all<Forgotten & { agent_id: string; still: number }>(
    `with silent as (
       select r.id, r.agent_id, r.contact_id, r.requirements_text, r.status,
              coalesce(r.origin_at, r.created_at) as born,
              ${DEMAND_STAGE('r')} as stage, ${quietSql('r', '?1')} as still
         from requirements r
        where (?3 is null or r.agent_id = ?3)
          -- Закрытых тысячи, а нужны только те, что закрыли сегодня.
          and (r.status not in ('closed', 'lost') or r.updated_at >= ?2)
          and ${quietSql('r', '?1', '?2')}
     )
     select s.id, s.agent_id, s.stage, s.still, nullif(trim(s.requirements_text), '') as wish,
            coalesce(nullif(trim(c.name), ''), 'Без имени') as name,
            (select p.phone from contact_phones p where p.contact_id = s.contact_id
              order by p.is_primary desc, p.created_at limit 1) as phone,
            max(s.born,
                coalesce((select max(a.created_at) from activities a
                           where a.entity_type = 'requirement' and a.entity_id = s.id
                             and ${byHand('a')}), ''),
                coalesce((select max(k.started_at) from contact_phones p
                            join calls k on k.client_phone_normalized = p.phone_normalized
                           where p.contact_id = s.contact_id), '')) as last_at
       from silent s
       left join contacts c on c.id = s.contact_id
      where s.still = 0
         or (s.status not in ('closed', 'lost') and s.stage in (${hot}))`,
    quietSince(at), dayStart(at), only ?? null,
  );

  const out = new Map<string, ForgottenOf>();
  for (const { agent_id, still, ...client } of rows) {
    const his = out.get(agent_id) ?? { clients: [], done: 0 };
    // Хвост переноса агенту ничего не говорит и часто называет старый этап.
    const wish = splitRequirementText(client.wish).wish || null;
    if (still) his.clients.push({ ...client, wish });
    else his.done += 1;
    out.set(agent_id, his);
  }
  const near = (stage: string) => -HOT_STAGES.indexOf(stage);
  for (const his of out.values()) {
    his.clients.sort((a, b) => near(a.stage) - near(b.stage)
      || b.last_at.localeCompare(a.last_at) || a.id.localeCompare(b.id));
  }
  return out;
}
