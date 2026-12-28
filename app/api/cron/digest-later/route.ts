import {
  bishkekDay, dailyDigests, digestMarks, markDigestFailed, takeDueReminders,
} from '@/lib/db/digest';
import { denyCron } from '@/lib/cron-auth';
import { digestButtons } from '@/lib/digest-buttons';
import { refreshTeamDigest } from '@/lib/refresh-team-digest';
import { sendTelegram, sendTelegramButtons } from '@/lib/telegram-send';

export const dynamic = 'force-dynamic';

/**
 * «Напомнить позже»: сводка ещё раз, в то время, которое назвал агент.
 *
 * Собирается заново, а не повторяет утреннюю: к обеду часть звонков уже
 * разобрана, и список с ними читался бы как упрёк за сделанное.
 *
 * Раз в пять минут, одним запросом к своей базе; почти всегда — пусто.
 */
export async function GET(request: Request) {
  const denied = denyCron(request);
  if (denied) return Response.json({ error: denied }, { status: 401 });

  const due = await takeDueReminders();
  if (due.length === 0) return Response.json({ напомнили: 0 });

  const day = bishkekDay();
  let sent = 0;
  const undelivered: Array<{ agent_id: string; error: string }> = [];

  for (const who of due) {
    try {
      const [digest] = await dailyDigests(undefined, who.agent_id);
      const marks = await digestMarks(who.telegram_id, day);
      const error = digest
        ? await sendTelegramButtons(who.telegram_id, digest.body, digestButtons(day, marks ?? {}))
        // Просил напомнить — ответ нужен и тогда, когда напоминать не о чем.
        : await sendTelegram(who.telegram_id, '⏰ Вы просили напомнить. Всё разобрано, ничего не ждёт. Отличная работа!');
      if (error) undelivered.push({ agent_id: who.agent_id, error });
      else sent++;
    } catch (e) {
      undelivered.push({
        agent_id: who.agent_id, error: e instanceof Error ? e.message : 'не собралось',
      });
    }
  }

  if (undelivered.length > 0) console.error('напоминание не доставлено', undelivered);
  await markDigestFailed(undelivered);
  await refreshTeamDigest(day).catch((e) => console.error('сводка по команде', e));

  return Response.json({ напомнили: sent, неудачи: undelivered.length });
}
