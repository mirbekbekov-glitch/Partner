import { cookies } from 'next/headers';
import { isReviewer, reviewThreadsApp, saveReviewAccount } from '@/lib/db/review';
import { exchangeCode, exchangeToken, whoAmI } from '@/lib/threads/api';
import { siteUrl } from '@/lib/site';
import { CALLBACK_PATH } from '@/lib/threads/oauth';

/**
 * Возврат из окна авторизации Threads для проверяющих Meta.
 *
 * Адрес возврата тот же, что у кабинета: второй адрес пришлось бы вписывать
 * в настройки приложения Meta, а лишний шаг там — лишняя причина, по
 * которой подключение не заработает. Различаются возвраты по своей cookie:
 * её ставит только страница проверяющих.
 *
 * Аккаунт записывается в threads_review_account, а не в боевой
 * threads_account: боевой аккаунт проверяющий не заменит.
 */
export const REVIEW_OAUTH_COOKIE = 'threads_review_oauth';

export async function reviewCallback(url: URL): Promise<Response | null> {
  const jar = await cookies();
  const state = jar.get(REVIEW_OAUTH_COOKIE)?.value;
  if (!state) return null;
  jar.delete(REVIEW_OAUTH_COOKIE);

  const back = (message: string) =>
    Response.redirect(siteUrl(`/review/threads?msg=${encodeURIComponent(message)}`), 303);

  if (!(await isReviewer())) return Response.redirect(siteUrl('/review'), 303);

  const denied = url.searchParams.get('error_description') ?? url.searchParams.get('error');
  if (denied) return back(`Threads: ${denied}`);

  const code = url.searchParams.get('code');
  if (!code) return back('Threads did not return an authorization code.');
  if (url.searchParams.get('state') !== state) return back('The request check did not match. Please connect again.');

  const app = reviewThreadsApp();
  if (!app) return back('The Threads app is not configured on the server.');

  const short = await exchangeCode({ ...app, code, redirectUri: siteUrl(CALLBACK_PATH) });
  if (!short.ok) return back(`Code exchange failed: ${short.error}`);

  const long = await exchangeToken(short.data.token, app.appSecret);
  if (!long.ok) return back(`Long-lived token was not issued: ${long.error}`);

  const who = await whoAmI(long.data.token, short.data.userId);
  if (!who.ok) return back(`Threads did not accept the token: ${who.error}`);

  await saveReviewAccount({
    userId: who.data.id,
    username: who.data.username,
    token: long.data.token,
    expiresInSec: long.data.expiresIn,
  });
  return back(`Connected${who.data.username ? ` as @${who.data.username}` : ''}.`);
}
