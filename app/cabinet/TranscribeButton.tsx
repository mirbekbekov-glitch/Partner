'use client';

import { useActionState } from 'react';
import { transcribeCall, type TranscribeResult } from './transcribe-actions';

/**
 * «Расшифровать» у одной записи.
 *
 * Отдельным клиентским островком, а не кнопкой внутри CallItem: сам
 * CallItem намеренно без 'use client' — его берут и серверный список, и
 * клиентская хронология, и бандл ради одной кнопки платили бы обе.
 *
 * Пока идёт разбор, кнопка занята и говорит об этом словом: запись в
 * минуту разбирается несколько секунд, и за это время человек успевает
 * нажать ещё раз, если экран молчит.
 */
export function TranscribeButton({ callId }: { callId: string }) {
  const [state, action, pending] = useActionState<TranscribeResult, FormData>(
    async (_prev, fd) => transcribeCall(fd),
    { error: null },
  );

  return (
    <form action={action} className="transcribe-ask">
      <input type="hidden" name="id" value={callId} />
      <button type="submit" className="ghost" disabled={pending}>
        {pending ? 'Разбираю запись…' : 'Расшифровать'}
      </button>
      {state.error ? <span className="error inline-error">{state.error}</span> : null}
    </form>
  );
}
