import { loginByTelegram } from '@/lib/db/telegram-auth';
import { Forbidden } from '@/lib/db/errors';
import { safeNext } from '@/lib/next-param';

/**
 * Вход по подписи Telegram.
 *
 * POST, а не GET: initData — это подпись, пускающая в кабинет. В адресе
 * она осела бы в журналах сервера, в истории браузера и в заголовке
 * Referer на каждой чужой картинке со страницы.
 *
 * Маршрут, а не серверное действие: cookie ставится здесь же, а странице
 * входа нужен простой ответ «получилось или нет», чтобы увести дальше.
 */
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  let body: { initData?: unknown; next?: unknown };
  try {
    body = await request.json() as typeof body;
  } catch {
    return Response.json({ error: 'Нечитаемый запрос.' }, { status: 400 });
  }

  const initData = typeof body.initData === 'string' ? body.initData : '';
  if (!initData) {
    return Response.json({ error: 'Нет подписи Telegram.' }, { status: 400 });
  }

  try {
    const agent = await loginByTelegram(initData);
    const next = safeNext(typeof body.next === 'string' ? body.next : '');
    const target = agent.status === 'approved' ? next : '/cabinet';
    return Response.json({ ok: true, target });
  } catch (e) {
    // 401, а не 500: не сошлась подпись или некому открывать — это
    // обычный отказ, а не поломка, и страница входа покажет его текст.
    const reason = e instanceof Forbidden
      ? e.message
      : 'Не удалось войти через Telegram.';
    return Response.json({ error: reason }, { status: 401 });
  }
}
