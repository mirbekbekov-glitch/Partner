'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  endReviewSession, forgetReviewAccount, requireReviewer, reviewThreadsApp, startReviewSession,
} from '@/lib/db/review';
import { authorizeUrl, SEARCH_SCOPE } from '@/lib/threads/api';
import { CALLBACK_PATH } from '@/lib/threads/oauth';
import { siteUrl } from '@/lib/site';
import { REVIEW_OAUTH_COOKIE } from '../api/threads/callback/review';

export type ReviewSaid = { ok: boolean; text: string } | null;

/** Вход проверяющего по паролю. Ответ одинаков для неверного пароля и закрытого входа. */
export async function reviewLogin(_prev: ReviewSaid, form: FormData): Promise<ReviewSaid> {
  const ok = await startReviewSession(String(form.get('password') ?? ''));
  if (!ok) return { ok: false, text: 'Wrong password.' };
  redirect('/review/threads');
}

export async function reviewLogout(): Promise<void> {
  await endReviewSession();
  redirect('/review');
}

/**
 * Начало подключения Threads для проверяющего.
 *
 * Просим ровно два права, которые идут на проверку: threads_basic и
 * threads_keyword_search. Права на публикацию здесь не нужны — страница
 * проверяющих ничего не публикует.
 */
export async function startReviewOauth(_prev: ReviewSaid): Promise<ReviewSaid> {
  await requireReviewer();
  const app = reviewThreadsApp();
  if (!app) return { ok: false, text: 'The Threads app is not configured on the server yet.' };

  const state = crypto.randomUUID();
  (await cookies()).set(REVIEW_OAUTH_COOKIE, state, {
    httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 10 * 60,
  });

  const url = new URL(authorizeUrl({
    appId: app.appId, state, withSearch: true, redirectUri: siteUrl(CALLBACK_PATH),
  }));
  url.searchParams.set('scope', ['threads_basic', SEARCH_SCOPE].join(','));
  return { ok: true, text: url.toString() };
}

export async function disconnectReview(): Promise<void> {
  await forgetReviewAccount();
  redirect('/review/threads?msg=' + encodeURIComponent('Threads account disconnected.'));
}
