'use client';

import { useActionState, useEffect } from 'react';
import { startReviewOauth } from '../actions';

/** Кнопка «Connect with Threads»: уводит в окно авторизации Threads. */
export function Connect({ again }: { again: boolean }) {
  const [said, action, pending] = useActionState(startReviewOauth, null);

  useEffect(() => {
    if (said?.ok && said.text.startsWith('https://')) window.location.assign(said.text);
  }, [said]);

  return (
    <form action={action}>
      <button type="submit" disabled={pending}>
        {pending ? 'Opening Threads…' : again ? 'Connect another Threads account' : 'Connect with Threads'}
      </button>
      {said && !said.ok && <p role="alert">{said.text}</p>}
    </form>
  );
}
