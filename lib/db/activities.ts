import 'server-only';
import { fromInput } from '../when';
import { all, batch, bool, flag, newId, now, one, stmt } from './sql';
import { auditStmt } from './audit';
import { isAdmin, requireAgent } from './session';
import { Forbidden, Invalid, NotFound } from './errors';
import { ACTIVITY_VISIBLE } from './activity-visible';
import { periodStart } from './dashboard';

/**
 * Активности: звонки, показы, задачи, заметки.
 *
 * Ссылка на сущность полиморфная — entity_type плюс entity_id, — поэтому
 * внешним ключом её не удержать. В Postgres существование проверял триггер;
 * здесь это делает checkTarget() перед записью.
 */

export type ActivityRow = {
  id: string;
  kind: 'call' | 'showing' | 'task' | 'note' | 'message';
  entity_type: 'contact' | 'object' | 'mandate' | 'requirement' | 'match' | 'deal';
  entity_id: string;
  agent_id: string;
  body: string | null;
  due_at: string | null;
  done: number;
  done_at: string | null;
  is_shared: number;
  created_at: string;
  updated_at: string;
  pinned_at: string | null;
  edited_at: string | null;
};

/** Таблица, в которой живёт сущность этого типа. */
const TABLES: Record<ActivityRow['entity_type'], string> = {
  contact: 'contacts',
  object: 'objects',
  mandate: 'mandates',
  requirement: 'requirements',
  match: 'matches',
  deal: 'deals',
};

/**
 * Сущность существует.
 *
 * Имя таблицы берётся из словаря выше, а не из аргумента: подставлять в
 * текст запроса пришедшее снаружи значение — это внедрение SQL, даже когда
 * кажется, что значение «своё».
 */
async function checkTarget(type: ActivityRow['entity_type'], id: string): Promise<void> {
  const table = TABLES[type];
  if (!table) throw new Invalid('Неизвестный вид сущности');

  const hit = await one<{ id: string }>(`select id from ${table} where id = ?`, id);
  if (!hit) throw new NotFound(`Запись, к которой привязана активность, не найдена`);
}

/**
 * Агент, на которого можно поставить задачу.
 *
 * Только одобренный. Неодобренный в кабинет не войдёт, заблокированный
 * потерял доступ — задача на любого из них это задача, которую никто не
 * увидит, и искать потом будут не её, а причину. Отказать на постановке
 * дешевле.
 *
 * Проверка живёт ЗДЕСЬ, а не в форме: agent_id приходит снаружи, и до сих
 * пор его никто не проверял — параметр просто не был доступен из браузера.
 * Как только он стал доступен, непроверенное значение означало бы задачу
 * на кого угодно, включая того, кого выставили за дверь.
 */
async function assignable(agentId: string): Promise<{ id: string; full_name: string }> {
  const hit = await one<{ id: string; full_name: string; status: string }>(
    'select id, full_name, status from agents where id = ?', agentId,
  );
  if (!hit) throw new NotFound('Такого агента нет');
  if (hit.status !== 'approved') {
    throw new Invalid('Этот агент не одобрен — задачу он не увидит');
  }
  return { id: hit.id, full_name: hit.full_name };
}

export async function listActivities(
  type: ActivityRow['entity_type'],
  id: string,
): Promise<ActivityRow[]> {
  await requireAgent();
  return all<ActivityRow>(
    `select * from activities where entity_type = ? and entity_id = ?
      order by coalesce(due_at, created_at) desc`,
    type, id,
  );
}

/** Личный список задач: свои незакрытые, по сроку. */
export async function myTasks(): Promise<ActivityRow[]> {
  const agent = await requireAgent();
  return all<ActivityRow>(
    `select * from activities
      where agent_id = ? and done = 0 and kind in ('task', 'showing')
      order by due_at is null, due_at`,
    agent.id,
  );
}

export type NewActivity = {
  kind: ActivityRow['kind'];
  entity_type: ActivityRow['entity_type'];
  entity_id: string;
  body?: string | null;
  due_at?: string | null;
  /**
   * Видна ли запись агентству. По умолчанию ДА: обычная заметка об
   * объекте — рабочее знание команды. Личная запись — осознанный выбор,
   * и в форме это галочка «только для себя».
   */
  is_shared?: boolean;
  /** Кому задача. По умолчанию себе. */
  agent_id?: string | null;
};

