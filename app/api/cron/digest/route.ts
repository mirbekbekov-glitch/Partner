import {
  bishkekDay, dailyDigests, markDigestFailed, markDigestSent,
} from '@/lib/db/digest';
import { supportAdminIds } from '@/lib/db/support';
import { keepTeamDigest, teamDigest } from '@/lib/db/team-digest';
import { denyCron } from '@/lib/cron-auth';
import { sendTelegramButtons, sendTelegramKept } from '@/lib/telegram-send';
import { digestButton, teamButton } from '@/lib/digest-buttons';

export const dynamic = 'force-dynamic';

/**
 * Утренняя сводка: неразобранные звонки и задачи, каждому агенту свои,
 * одним сообщением.
 *
 * Своим расписанием, а не внутри суточного прогона напоминаний: тот
 * ходит в 09:07 UTC, то есть в три часа дня по Бишкеку, когда день уже
 * сложился. Сводку читают до работы, а не после неё.
 *
 * Маршрут ходит в базу без сессии агента и потому закрыт секретом.
 */
export async function GET(request: Request) {
  const denied = denyCron(request);
  if (denied) return Response.json({ error: denied }, { status: 401 });

  let digests: Awaited<ReturnType<typeof dailyDigests>> = [];
  try {
    digests = await dailyDigests();
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'сводки не собрались' },
      { status: 500 },
    );
  }

  let sent = 0;
  let failed = 0;
  const reasons: Record<string, number> = {};
  const delivered: string[] = [];
  const undelivered: Array<{ agent_id: string; error: string }> = [];
  const day = bishkekDay();

  for (const d of digests) {
    const error = await sendTelegramButtons(d.telegram_id, d.body, [digestButton(day)]);
    if (error) {
      failed++;
      reasons[error] = (reasons[error] ?? 0) + 1;
      console.error('сводка не доставлена', d.agent_id, error);
      // Отметка об отказе, а не об отправке: повторный прогон попробует
      // снова, а администратор увидит, что не дошло.
      undelivered.push({ agent_id: d.agent_id, error });
      continue;
    }
    delivered.push(d.agent_id);
    sent++;
  }

  await markDigestSent(delivered);
  await markDigestFailed(undelivered);

  // Сводка по команде — после личных, чтобы в ней уже стояло, кому дошло.
  // Её сбой личные сводки не отменяет: они уже ушли.
  let admins = 0;
  try {
    const body = await teamDigest(day);
    for (const chat of await supportAdminIds()) {
      const { error, messageId } = await sendTelegramKept(chat, body, [teamButton(day)]);
      if (error || messageId === null) {
        console.error('сводка по команде не доставлена', error);
        continue;
      }
      await keepTeamDigest(chat, day, messageId);
      admins++;
    }
  } catch (e) {
    console.error('сводка по команде', e);
  }

  return Response.json({
    собрано: digests.length, отправлено: sent, неудачи: failed, reasons,
    администраторам: admins,
  });
}
