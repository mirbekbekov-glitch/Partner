import { cookies } from 'next/headers';
import { connectThreads } from '@/lib/db/threads';
import { exchangeCode, exchangeToken } from '@/lib/threads/api';
import { siteUrl } from '@/lib/site';
import { CALLBACK_PATH, OAUTH_COOKIE, readOauthCookie } from '@/lib/threads/oauth';
import { reviewCallback } from './review';

export const dynamic = 'force-dynamic';

/**
 * Возврат из окна авторизации Threads.
 *
 * Сюда площадка приводит человека после того, как он разрешил права.
 * Дальше три шага подряд, и откладывать их нельзя: код живёт час и годен
 * один раз.
 *
 *   код → короткий токен (час) → долгий токен (60 дней) → запись.
 *
 * ПОЧЕМУ ЗДЕСЬ, А НЕ В ФОРМЕ С РУЧНЫМ ТОКЕНОМ. Права в Threads выдаются
 * вместе с токеном и добавить их потом нельзя. Токен, добытый руками,
 * легко оказывается с одним `threads_basic` — так и вышло на боевом 3
 * декабря 2026. Окно авторизации просит права списком, то есть ошибиться
 * в нём нечем.
 *
 * СЕКРЕТ ПРИЛОЖЕНИЯ не сохраняется. Он нужен ровно на один обмен и
 * приходит сюда в cookie, которую поставила форма: httpOnly, на десять
 * минут, и она удаляется здесь же. Секрет приложения — это власть над
 * приложением целиком, и хранить его ради однократного обмена незачем.
 *
 * ПРОВЕРКА ПРАВ ДОСТУПА остаётся обычной: запись делает connectThreads, а
 * он начинается с requireAdmin. Этот маршрут открывает браузер админа,
 * его сессия при нём, и постороннему здесь записать нечего.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const back = (message: string) =>
    Response.redirect(siteUrl(`/cabinet/admin/threads?threads=${encodeURIComponent(message)}`), 303);

  // Подключение со страницы проверяющих Meta идёт своим путём и пишет
  // в свою таблицу: см. ./review.ts. Боевой аккаунт оно не трогает.
  const review = await reviewCallback(url);
  if (review) return review;

  const jar = await cookies();
  const saved = readOauthCookie(jar.get(OAUTH_COOKIE)?.value ?? null);
  jar.delete(OAUTH_COOKIE);

  // Отказ самого человека в окне авторизации — не ошибка: он передумал.
  const denied = url.searchParams.get('error_description') ?? url.searchParams.get('error');
  if (denied) return back(`Threads: ${denied}`);

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');

  if (!saved) return back('Подключение не завершено: срок ожидания вышел, начните заново.');
  if (!code) return back('Threads не передал код авторизации.');

  // Состояние сверяется обязательно: без него чужая ссылка могла бы
  // привести сюда чужой код и подменить аккаунт.
  if (!state || state !== saved.state) {
    return back('Подключение не завершено: метка запроса не совпала.');
  }

  const redirectUri = siteUrl(CALLBACK_PATH);

  const short = await exchangeCode({
    appId: saved.appId, appSecret: saved.appSecret, code, redirectUri,
  });
  if (!short.ok) return back(`Обмен кода не удался. ${short.error}`);

  const long = await exchangeToken(short.data.token, saved.appSecret);
  if (!long.ok) return back(`Долгий токен не выдан. ${long.error}`);

  try {
    const saved_ = await connectThreads({
      userId: short.data.userId,
      token: long.data.token,
      expiresInSec: long.data.expiresIn,
    });
    return back(
      `Подключено${saved_.username ? `: @${saved_.username}` : ''}. `
      + `Токен действует до ${saved_.expires_at.slice(0, 10)}. Проверьте права токена.`,
    );
  } catch (e) {
    return back(e instanceof Error ? e.message : 'Запись доступа не удалась.');
  }
}
