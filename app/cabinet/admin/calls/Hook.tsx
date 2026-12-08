'use client';

import { useState } from 'react';
import { hookState, subscribe, type Said } from './actions';

/**
 * Состояние подписки и кнопка подписать.
 *
 * Два шага раздельно и в этом порядке: сперва посмотреть, потом менять.
 * Одна кнопка «починить» подписывала бы заново и тогда, когда всё и так
 * работает, — а это обращение к чужому сервису ради ничего.
 */
export function Hook() {
  const [state, setState] = useState<Said | null>(null);
  const [done, setDone] = useState<Said | null>(null);
  const [busy, setBusy] = useState<'' | 'check' | 'fix'>('');

  const run = async (what: 'check' | 'fix') => {
    setBusy(what);
    try {
      if (what === 'check') { setDone(null); setState(await hookState()); }
      else { setDone(await subscribe()); setState(await hookState()); }
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="stack">
      <div className="actions">
        <button type="button" disabled={busy !== ''} onClick={() => run('check')}>
          {busy === 'check' ? 'Спрашиваем сервис…' : 'Проверить подписку'}
        </button>
        <button type="button" className="ghost" disabled={busy !== ''} onClick={() => run('fix')}>
          {busy === 'fix' ? 'Подписываем…' : 'Подписать заново'}
        </button>
      </div>

      {state ? <p className={state.ok ? 'ok' : 'warn'}>{state.text}</p> : null}
      {done ? <p className={done.ok ? 'ok' : 'warn'}>{done.text}</p> : null}
    </div>
  );
}
