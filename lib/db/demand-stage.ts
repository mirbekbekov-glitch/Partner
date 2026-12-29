import { TASK_KINDS } from '../activity-kinds';

/**
 * Колонка доски спроса — одним выражением, в запросе.
 *
 * Та же формула, что demandStageOf в lib/request-labels.ts: сделка и
 * её исход главнее этапа; без этапа колонка следует из статуса.
 */
export const DEMAND_STAGE = (r: string) => `case
    -- Отчего проиграли — не колонка на доске: «нашли сами» это
    -- проигранная сделка, а не пятое состояние рядом с ней. Причина
    -- достаётся отбором, и отбор смотрит на саму колонку stage, а не
    -- на это выражение.
    -- Повторяет demandStageOf в lib/request-labels.ts: разъедутся —
    -- доска и карточка заявки скажут про неё разное.
    when ${r}.stage in ('refused', 'self_found') then 'lost'
    when ${r}.status in ('in_deal', 'closed', 'lost') then ${r}.status
    when ${r}.stage is not null then ${r}.stage
    when ${r}.status = 'in_showings' then 'showings'
    else ${r}.status
  end`;

/** Запись сделал человек, а не робот, который сам подбирает объекты. */
export const byHand = (a: string) => `instr(coalesce(${a}.body, ''), 'Новый объект по заявке') <> 1`;

/** Сколько дней без движения — это уже «забыли». */
export const QUIET_DAYS = 30;

export const quietSince = (ref = new Date()): string =>
  new Date(ref.getTime() - QUIET_DAYS * 86_400_000).toISOString();

/** Самые горячие: клиенту уже предложили, показали, он решает. */
export const HOT_STAGES = ['kp_sent', 'showings', 'deciding'];

/**
 * Заявка, по которой больше месяца ничего не было.
 *
 * Движение — это новая запись или сделанное дело, звонок с клиентом в любую
 * сторону, перенос по этапам рукой агента. Поставленная задача тоже
 * считается, пока её срок не ушёл в ту же давность. Записи робота
 * («Новый объект по заявке») — не движение: агент их не делал, а стоят
 * они сотнями и «оживили» бы заявки, по которым никто не звонил. Массовый перенос
 * этапов из Битрикса записан тем же журналом, но с пометкой source
 * строкой — его никто руками не двигал, и движением он не считается.
 *
 * Не по updated_at: его двигают переносы и раздача заявок, и после любой из
 * них «живой» оказалась бы вся база разом.
 *
 * before — «как было к этому часу»: движение после него не видно. Так
 * узнают, кого забыли к утру, а днём уже вспомнили.
 */
export const quietSql = (r: string, since: string, before?: string) => {
  const within = (col: string) => (before
    ? `(${col} >= ${since} and ${col} < ${before})` : `${col} >= ${since}`);
  return `not (
    coalesce(${r}.origin_at, ${r}.created_at) >= ${since}
    or exists (select 1 from activities qa
                where qa.entity_type = 'requirement' and qa.entity_id = ${r}.id
                  and ${byHand('qa')}
                  and (${within('qa.created_at')} or ${within('qa.done_at')}
                       or (qa.done = 0 and qa.kind in (${TASK_KINDS.map((k) => `'${k}'`).join(', ')})
                           ${before ? `and qa.created_at < ${before}` : ''}
                           and coalesce(qa.due_at, ${since}) >= ${since})))
    or exists (select 1 from contact_phones qp
                 join calls qc on qc.client_phone_normalized = qp.phone_normalized
                where qp.contact_id = ${r}.contact_id and ${within('qc.started_at')})
    or exists (select 1 from audit_log ql
                where ql.entity_type = 'requirements' and ql.entity_id = ${r}.id
                  and ${within('ql.at')} and ql.actor_agent_id is not null
                  and json_extract(ql.diff, '$.stage') is not null
                  and json_type(ql.diff, '$.source') is not 'text'))`;
};
