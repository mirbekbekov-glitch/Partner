import { siteHealth } from '@/lib/db/health';
import { moderationAdmins } from '@/lib/db/moderation';
import { denyCron } from '@/lib/cron-auth';
import { sendTelegram } from '@/lib/telegram-send';

export const dynamic = 'force-dynamic';

/**
 * Обход площадки. Суточное расписание.
 *
 * Почему раз в сутки, а не каждые четверть часа. Отметки «уже сообщали» у
 * тревоги нет, и заводить её ради этого незачем: при частом расписании
 * сломанная площадка слала бы админу одно и то же сообщение 96 раз в
 * день, и читать его перестали бы к обеду — то есть надзор превратился бы
 * в шум, а шум не замечают. Раз в сутки означает одно письмо в день, пока
 * не починено, и обнаружение в пределах суток. Та поломка, ради которой
 * это написано, прожила месяцы.
 *
 * Молчание — это «всё в порядке». Ежедневное «проверено, всё хорошо» к
 * тому же обеду стало бы таким же шумом, и на его фоне сообщение о
 * поломке потерялось бы ровно так же.
 */
export async function GET(request: Request) {
  const denied = denyCron(request);
  if (denied) return Response.json({ error: denied }, { status: 401 });

  const health = await siteHealth();

  if (health.problems.length === 0) {
    return Response.json({ ok: true, checked: health.checked, problems: [] });
  }

  const admins = await moderationAdmins();
  const body = [
    '⚠️ Площадка: что-то молча сломалось',
    '',
    ...health.problems.map((p) => `• ${p}`),
  ].join('\n');

  let sent = 0;
  const reasons: Record<string, number> = {};

  for (const admin of admins) {
    const error = await sendTelegram(admin, body);
    if (error) reasons[error] = (reasons[error] ?? 0) + 1;
    else sent++;
  }

  // Итог отдаётся целиком и в ответе маршрута: если тревога не ушла
  // (некому или Telegram отказал), о поломке должно быть видно хотя бы по
  // журналу расписания.
  return Response.json({
    ok: false,
    checked: health.checked,
    problems: health.problems,
    admins: admins.length,
    sent,
    reasons,
  });
}
