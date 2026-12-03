import { denyCron } from '@/lib/cron-auth';
import { publishQueued, refreshThreadsToken, scanThreads } from '@/lib/threads/run';

export const dynamic = 'force-dynamic';

/**
 * Прогон по Threads: продлить токен, найти посты, ответить из очереди.
 *
 * Порядок не случаен. Продление ПЕРВЫМ: просроченный токен делает
 * бессмысленными оба следующих шага, а продлевается он только пока жив.
 * Поиск ВТОРЫМ: он безвреден и наполняет очередь. Отправка ПОСЛЕДНЕЙ, и
 * она сама решает, идти ли ей — если самостоятельная отправка в кабинете
 * выключена, прогон честно говорит об этом в отчёте и ничего не пишет
 * людям.
 *
 * Недоступность Threads — не ошибка маршрута, как и с house.kg: отчёт
 * говорит, чем ответила площадка, и отдаёт 200. Ошибкой 500 остаётся
 * только наша поломка.
 */
export async function GET(request: Request) {
  const denied = denyCron(request);
  if (denied) return Response.json({ error: denied }, { status: 401 });

  try {
    const token = await refreshThreadsToken();
    const scan = await scanThreads();
    const publish = await publishQueued();
    return Response.json({ token, scan, publish });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'ошибка прогона по Threads' },
      { status: 500 },
    );
  }
}
