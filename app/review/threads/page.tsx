import { redirect } from 'next/navigation';
import { isReviewer, reviewAccount } from '@/lib/db/review';
import { searchThreads } from '@/lib/threads/api';
import { classifyPost } from '@/lib/threads/classify';
import { DEAL_EN } from '@/lib/review-pass';
import { disconnectReview, reviewLogout } from '../actions';
import { Connect } from './Connect';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Liberterra · Threads keyword search', robots: { index: false } };

/**
 * Страница проверяющих Meta: подключение Threads и поиск по слову.
 *
 * По-английски, потому что её смотрят проверяющие Meta. Делает то же, что
 * поиск в кабинете агентов: находит публичные посты по слову и размечает
 * вид сделки. Найденное здесь НЕ сохраняется и никуда не отвечается —
 * результаты живут ровно до перезагрузки страницы.
 */
export default async function ReviewThreads({ searchParams }: {
  searchParams: Promise<{ q?: string; msg?: string }>;
}) {
  if (!(await isReviewer())) redirect('/review');

  const params = await searchParams;
  const q = (params.q ?? '').trim().slice(0, 100);
  const account = await reviewAccount();

  const found = account && q ? await searchThreads(account.access_token, q, { limit: 25 }) : null;

  return (
    <main className="wrap" lang="en" style={{ paddingBlock: 48, maxWidth: '80ch' }}>
      <h1>Threads keyword search</h1>
      <p className="sub">
        Liberterra is a real estate agency in Bishkek. Staff use this page to find public Threads
        posts from people who are looking for or offering housing.
      </p>

      {params.msg && <p role="status"><strong>{params.msg}</strong></p>}

      <section>
        <h2>1. Threads account</h2>
        {account ? (
          <>
            <p>
              Connected as <strong>@{account.username ?? account.user_id}</strong>. Access is valid
              until {account.expires_at.slice(0, 10)}.
            </p>
            <form action={disconnectReview}><button type="submit">Disconnect</button></form>
          </>
        ) : (
          <p>No Threads account is connected yet.</p>
        )}
        <Connect again={account !== null} />
        <p className="key">
          The Threads login asks for two permissions: threads_basic and threads_keyword_search.
        </p>
      </section>

      <section>
        <h2>2. Search public posts by keyword</h2>
        <form method="get" className="stack">
          <div className="field">
            <label className="key" htmlFor="rv-q">Keyword</label>
            <input id="rv-q" name="q" defaultValue={q} placeholder="сниму квартиру" required disabled={!account} />
            <span className="key">
              Examples: «сниму квартиру» (looking to rent an apartment), «куплю квартиру» (want to
              buy an apartment), «сдаю квартиру» (apartment for rent).
            </span>
          </div>
          <div><button type="submit" disabled={!account}>Search</button></div>
        </form>

        {found && !found.ok && <p role="alert">Threads answered: {found.error}</p>}
        {found && found.ok && found.data.length === 0 && <p>No public posts found for «{q}».</p>}
        {found && found.ok && found.data.length > 0 && (
          <ol>
            {found.data.map((post) => {
              const verdict = classifyPost(post, account?.username);
              return (
                <li key={post.id} style={{ marginBlock: 20 }}>
                  <p>
                    <strong>{DEAL_EN[verdict.deal] ?? verdict.deal}</strong>
                    {' · '}@{post.author ?? 'unknown'}
                    {post.publishedAt && ` · ${post.publishedAt.slice(0, 10)}`}
                    {post.permalink && (
                      <>
                        {' · '}
                        <a href={post.permalink} target="_blank" rel="noreferrer">Open on Threads</a>
                      </>
                    )}
                  </p>
                  <p style={{ whiteSpace: 'pre-wrap' }}>{post.body}</p>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <form action={reviewLogout} style={{ marginTop: 48 }}>
        <button type="submit">Sign out</button>
      </form>
    </main>
  );
}
