import 'server-only';
import { all, batch, newId, now, one, run, stmt } from './sql';
import { auditStmt } from './audit';
import { requireAgent } from './session';
import { canEditObject } from './access';
import { Forbidden, Invalid, NotFound } from './errors';

/**
 * Предложение цены собственнику и его ответ.
 *
 * ЗАЧЕМ. Разговор о снижении до сих пор жил в телефоне агента. Цену
 * меняли в карточке, а согласие оставалось словами: через месяц никто
 * не мог показать, что снижение согласовывали, и собственник был прав,
 * спрашивая «кто вам разрешил». Теперь у согласия есть место и время.
 *
 * ДВЕ СТОРОНЫ С РАЗНЫМИ ВОРОТАМИ, как в КП. Создание — агенту, который
 * вправе править объект. Чтение и ответ — никому, кроме держателя
 * токена: собственник не агент и регистрироваться не станет.
 *
 * ПОКА НЕТ ОТВЕТА — НЕ МЕНЯЕТСЯ НИЧЕГО. Цена переписывается в тот
 * момент, когда собственник нажал «согласен», и ни секундой раньше.
 * Иначе ссылка была бы уведомлением о свершившемся, а не вопросом.
 */

export type ProposalStatus = 'pending' | 'approved' | 'declined' | 'cancelled';

export type Proposal = {
  id: string;
  object_id: string;
  created_by_agent_id: string;
  token: string;
  was_price_minor: number;
  price_minor: number;
  currency: string;
  reasons: string[];
  status: ProposalStatus;
  note: string | null;
  created_at: string;
  opened_at: string | null;
  decided_at: string | null;
};

type Row = Omit<Proposal, 'reasons'> & { reasons: string };

function parse(row: Row): Proposal {
  let reasons: string[] = [];
  try {
    const raw: unknown = JSON.parse(row.reasons);
    if (Array.isArray(raw)) reasons = raw.filter((r): r is string => typeof r === 'string');
  } catch {
    // Снимок доводов испорчен — предложение от этого не исчезает:
    // цена и ответ собственника важнее подписи под ними.
  }
  return { ...row, reasons };
}

/** Сумма словами для записи в карточке: минорные единицы читать нельзя. */
function major(minor: number): string {
  return (minor / 100).toLocaleString('ru-RU');
}

/**
 * Срок задачи — следующее утро.
 *
 * Собственник отвечает когда угодно, в том числе ночью, и задача «на
 * сейчас» в три часа ночи выглядит просроченной к завтраку.
 */
function tomorrow(at: string): string {
  const d = new Date(at);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString();
}

/** Токен ссылки: 160 случайных бит, как у КП — ссылку пересылают. */
function newToken(): string {
  return (newId() + newId()).replace(/-/g, '');
}

// ---------------------------------------------------------------------------
// Сторона агента
// ---------------------------------------------------------------------------

/**
 * Создать предложение.
 *
 * Прежнее неотвеченное отменяется: двух открытых вопросов об одной цене
 * быть не может. Собственник, у которого в переписке две ссылки с
 * разными суммами, согласится на ту, что откроет первой, и это будет
 * не наш выбор, а случайность.
 */
