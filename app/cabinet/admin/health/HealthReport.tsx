'use client';

import { useState } from 'react';
import { checkNow, sendReportToSelf, type HealthView } from './actions';

/**
 * Отчёт об обходе и проверка доставки.
 *
 * Обход не запускается при открытии страницы: он спрашивает Telegram о
 * состоянии обработчика, то есть ходит наружу. Делать это на каждом
 * заходе — молотить чужой сервер за просмотр страницы. Поэтому нажатие.
 */
export function HealthReport() {
  const [view, setView] = useState<HealthView | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setSent(null);
    setSendError(null);
    setView(await checkNow());
    setBusy(false);
  }

  async function toSelf() {
    setBusy(true);
    setSent(null);
    setSendError(null);
    const r = await sendReportToSelf();
    if (r.error) setSendError(r.error);
    else setSent('Отчёт отправлен вам в Telegram.');
    setBusy(false);
  }

  return (
    <div className="stack">
      <div className="row">
        <button type="button" onClick={run} disabled={busy}>
          {busy ? 'Проверяем…' : 'Проверить сейчас'}
        </button>
        <button type="button" onClick={toSelf} disabled={busy}>
          Прислать отчёт себе в Telegram
        </button>
      </div>

      {sent ? <p className="key">{sent}</p> : null}
      {sendError ? <p className="error">{sendError}</p> : null}

      {view?.error ? <p className="error">{view.error}</p> : null}

      {view && !view.error ? (
        <>
          {view.problems.length === 0 ? (
            <p className="key">Жалоб нет. Проверено: {view.checked.join(', ')}.</p>
          ) : (
            <>
              <p className="error">Нашлось: {view.problems.length}</p>
              <ul>
                {view.problems.map((p) => <li key={p} className="error">{p}</li>)}
              </ul>
              <p className="key">Проверено: {view.checked.join(', ')}.</p>
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