export async function createActivity(input: NewActivity): Promise<ActivityRow> {
  const agent = await requireAgent();
  await checkTarget(input.entity_type, input.entity_id);

  // Задача и показ без срока бессмысленны: напоминать не о чем.
  if ((input.kind === 'task' || input.kind === 'showing') && !input.due_at) {
    throw new Invalid('У задачи и показа должен быть срок');
  }

  // На коллегу поставить можно — агентство так и работает: «посмотри
  // объект вместо меня». Но только на одобренного, и значение проверяется,
  // а не берётся на слово.
  const owner = input.agent_id && input.agent_id !== agent.id
    ? (await assignable(input.agent_id)).id
    : agent.id;

  const id = newId();
  const at = now();

  await batch([
    stmt(
      `insert into activities (id, kind, entity_type, entity_id, agent_id, body,
                               due_at, done, is_shared, created_at, updated_at)
       values (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      id, input.kind, input.entity_type, input.entity_id, owner,
      (input.body ?? '').trim() || null, fromInput(input.due_at ?? null),
      flag(input.is_shared ?? true), at, at,
    ),
    auditStmt('activities', id, 'insert', agent.id, {
      kind: input.kind, entity_type: input.entity_type,
      // Кому поставлена, если не себе: в журнале должно быть видно, что
      // задачу выдал один, а делает другой.
      ...(owner === agent.id ? {} : { agent_id: { from: null, to: owner } }),
    }),
  ]);

  const row = await one<ActivityRow>('select * from activities where id = ?', id);
  if (!row) throw new NotFound('Активность не сохранилась');
  return row;
}

/** На сколько дней назад можно записать показ, забытый вовремя. */
export const SHOWING_BACK_DAYS = 6;

/**
 * Проведённый показ — одной записью, сразу сделанной.
 *
 * Через карточку это три шага: завести показ со сроком, найти его в ленте,
 * отметить. При плане в восемнадцать показов на неделю их просто не
 * записывали — к 29.12.2026 в базе не было ни одного.
 *
 * Только прошедший и не старше недели: назначенный ждёт в карточке, а
 * задним числом прошлую неделю не переписывают.
 */
export async function recordShowing(input: {
  object_id: string; ago?: number; note?: string | null;
}): Promise<{ id: string; at: string; week: number; counted: boolean }> {
  const agent = await requireAgent();
  await checkTarget('object', input.object_id);

  const ago = input.ago ?? 0;
  if (!Number.isInteger(ago) || ago < 0 || ago > SHOWING_BACK_DAYS) {
    throw new Invalid('Записать можно показ за последние семь дней');
  }
  const at = now();
  // Сегодняшний — сейчас, прошлый — в полдень того дня по Бишкеку: точного
  // часа никто не вспомнит, а день от этого не съедет.
  const day = new Date(Date.parse(at) + 6 * 3600_000 - ago * 86_400_000).toISOString().slice(0, 10);
  const when = ago === 0 ? at : new Date(`${day}T12:00:00+06:00`).toISOString();

  const id = newId();
  await batch([
    stmt(
      `insert into activities (id, kind, entity_type, entity_id, agent_id, body,
                               due_at, done, done_at, is_shared, created_at, updated_at)
       values (?, 'showing', 'object', ?, ?, ?, ?, 1, ?, 1, ?, ?)`,
      id, input.object_id, agent.id, (input.note ?? '').trim().slice(0, 1000) || null,
      when, when, at, at,
    ),
    auditStmt('activities', id, 'insert', agent.id, {
      kind: 'showing', entity_type: 'object', done_at: { from: null, to: when },
    }),
  ]);

  const from = periodStart('week', new Date(at)).toISOString();
  const week = await one<{ n: number }>(
    `select count(*) as n from activities
      where agent_id = ? and kind = 'showing' and done = 1 and done_at >= ?`,
    agent.id, from,
  );
  return { id, at: when, week: week?.n ?? 0, counted: when >= from };
}

/**
 * Отметить выполненной — и погасить напоминание.
 *
 * Гашение едет тем же батчем: иначе выполненная задача всё равно дёрнет
 * агента, потому что напоминание уже стояло в очереди.
 */
export async function setActivityDone(id: string, done: boolean): Promise<ActivityRow> {
  const agent = await requireAgent();

  const before = await one<ActivityRow>('select * from activities where id = ?', id);
  if (!before) throw new NotFound('Активность не найдена');

  if (before.agent_id !== agent.id && !(await isAdmin())) {
    throw new Forbidden('Закрыть задачу может тот, на ком она, или админ');
  }

  const at = now();
  const writes = [
    stmt('update activities set done = ?, done_at = ?, updated_at = ? where id = ?',
      flag(done), done ? at : null, at, id),
    auditStmt('activities', id, 'update', agent.id,
      { done: { from: bool(before.done), to: done } }),
  ];

  if (done) {
    writes.push(stmt(
      `update notifications set status = 'cancelled'
        where activity_id = ? and status in ('pending', 'sending')`,
      id,
    ));
  }

  await batch(writes);

  const row = await one<ActivityRow>('select * from activities where id = ?', id);
  if (!row) throw new NotFound('Активность не найдена');
  return row;
}

/**
 * Исправить свою заметку.
 *
 * Только автор, и админ тоже нет: заметка подписана именем, и чужая правка
 * была бы словами, которых человек не говорил. Удалить её админ может.
 *
 * Прежний текст в журнал не пишем: чаще всего исправляют как раз лишнее —
 * вписанный по ошибке телефон, — и копия в журнале свела бы правку на нет.
 */
export async function editNote(id: string, body: string): Promise<ActivityRow> {
  const agent = await requireAgent();
  const before = await visibleNote(id, agent.id);
  if (before.agent_id !== agent.id) throw new Forbidden('Исправить заметку может только её автор');

  const text = body.trim();
  if (!text) throw new Invalid('Заметка не может быть пустой. Если она не нужна, удалите её');
  if (text === before.body) return before;

  const at = now();
  await batch([
    stmt('update activities set body = ?, edited_at = ?, updated_at = ? where id = ?',
      text, at, at, id),
    auditStmt('activities', id, 'update', agent.id,
      { edited_at: { from: before.edited_at, to: at } }),
  ]);
  return { ...before, body: text, edited_at: at, updated_at: at };
}

/**
 * Закрепить заметку над лентой или снять.
 *
 * Может каждый, кому она видна: «внесли задаток» важно всей команде, а не
 * только тому, кто это записал.
 */
export async function pinNote(id: string, pinned: boolean): Promise<ActivityRow> {
  const agent = await requireAgent();
  const before = await visibleNote(id, agent.id);
  if ((before.pinned_at !== null) === pinned) return before;

  const at = now();
  const to = pinned ? at : null;
  await batch([
    stmt('update activities set pinned_at = ?, updated_at = ? where id = ?', to, at, id),
    auditStmt('activities', id, 'update', agent.id,
      { pinned_at: { from: before.pinned_at, to } }),
  ]);
  return { ...before, pinned_at: to, updated_at: at };
}

/** Заметка, если спрашивающий её видит. Чужая личная — «не найдена». */
async function visibleNote(id: string, me: string): Promise<ActivityRow> {
  const row = await one<ActivityRow>(
    `select a.* from activities a where a.id = ?2 and (${ACTIVITY_VISIBLE})`, me, id,
  );
  if (!row) throw new NotFound('Заметка не найдена');
  if (row.kind !== 'note') throw new Invalid('Закрепить и исправить можно только заметку');
  return row;
}

export async function deleteActivity(id: string): Promise<void> {
  const agent = await requireAgent();

  const before = await one<ActivityRow>('select * from activities where id = ?', id);
  if (!before) throw new NotFound('Активность не найдена');

  if (before.agent_id !== agent.id && !(await isAdmin())) {
    throw new Forbidden('Удалить запись может тот, на ком она, или админ');
  }

  await batch([
    // Напоминание живёт ровно столько, сколько задача: каскад снимет его сам.
    stmt('delete from activities where id = ?', id),
    auditStmt('activities', id, 'delete', agent.id, { kind: before.kind }),
  ]);
}

/**
 * Передать задачу коллеге.
 *
 * Передаёт тот, на ком она сейчас, или админ — то же правило, что у
 * закрытия и удаления. Иначе задачу можно спихнуть любому: пришёл, нашёл
 * чужую запись, переписал владельца.
 *
 * ГЛАВНОЕ здесь — напоминание. Оно хранит агента отдельной колонкой, и
 * при смене владельца задачи оставшееся в очереди напоминание ушло бы
 * ПРЕЖНЕМУ: он получает «позвоните клиенту» по задаче, которой у него
 * больше нет, а новый владелец не получает ничего. Поэтому очередь
 * переписывается тем же батчем, а не отдельным вызовом после.
 */
export async function reassignActivity(id: string, toAgentId: string): Promise<ActivityRow> {
  const agent = await requireAgent();

  const before = await one<ActivityRow>('select * from activities where id = ?', id);
  if (!before) throw new NotFound('Активность не найдена');

  if (before.agent_id !== agent.id && !(await isAdmin())) {
    throw new Forbidden('Передать запись может тот, на ком она, или админ');
  }

  const to = await assignable(toAgentId);

  // Передача себе же — не ошибка, но и не событие: записывать в журнал
  // нечего, и напоминание трогать незачем.
  if (to.id === before.agent_id) return before;

  const at = now();

  await batch([
    stmt('update activities set agent_id = ?, updated_at = ? where id = ?',
      to.id, at, id),
    // Напоминание едет за задачей. Только ещё не отправленное: у
    // отправленного агент — это факт о прошлом, и переписывать его значило
    // бы подделывать историю.
    stmt(
      `update notifications set agent_id = ?
        where activity_id = ? and status in ('pending', 'sending')`,
      to.id, id,
    ),
    auditStmt('activities', id, 'update', agent.id,
      { agent_id: { from: before.agent_id, to: to.id } }),
  ]);

  const row = await one<ActivityRow>('select * from activities where id = ?', id);
  if (!row) throw new NotFound('Активность не найдена');
  return row;
}
