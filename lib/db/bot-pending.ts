import 'server-only';
import { now, one, run } from './sql';

/**
 * ПАМЯТЬ БОТА МЕЖДУ СООБЩЕНИЕМ И НОМЕРОМ.
 *
 * Без сессии: пишет обработчик Telegram, у которого агента нет и быть не
 * может. Поэтому здесь нет ни владельца, ни журнала правок — это не
 * запись CRM, а записка на полях, живущая несколько минут.
 */

/** Запомнить обращение. Новое сообщение заменяет прежнее: разговор один. */
export async function rememberBotText(
  tgUserId: number, text: string, name: string,
): Promise<void> {
  await run(
    `insert into bot_pending (tg_user_id, text, name, created_at)
     values (?, ?, ?, ?)
     on conflict (tg_user_id) do update set
       text = excluded.text, name = excluded.name, created_at = excluded.created_at`,
    String(tgUserId), text.slice(0, 2000), name.slice(0, 120), now(),
  );
}

/**
 * Забрать обращение и стереть записку.
 *
 * Забрать и стереть — одним шагом: оставленная записка привязала бы
 * старый текст к следующему номеру того же человека.
 */
export async function takeBotText(
  tgUserId: number,
): Promise<{ text: string | null; name: string | null }> {
  const id = String(tgUserId);
  const row = await one<{ text: string | null; name: string | null }>(
    'select text, name from bot_pending where tg_user_id = ?', id,
  );
  await run('delete from bot_pending where tg_user_id = ?', id);
  return { text: row?.text ?? null, name: row?.name ?? null };
}
