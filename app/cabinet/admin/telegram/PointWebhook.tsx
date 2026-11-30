'use client';

import { useState } from 'react';
import { pointWebhook } from './actions';

/**
 * Кнопка перевода обработчика.
 *
 * Подтверждения нет намеренно: перевод обратим одним нажатием здесь же, а
 * терять нечего — очередь прежнего бота этому обработчику всё равно не
 * принадлежит.
 */
export function PointWebhook({ here }: { here: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    const r = await pointWebhook();
    setError(r.error);
    setBusy(false);
  }

  return (
    <div className="stack">
      <button type="button" onClick={run} disabled={busy}>
        {busy
          ? 'Переводим…'
          : here ? 'Назначить заново' : 'Перевести обработчик на этот сайт'}
      </button>
      {error ? <p className="error">{error}</p> : null}
    </div>
  );
}
