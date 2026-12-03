import { GONE_CHECKS_PER_RUN, verifyGone } from '@/lib/market/gone';
import { denyCron } from '@/lib/cron-auth';

export const dynamic = 'force-dynamic';

/**
 * Поимённая проверка исчезнувших объявлений. Частое расписание.
 *
 * Здесь только пропуск и ответ: что считать исчезнувшим и почему
 * проверка идёт порциями — в lib/market/gone.ts.
 *
 * Молчание площадки ошибкой маршрута НЕ является: в отчёте оно стоит
 * отдельным числом `unknown`, и строки остаются живыми. Ошибкой 500
 * остаётся только наша поломка.
 */
export async function GET(request: Request) {
  const denied = denyCron(request);
  if (denied) return Response.json({ error: denied }, { status: 401 });

  try {
    return Response.json(await verifyGone(GONE_CHECKS_PER_RUN));
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'ошибка проверки объявлений' },
      { status: 500 },
    );
  }
}
