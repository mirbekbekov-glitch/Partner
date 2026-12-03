/**
 * Короткая память между формой и возвратом из окна авторизации.
 *
 * Между нажатием «Подключить через Threads» и возвратом человек уходит на
 * чужой сайт, и нам надо пережить этот уход с тремя вещами: id приложения,
 * его секретом и меткой запроса. Класть их в базу незачем — через минуту
 * они не нужны, а секрет приложения не нужен вовсе никогда после обмена.
 *
 * Поэтому cookie: httpOnly (скрипт на странице её не достанет), secure,
 * SameSite=Lax (иначе она не доедет при возврате с чужого сайта), десять
 * минут жизни. Удаляется на возврате, удачном или нет.
 */

export const OAUTH_COOKIE = 'threads_oauth';

/** Десять минут: больше окно авторизации и не занимает. */
export const OAUTH_TTL_SEC = 10 * 60;

export type OauthStart = { appId: string; appSecret: string; state: string };

/** В cookie — base64url от JSON: в значении cookie не всякий символ можно. */
export function writeOauthCookie(value: OauthStart): string {
  const json = JSON.stringify(value);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Обратно. Негодная или чужая cookie — null, а не исключение. */
export function readOauthCookie(raw: string | null): OauthStart | null {
  if (!raw) return null;

  try {
    const base = raw.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(base + '='.repeat((4 - (base.length % 4)) % 4));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const value = JSON.parse(new TextDecoder().decode(bytes)) as Partial<OauthStart>;

    if (typeof value.appId !== 'string' || typeof value.appSecret !== 'string'
      || typeof value.state !== 'string' || !value.state) return null;

    return { appId: value.appId, appSecret: value.appSecret, state: value.state };
  } catch {
    return null;
  }
}

/**
 * Адрес возврата — с косой чертой в конце.
 *
 * В кабинете Meta поле со списком адресов приняло адрес только с чертой
 * на конце: без неё форма отказывалась сохраняться. Так и сохранилось —
 * `…/callback/`. Площадка потом сверяет адрес посимвольно и при обмене
 * кода, и при открытии окна, так что мы отдаём ровно сохранённый вид.
 *
 * Если адрес в кабинете когда-нибудь перепишут без черты, здесь надо
 * убрать её тем же днём, иначе подключение перестанет проходить.
 *
 * Сам маршрут живёт по адресу без черты; запрос с чертой приходит к нему
 * через 308 с сохранением строки запроса, так что код и метка не теряются.
 */
export const CALLBACK_PATH = '/api/threads/callback/';
