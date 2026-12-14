import 'server-only';
import { cookies } from 'next/headers';
import { env } from 'cloudflare:workers';
import { from_now, now, one, run } from './sql';
import { randomToken, sha256 } from './hash';
import { Forbidden } from './errors';
import { reviewPasswordUsable, samePassword } from '../review-pass';

/**
 * Вход для проверяющих Meta.
 *
 * Зачем: Meta проверяет право threads_keyword_search своими тестовыми
 * аккаунтами и отклоняет всю заявку, если проверяющий не смог войти. В
 * кабинет агентов он не войдёт — там вход по ссылке на почту агента.
 *
 * ЧТО ОТКРЫВАЕТ ЭТОТ ВХОД: только страницу /review/threads — поиск по
 * Threads от имени аккаунта, который проверяющий сам подключил. Ни CRM, ни
 * заявки, ни боевой аккаунт Threads отсюда не видны: сессия проверяющего
 * не агент, и requireAgent её не узнает.
 *
 * КАК ЗАКРЫТЬ: удалить секрет REVIEW_PASSWORD у Worker'а. Без него не
 * откроется ни новый вход, ни уже открытая сессия — пароль проверяется на
 * каждом запросе, а не только при входе.
 */

export const REVIEW_COOKIE = 'lt_review';

/** Неделя: проверка в Meta идёт днями, но не месяцами. */
const REVIEW_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type ReviewEnv = {
  REVIEW_PASSWORD?: string;
  THREADS_APP_ID?: string;
  THREADS_APP_SECRET?: string;
};

function reviewEnv(): ReviewEnv {
  return env as unknown as ReviewEnv;
}

/** Открыт ли вход проверяющих вообще. */
export function reviewOpen(): boolean {
  return reviewPasswordUsable(reviewEnv().REVIEW_PASSWORD);
}

/**
 * Приложение Threads для подключения со страницы проверяющих.
 *
 * Секрет берётся из настроек Worker'а, а не из формы: проверяющий его не
 * знает и знать не должен. В базу он не попадает.
 */
export function reviewThreadsApp(): { appId: string; appSecret: string } | null {
  const appId = reviewEnv().THREADS_APP_ID?.trim();
  const appSecret = reviewEnv().THREADS_APP_SECRET?.trim();
  return appId && appSecret ? { appId, appSecret } : null;
}

/** Вход по паролю. false — пароль не тот или вход закрыт. */
export async function startReviewSession(password: string): Promise<boolean> {
  const configured = reviewEnv().REVIEW_PASSWORD;
  if (!reviewPasswordUsable(configured) || !samePassword(password, configured)) return false;

  const token = randomToken();
  await run(
    'insert into review_sessions (token_hash, created_at, expires_at) values (?, ?, ?)',
    await sha256(token), now(), from_now(REVIEW_TTL_MS),
  );

  const jar = await cookies();
  jar.set(REVIEW_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: Math.floor(REVIEW_TTL_MS / 1000),
  });
  return true;
}

/** Вошёл ли проверяющий в этом запросе. */
export async function isReviewer(): Promise<boolean> {
  if (!reviewOpen()) return false;

  const token = (await cookies()).get(REVIEW_COOKIE)?.value;
  if (!token) return false;

  const row = await one<{ token_hash: string }>(
    'select token_hash from review_sessions where token_hash = ? and expires_at > ?',
    await sha256(token), now(),
  );
  return row !== null;
}

export async function requireReviewer(): Promise<void> {
  if (!(await isReviewer())) throw new Forbidden('Sign in first');
}

export async function endReviewSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(REVIEW_COOKIE)?.value;
  if (token) await run('delete from review_sessions where token_hash = ?', await sha256(token));
  jar.delete(REVIEW_COOKIE);
}

// ---------------------------------------------------------------------------
// Аккаунт Threads проверяющего — отдельно от боевого threads_account.
// ---------------------------------------------------------------------------

export type ReviewAccount = { user_id: string; username: string | null; access_token: string; expires_at: string };

export async function reviewAccount(): Promise<ReviewAccount | null> {
  await requireReviewer();
  return one<ReviewAccount>(
    'select user_id, username, access_token, expires_at from threads_review_account where singleton = 1',
  );
}

export async function saveReviewAccount(input: {
  userId: string;
  username: string | null;
  token: string;
  expiresInSec: number;
}): Promise<void> {
  await requireReviewer();
  const at = now();
  await run(
    `insert into threads_review_account (singleton, user_id, username, access_token, expires_at, updated_at)
     values (1, ?, ?, ?, ?, ?)
     on conflict (singleton) do update set
       user_id = excluded.user_id, username = excluded.username,
       access_token = excluded.access_token, expires_at = excluded.expires_at,
       updated_at = excluded.updated_at`,
    input.userId, input.username, input.token,
    new Date(Date.now() + input.expiresInSec * 1000).toISOString(), at,
  );
}

export async function forgetReviewAccount(): Promise<void> {
  await requireReviewer();
  await run('delete from threads_review_account where singleton = 1');
}
