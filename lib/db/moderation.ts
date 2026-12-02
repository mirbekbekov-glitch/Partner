import 'server-only';
import { all, batch, now, one, run, stmt } from './sql';
import { auditStmt } from './audit';
import { Forbidden, NotFound } from './errors';

/**
 * Модерация новичков из Telegram: кто ждёт одобрения и кто вправе решать.
 *
 * Зачем в боте то, что уже есть в кабинете. Регистрация агента — это
 * ожидание живого человека: пока админ не откроет кабинет, новичок не
 * может работать. Кабинет открывают раз в день, чат читают постоянно.
 * Решение в один тап там, где пришло извещение, сокращает ожидание с
 * суток до минут — это и есть вся затея.
 *
 * ГРАНИЦА БЕЗОПАСНОСТИ. Остальной площадке права даёт сессия
 * (requireAdmin в agents.ts). У обработчика бота сессии нет вовсе:
 * Telegram присылает идентификатор отправителя, а не cookie. Поэтому
 * здесь своя проверка, и она обязана быть не слабее:
 *
 *   — решать может только агент с role = 'admin' И status = 'approved';
 *   — он опознаётся по telegram_id, который приходит ОТ Telegram, а не
 *     от человека, и подделать его нельзя;
 *   — решение допускается ТОЛЬКО по агенту в состоянии 'pending'.
 *
 * Последнее ограничение несущее. Из чата нельзя заблокировать
 * работающего агента, разжаловать админа или тронуть кого угодно, кроме
 * новичка в очереди: кнопка под извещением решает ровно тот вопрос, под
 * которым нарисована, и никакой другой. Полная админка остаётся в
 * кабинете, за сессией.
 */

export type PendingNotice = {
  agent_id: string;
  body: string;
};

/** Кому уходят извещения: админы с привязанным Telegram. */
export async function moderationAdmins(): Promise<number[]> {
  const rows = await all<{ telegram_id: number }>(
    `select telegram_id from agents
      where role = 'admin' and status = 'approved' and telegram_id is not null`,
  );

  return rows
    .map((row) => Number(row.telegram_id))
    .filter((id) => Number.isFinite(id) && id !== 0);
}

/** Новички, о которых ещё не говорили. */
export async function pendingAgents(): Promise<PendingNotice[]> {
  const rows = await all<{
    id: string; full_name: string; email: string | null; phone: string | null;
    created_at: string;
  }>(
    `select id, full_name, email, phone, created_at
       from agents
      where status = 'pending' and pending_notified_at is null
      order by created_at`,
  );

  return rows.map((row) => ({
    agent_id: row.id,
    body: [
      'Новый агент ждёт одобрения',
      `Имя: ${row.full_name}`,
      `Почта: ${row.email ?? 'не указана'}`,
      `Телефон: ${row.phone ?? 'не указан'}`,
    ].join('\n'),
  }));
}

/** Отметка об извещении. Ставится ПОСЛЕ удачной отправки хотя бы одному. */
export async function markAgentNoticed(agentId: string): Promise<void> {
  await run('update agents set pending_notified_at = ? where id = ?', now(), agentId);
}

export type Decision = 'approve' | 'reject';

export type DecisionResult = {
  /** Имя новичка — для текста, который заменит кнопки. */
  name: string;
  /** Имя решившего: второй админ должен видеть, кто закрыл вопрос. */
  by: string;
  decision: Decision;
};

/**
 * Решение по новичку, принятое из чата.
 *
 * Отказ — это 'blocked', а не удаление: запись о том, что человек
 * приходил и получил отказ, нужна, иначе он зарегистрируется снова, и
 * админ будет решать тот же вопрос заново, не помня первого раза.
 *
 * Повторное нажатие (второй админ или тот же, дважды) получает Conflict
 * через NotFound: агента в состоянии 'pending' уже нет. Так и должно
 * быть — вопрос закрыт, и переигрывать его кнопкой нельзя.
 */
export async function decideAgent(
  agentId: string, byTelegramId: number, decision: Decision,
): Promise<DecisionResult> {
  const admin = await one<{ id: string; full_name: string }>(
    `select id, full_name from agents
      where telegram_id = ? and role = 'admin' and status = 'approved'`,
    byTelegramId,
  );
  if (!admin) throw new Forbidden('Решать по заявкам может только администратор площадки');

  const target = await one<{ id: string; full_name: string }>(
    `select id, full_name from agents where id = ? and status = 'pending'`,
    agentId,
  );
  if (!target) throw new NotFound('Этот вопрос уже закрыт');

  const status = decision === 'approve' ? 'approved' : 'blocked';
  const at = now();

  await batch([
    stmt(
      // Состояние в условии не для красоты: между чтением и записью мог
      // успеть второй админ, и тогда его решение переписывать нельзя.
      `update agents set status = ?, updated_at = ? where id = ? and status = 'pending'`,
      status, at, agentId,
    ),
    auditStmt('agents', agentId, 'update', admin.id, {
      status: { from: 'pending', to: status },
      // Канал в журнале нужен: решение из чата и решение из кабинета
      // проходят разные проверки прав, и различать их потом важно.
      via: { from: null, to: 'telegram' },
    }),
  ]);

  return { name: target.full_name, by: admin.full_name, decision };
}
