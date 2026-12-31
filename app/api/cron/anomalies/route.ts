import { watchAnomalies } from '@/lib/market/anomaly-watch';
import { denyCron } from '@/lib/cron-auth';

export const dynamic = 'force-dynamic';

/**
 * Ценовые аномалии: раз в сутки, утром. Что считается и кому уходит — в
 * lib/market/anomaly-watch.ts.
 *
 * Недоставленная карточка — ошибка маршрута: иначе в журнале молчащая
 * группа неотличима от дня без находок.
 */
export async function GET(request: Request) {
  const denied = denyCron(request);
  if (denied) return Response.json({ error: denied }, { status: 401 });

  try {
    const report = await watchAnomalies();
    return Response.json(report, { status: report.error ? 500 : 200 });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'аномалии не посчитались' },
      { status: 500 },
    );
  }
}
