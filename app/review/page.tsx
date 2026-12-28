import { notFound, redirect } from 'next/navigation';
import { isReviewer, reviewOpen } from '@/lib/db/review';
import { LoginForm } from './LoginForm';

export const metadata = { title: 'Liberterra · Reviewer sign-in', robots: { index: false } };

/**
 * Вход для проверяющих Meta. Пока пароль не задан в настройках Worker'а,
 * страницы нет вовсе (404): закрытый вход не должен светиться даже формой.
 */
export default async function ReviewLogin() {
  if (!reviewOpen()) notFound();
  if (await isReviewer()) redirect('/review/threads');

  return (
    <main className="wrap" lang="en" style={{ paddingBlock: 64, maxWidth: '60ch' }}>
      <h1>Liberterra · reviewer access</h1>
      <p className="sub">
        Sign-in for Meta App Review. It opens only the Threads keyword search page of the
        Liberterra staff dashboard.
      </p>
      <LoginForm />
    </main>
  );
}
