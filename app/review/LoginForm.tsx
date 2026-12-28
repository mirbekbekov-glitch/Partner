'use client';

import { useActionState } from 'react';
import { reviewLogin } from './actions';

export function LoginForm() {
  const [said, action, pending] = useActionState(reviewLogin, null);
  return (
    <form className="stack" action={action}>
      <div className="field">
        <label className="key" htmlFor="rv-pass">Password</label>
        <input id="rv-pass" name="password" type="password" required autoComplete="current-password" />
      </div>
      <div>
        <button type="submit" disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
      </div>
      {said && !said.ok && <p role="alert">{said.text}</p>}
    </form>
  );
}