export async function proposePrice(
  objectId: string,
  priceMinor: number,
  reasons: string[],
): Promise<Proposal> {
  const agent = await requireAgent();
  if (!(await canEditObject(objectId))) {
    throw new Forbidden('Предложить цену может тот, кто ведёт объект');
  }

  const object = await one<{ price_minor: number; currency: string }>(
    'select price_minor, currency from objects where id = ?',
    objectId,
  );
  if (!object) throw new NotFound('Объект не найден');

  if (!Number.isFinite(priceMinor) || priceMinor <= 0) {
    throw new Invalid('Цена должна быть больше нуля');
  }
  if (priceMinor === object.price_minor) {
    throw new Invalid('Эта цена уже стоит в карточке — предлагать нечего');
  }

  const id = newId();
  const at = now();

  await batch([
    stmt(
      `update price_proposals set status = 'cancelled', decided_at = ?
        where object_id = ? and status = 'pending'`,
      at, objectId,
    ),
    stmt(
      `insert into price_proposals (id, object_id, created_by_agent_id, token,
                                    was_price_minor, price_minor, currency,
                                    reasons, status, created_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      id, objectId, agent.id, newToken(),
      object.price_minor, Math.round(priceMinor), object.currency,
      JSON.stringify(reasons), at,
    ),
    auditStmt('price_proposals', id, 'insert', agent.id, {
      object_id: objectId, was: object.price_minor, price: Math.round(priceMinor),
    }),
  ]);

  const row = await one<Row>('select * from price_proposals where id = ?', id);
  if (!row) throw new NotFound('Предложение не сохранилось');
  return parse(row);
}

/** Предложения по объекту, свежие впереди. Для карточки. */
export async function proposalsOf(objectId: string): Promise<Proposal[]> {
  await requireAgent();
  const rows = await all<Row>(
    `select * from price_proposals where object_id = ? order by created_at desc limit 10`,
    objectId,
  );
  return rows.map(parse);
}

// ---------------------------------------------------------------------------
// Сторона собственника: только токен, никакого входа
// ---------------------------------------------------------------------------

export type ProposalView = Proposal & {
  address: string;
  kind: string;
  area: number | null;
  rooms: number | null;
  deal_type: string;
  agent_name: string | null;
  agent_phone: string | null;
};

export async function proposalByToken(token: string): Promise<ProposalView | null> {
  const clean = (token ?? '').trim();
  if (clean.length < 32) return null;

  const row = await one<Row & Omit<ProposalView, keyof Proposal>>(
    `select p.*, o.address, o.kind, o.area, o.rooms, o.deal_type,
            ag.full_name as agent_name, ag.phone as agent_phone
       from price_proposals p
       join objects o on o.id = p.object_id
       left join agents ag on ag.id = p.created_by_agent_id
      where p.token = ?`,
    clean,
  );
  if (!row) return null;
  return { ...parse(row), ...row, reasons: parse(row).reasons };
}

/** Отметка, что ссылку открыли: агенту видно, дошло ли предложение. */
export async function markProposalOpened(token: string): Promise<void> {
  await run(
    `update price_proposals set opened_at = coalesce(opened_at, ?)
      where token = ? and status = 'pending'`,
    now(), (token ?? '').trim(),
  );
}

/**
 * Ответ собственника.
 *
 * СОГЛАСИЕ МЕНЯЕТ ЦЕНУ ЗДЕСЬ ЖЕ, одной партией с записью ответа. Разведи
 * их — и появится состояние «собственник согласился, а цена прежняя»,
 * которое никто не заметит до следующего разговора.
 *
 * Отказ не меняет ничего, кроме записи: «нет» — тоже ответ, и он должен
 * остаться в карточке, иначе через неделю агент предложит то же самое.
 */
export async function decideProposal(
  token: string,
  decision: 'approved' | 'declined',
  note?: string | null,
): Promise<ProposalView | null> {
  const clean = (token ?? '').trim();
  const current = await proposalByToken(clean);
  if (!current) return null;

  // Ответ уже дан — второй клик по той же ссылке ничего не меняет.
  // Собственник мог открыть письмо дважды; менять цену второй раз
  // нельзя, а сказать ему, что ответ принят, — нужно.
  if (current.status !== 'pending') return current;

  const at = now();
  const writes = [
    stmt(
      `update price_proposals set status = ?, note = ?, decided_at = ?
        where token = ? and status = 'pending'`,
      decision, (note ?? '').trim() || null, at, clean,
    ),
    // Автор записи — агент, приславший ссылку: собственник в агентах не
    // числится, а запись без автора в журнале читается как «сделал
    // кто-то». Что решение принял собственник, сказано в данных.
    auditStmt('price_proposals', current.id, 'update', current.created_by_agent_id, {
      decision, by: 'owner', price: current.price_minor,
    }),
  ];

  if (decision === 'approved') {
    writes.push(stmt(
      'update objects set price_minor = ?, updated_at = ? where id = ?',
      current.price_minor, at, current.object_id,
    ));

    // СЛЕД В КАРТОЧКЕ. Цена поменялась сама, без участия агента, и через
    // месяц «почему тут другая сумма» будет вопросом без ответа. Запись
    // отвечает: согласие собственника, такого-то числа, с какой на какую.
    writes.push(stmt(
      `insert into activities (id, kind, entity_type, entity_id, agent_id, body,
                               due_at, done, is_shared, created_at, updated_at)
       values (?, 'note', 'object', ?, ?, ?, null, 0, 1, ?, ?)`,
      newId(), current.object_id, current.created_by_agent_id,
      `Собственник подтвердил цену: ${major(current.was_price_minor)}`
        + ` → ${major(current.price_minor)} ${current.currency}.`,
      at, at,
    ));

    // ЗАДАЧА, А НЕ ТОЛЬКО ЗАПИСЬ. Снижение цены само по себе ничего не
    // продаёт: под новую сумму попадают люди, которым объект был дорог
    // вчера, и позвонить им должен человек. Задача на завтра, потому
    // что согласие приходит когда угодно — в том числе ночью.
    writes.push(stmt(
      `insert into activities (id, kind, entity_type, entity_id, agent_id, body,
                               due_at, done, is_shared, created_at, updated_at)
       values (?, 'task', 'object', ?, ?, ?, ?, 0, 1, ?, ?)`,
      newId(), current.object_id, current.created_by_agent_id,
      'Цена снижена — обзвонить заявки, которым объект подходит по новой цене',
      tomorrow(at), at, at,
    ));
    writes.push(auditStmt('objects', current.object_id, 'update',
      current.created_by_agent_id, {
        price_minor: { from: current.was_price_minor, to: current.price_minor },
        by: 'owner-approval',
      }));
  }

  await batch(writes);
  return proposalByToken(clean);
}
