import { teamDigest, teamDigestMessages } from './db/team-digest';
import { teamButton } from './digest-buttons';
import { editTelegramText } from './telegram-send';

/**
 * Переписать сводку по команде у администраторов — на месте.
 *
 * Сбой здесь не отменяет того, ради чего звали: отметка агента уже в
 * базе, и «Обновить» её покажет.
 */
export async function refreshTeamDigest(day: string): Promise<void> {
  const messages = await teamDigestMessages(day);
  if (messages.length === 0) return;
  const body = await teamDigest(day);
  for (const m of messages) {
    await editTelegramText(m.chat_id, m.message_id, body, [teamButton(day)]);
  }
}
