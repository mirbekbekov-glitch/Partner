import { watchHouse } from '@/lib/market/house-watch';
import { denyCron } from '@/lib/cron-auth';

export const dynamic = 'force-dynamic';

/** Сверка наших объектов с house.kg. Частое расписание, порциями. */
export async function GET(request: Request) {
  const denied = denyCron(request);
  if (denied) return Response.json({ error: denied }, { status: 401 });

  try {
    return Response.json(await watchHouse());
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'ошибка сверки с house.kg' },
      { status: 500 },
    );
  }
}
