import { markAgentNoticed, moderationAdmins, pendingAgents } from '@/lib/db/moderation';
import { denyCron } from '@/lib/cron-auth';
import { sendTelegramButtons } from '@/lib/telegram-send';

export const dynamic = 'force-dynamic';

/**
 * Извещение админов о новичках. Частое расписание, каждые 15 минут.
 *
 * Почему не прямо при регистрации: поход в Telegram добавил бы к
 * ожиданию человека чужую сеть, которая вправе молчать полминуты, а
 * решение админа всё равно не мгновенное. Четверть часа здесь ничего не
 * стоит и ничем не рискует — это один запрос в свою же базу.
 *
 * Отметка ставится ПОСЛЕ удачной отправки хотя бы одному админу. Иначе
 * первая же сетевая неудача похоронила бы новичка насовсем: отметка
 * стоит, а извещения никто не видел.
 */
export async function GET(request: Request) {
  const denied = denyCron(request);
  if (denied) return Response.json({ error: denied }, { status: 401 });

  const waiting = await pendingAgents();
  if (waiting.length === 0) return Response.json({ pending: 0, sent: 0 });

  const admins = await moderationAdmins();
  if (admins.length === 0) {
    // Отметку НЕ ставим: некому решать — значит, вопрос не задан, и
    // следующий прогон обязан попробовать снова.
    return Response.json({ pending: waiting.length, sent: 0, admins: 0 });
  }

  let sent = 0;
  const reasons: Record<string, number> = {};

  for (const notice of waiting) {
    let delivered = 0;

    for (const admin of admins) {
      const error = await sendTelegramButtons(admin, notice.body, [
        { text: '✅ Одобрить', data: `agent:approve:${notice.agent_id}` },
        { text: '🚫 Отклонить', data: `agent:reject:${notice.agent_id}` },
      ]);

      if (error) reasons[error] = (reasons[error] ?? 0) + 1;
      else delivered++;
    }

    if (delivered > 0) {
      await markAgentNoticed(notice.agent_id);
      sent++;
    }
  }

  return Response.json({
    pending: waiting.length,
    admins: admins.length,
    sent,
    reasons,
  });
}
