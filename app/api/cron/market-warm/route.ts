import { denyCron } from '@/lib/cron-auth';
import { warmMarketViews } from '@/lib/db/market-cache';

export const dynamic = 'force-dynamic';

/**
 * Досчитать рынок по объектам, у которых его нет или он устарел.
 *
 * Раньше это случалось при открытии карточки, и платил за это агент:
 * пересчёт перебирает 28 тысяч объявлений, а база живёт в Калифорнии.
 * Теперь считает расписание, когда никто не ждёт.
 *
 * По нескольку за прогон: перебор тяжёлый, а прогон делит время с
 * другими задачами. Отстающих десятки, не тысячи, — за час разберёт
 * всех.
 */
export async function GET(request: Request) {
  const denied = denyCron(request);
  if (denied) return Response.json({ error: denied }, { status: 401 });

  try {
    return Response.json(await warmMarketViews(4));
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'ошибка досчёта рынка' },
      { status: 500 },
    );
  }
}
