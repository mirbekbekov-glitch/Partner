'use client';

import { useActionState } from 'react';
import { recordFee, type FunnelResult } from '../../funnels/actions';

/**
 * Комиссия по успешной сделке — прямо в карточке.
 *
 * Сделка отдельной сущностью у агентства не прижилась: за всё время их
 * заведено ноль при 274 закрытых заявках. Значит, считать заработок
 * надо там, где работу закрывают, иначе он не считается нигде.
 *
 * Поле пустое — это «ещё не записали», а ноль — «сделка была, не
 * заработали». Разные вещи: первое надо дозаполнить, второе уже ответ.
 */
export function FeeForm({ id, fee, currency }: {
  id: string;
  fee: number | null;
  currency: string | null;
}) {
  const [state, run, busy] = useActionState<FunnelResult, FormData>(
    async (_prev, fd) => recordFee(fd), { error: null },
  );

  return (
    <form action={run} className="feeform">
      <input type="hidden" name="id" value={id} />
      <label className="key" htmlFor="fee">Комиссия агентства</label>
      <span className="inline">
        <input id="fee" name="fee" type="text" inputMode="decimal"
               defaultValue={fee === null ? '' : String(fee)}
               placeholder="0" />
        <select name="fee_currency" defaultValue={currency ?? 'USD'}>
          <option value="USD">$</option>
          <option value="KGS">сом</option>
        </select>
        <button type="submit" disabled={busy}>
          {busy ? 'Записываем…' : fee === null ? 'Записать' : 'Изменить'}
        </button>
      </span>
      {fee === null ? (
        <p className="key">
          Пока не записана — в заработок агентства эта сделка не попадёт.
        </p>
      ) : null}
      {state.error ? <p className="warn">{state.error}</p> : null}
    </form>
  );
}
