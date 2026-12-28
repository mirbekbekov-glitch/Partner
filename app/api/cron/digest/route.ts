import { dailyDigests, markDigestSent } from '@/lib/db/digest';
import { denyCron } from '@/lib/cron-auth';
import { sendTelegram } from '@/lib/telegram-send';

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

  for (const d of digests) {
    const error = await sendTelegram(d.telegram_id, d.body);
    if (error) {
      failed++;
      reasons[error] = (reasons[error] ?? 0) + 1;
      console.error('сводка не доставлена', d.agent_id, error);
      // Отметку НЕ ставим: недоставленная сводка должна уйти следующим
      // прогоном, а не считаться отправленной.
      continue;
    }
    delivered.push(d.agent_id);
    sent++;
  }

  await markDigestSent(delivered);

  return Response.json({
    собрано: digests.length, отправлено: sent, неудачи: failed, reasons,
  });
}
