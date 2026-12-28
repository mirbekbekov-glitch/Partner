'use client';

import { useState } from 'react';
import {
  takeRequest, releaseRequest, answerRequest, closeRequest, convertRequest,
  archiveRequests, restoreRequest,
  type RequestActionResult,
} from './actions';
import { ARCHIVE_REASONS } from '@/lib/request-reasons';

const REASONS: [string, string][] = [
  ['deal', 'довели до сделки'],
  ['found_self', 'нашёл сам'],
  ['changed_mind', 'передумал'],
  ['no_answer', 'не дозвонились'],
  ['spam', 'спам'],
  ['other', 'другое'],
];

/**
 * Кнопки над заявкой.
 *
 * Набор зависит от того, чья заявка и что с ней уже сделано: показывать
 * «Вернуть в ленту» на чужой заявке — значит обещать то, чего база не
 * разрешит. Каждая кнопка — отдельная форма: вложенных форм не бывает.
 */
export function RequestActions({
  id, mine, hasContact, answered, admin, archived,
}: {
  id: string;
  mine: 'available' | 'mine' | 'other';
  hasContact: boolean;
  answered: boolean;
  /** Администратор закрывает и свободную заявку, и чужую. */
  admin: boolean;
  archived?: boolean;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<RequestActionResult | null>(null);
  const [closing, setClosing] = useState(false);

  const run = (key: string, fn: (fd: FormData) => Promise<RequestActionResult>) =>
    async (fd: FormData) => { setBusy(key); setResult(await fn(fd)); setBusy(null); };

  /* Закрыть: сначала кнопка, потом причина. Одним нажатием заявка
     пропадала бы из ленты от промаха пальцем. */
  const closeForm = (
    reasons: readonly (readonly [string, string])[], first: string,
    act: (fd: FormData) => Promise<RequestActionResult>,
  ) => (closing ? (
    <form action={run('close', act)} className="inline">
      <input type="hidden" name="id" value={id} />
      <select name="reason" defaultValue={first} aria-label="Причина закрытия">
        {reasons.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <button type="submit" disabled={busy !== null}>
        {busy === 'close' ? '…' : 'Закрыть'}
      </button>
      <button type="button" className="ghost" onClick={() => setClosing(false)}>Отмена</button>
    </form>
  ) : (
    <button type="button" className="ghost" onClick={() => setClosing(true)}>
      Закрыть
    </button>
  ));

  if (archived) {
    return admin ? (
      <div className="actions">
        <form action={run('restore', restoreRequest)}>
          <input type="hidden" name="id" value={id} />
          <button type="submit" className="ghost" disabled={busy !== null}>
            {busy === 'restore' ? '…' : 'Вернуть в свободные'}
          </button>
        </form>
        {result?.error ? <p className="error">{result.error}</p> : null}
      </div>
    ) : null;
  }

  if (mine === 'other') {
    return (
      <div className="actions">
        <span className="key">ведёт другой агент</span>
        {admin ? closeForm(REASONS, 'found_self', closeRequest) : null}
        {result?.error ? <p className="error">{result.error}</p> : null}
      </div>
    );
  }

  return (
    <div className="actions">
      {mine === 'available' ? (
        <form action={run('take', takeRequest)}>
          <input type="hidden" name="id" value={id} />
          <button type="submit" disabled={busy !== null}>
            {busy === 'take' ? '…' : 'Взять в работу'}
          </button>
        </form>
      ) : null}

      {mine === 'available' && admin ? closeForm(ARCHIVE_REASONS, 'overdue', async (fd) => {
        const r = await archiveRequests([id], String(fd.get('reason') ?? ''));
        return { error: r.failed[0] ?? null };
      }) : null}

      {mine === 'mine' ? (
        <>
          {/* Отметка о разговоре закрывает счётчик первого ответа. Пустую
              база не примет: счётчик должен закрывать разговор, а не
              нажатие кнопки. */}
          {!answered ? (
            <form action={run('answer', answerRequest)} className="inline">
              <input type="hidden" name="id" value={id} />
              <input name="note" placeholder="чем закончился разговор" required
                     maxLength={500} />
              <button type="submit" disabled={busy !== null}>
                {busy === 'answer' ? '…' : 'Отметить ответ'}
              </button>
            </form>
          ) : null}

          {!hasContact ? (
            <form action={run('convert', convertRequest)}>
              <input type="hidden" name="id" value={id} />
              <button type="submit" className="ghost" disabled={busy !== null}>
                {busy === 'convert' ? '…' : 'Завести клиента'}
              </button>
            </form>
          ) : null}

          <form action={run('release', releaseRequest)}>
            <input type="hidden" name="id" value={id} />
            <button type="submit" className="ghost" disabled={busy !== null}>
              {busy === 'release' ? '…' : 'Вернуть в ленту'}
            </button>
          </form>

          {closeForm(REASONS, 'found_self', closeRequest)}
        </>
      ) : null}

      {result?.error ? <p className="error">{result.error}</p> : null}
    </div>
  );
}
