'use client';

import { useActionState } from 'react';
import { proposeObjectPrice, type ProposeResult } from './price-actions';

/**
 * Кнопка «Предложить собственнику».
 *
 * Отправляет на сервер цену и доводы В ТОМ ВИДЕ, в каком они на экране:
 * агент прочитал эти строки и решил, что их можно показать. Пересчёт на
 * сервере дал бы собственнику другое обоснование под тем же согласием.
 */
export function ProposePrice(
  { objectId, priceMinor, reasons }:
  { objectId: string; priceMinor: number; reasons: string[] },
) {
  const [state, action, pending] = useActionState<ProposeResult, FormData>(
    async (_prev, fd) => proposeObjectPrice(fd), { error: null, done: null },
  );

  return (
    <form action={action} className="propose">
      <input type="hidden" name="object_id" value={objectId} />
      <input type="hidden" name="price_minor" value={priceMinor} />
      <input type="hidden" name="reasons" value={JSON.stringify(reasons)} />
      <button type="submit" className="btn" disabled={pending}>
        {pending ? 'Готовим ссылку…' : 'Предложить собственнику'}
      </button>
      {state.error ? <span className="warn">{state.error}</span> : null}
    </form>
  );
}
