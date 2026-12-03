import { DEEP_PAGES_PER_RUN, crawlDeep } from '@/lib/market/deep';
import { denyCron } from '@/lib/cron-auth';

export const dynamic = 'force-dynamic';

/**
 * Глубокое чтение разделов house.kg порциями. Частое расписание.
 *
 * Здесь только пропуск и ответ: какой раздел читать и где кончается
 * раздел — в lib/market/deep.ts.
 *
 * Молчание площадки ошибкой маршрута НЕ является: в отчёте тогда стоит
 * `pages: 0`, а закладка остаётся на месте. Ошибкой 500 остаётся только
 * наша поломка.
 */
export async function GET(request: Request) {
  const denied = denyCron(request);
  if (denied) return Response.json({ error: denied }, { status: 401 });

  try {
    return Response.json(await crawlDeep(DEEP_PAGES_PER_RUN));
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'ошибка глубокого чтения' },
      { status: 500 },
    );
  }
}
