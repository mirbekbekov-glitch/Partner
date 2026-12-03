import { importOwnListings } from '@/lib/db/house-import';
import { denyCron } from '@/lib/cron-auth';

export const dynamic = 'force-dynamic';

/**
 * Перенос своих объявлений с house.kg в кабинет. Суточное расписание.
 *
 * Здесь только пропуск и ответ — что переносить и как, решает
 * lib/db/house-import.ts. То же разделение, что у переноса со старого
 * сайта и у обхода площадки: решение проверяемо тестами, маршрут нет.
 *
 * Идёт ПОСЛЕ обхода рынка и зависит от него: свои объявления берутся из
 * того списка, что собрал проход по дилеру. До первого обхода переносить
 * нечего, и это не ошибка, а «ещё нет данных».
 *
 * Недоступность площадки — НЕ ошибка маршрута, как и у обхода: страница
 * объявления не ответила, объявление осталось в очереди и приедет
 * следующим прогоном. Ошибкой 500 остаётся только наша поломка.
 */
export async function GET(request: Request) {
  const denied = denyCron(request);
  if (denied) return Response.json({ error: denied }, { status: 401 });

  try {
    return Response.json(await importOwnListings());
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'ошибка переноса объявлений' },
      { status: 500 },
    );
  }
}
