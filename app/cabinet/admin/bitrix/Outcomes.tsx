'use client';

import { useActionState } from 'react';
import { importOutcomes, linkOutcomeDeals, outcomeReport, type Said } from './actions';

/**
 * Перенос исходов сделок: закрытых, провальных и отказов.
 *
 * Три шага в одном порядке, и порядок не формальность.
 *
 * РАЗВЕДКА только читает: сколько сделок сцепится, сколько заявок
 * придётся завести. Числа видно до записи, а не после.
 *
 * ПРИВЯЗКА проставляет заявкам номер их сделки. Первый перенос номер не
 * сохранил, и без этого шага перенос завёл бы 1343 существующие заявки
 * второй раз. Прогоняется один раз на воронку, читает её целиком.
 *
 * ПЕРЕНОС идёт окном по номеру сделки: в воронке «Снять в аренду» пять
 * тысяч сделок, воркеру столько не отведено. Прервётся — перенесённое
 * останется, повторный прогон ничего не задвоит: защита стоит на
 * уникальности номера сделки, а не на том, что никто не нажал дважды.
 */
export function Outcomes() {
  const [seen, see, seeing] = useActionState(outcomeReport, null);
  const [tied, tie, tying] = useActionState(linkOutcomeDeals, null);
  const [moved, move, moving] = useActionState(importOutcomes, null);

  const answer = (said: Said | null) => (said ? (
    <pre className={said.ok ? 'key' : 'error'} style={{ whiteSpace: 'pre-wrap' }}>{said.text}</pre>
  ) : null);

  return (
    <div className="stack">
      <form className="stack" action={see}>
        <div className="field">
          <label className="key" htmlFor="bx-out-see">Номер воронки спроса</label>
          <input id="bx-out-see" name="category" inputMode="numeric" required placeholder="4 или 26" />
          <span className="key">
            4 — «Снять в аренду», 26 — «Покупка». Разведка только читает и
            ничего не записывает.
          </span>
        </div>
        <div>
          <button type="submit" disabled={seeing}>
            {seeing ? 'Смотрим…' : 'Разведка: что даст перенос'}
          </button>
        </div>
        {answer(seen)}
      </form>

      <form className="stack" action={tie}>
        <div className="field">
          <label className="key" htmlFor="bx-out-link">Номер воронки спроса</label>
          <input id="bx-out-link" name="category" inputMode="numeric" required placeholder="4 или 26" />
          <span className="key">
            Шаг второй. Проставляет существующим заявкам номер их сделки —
            без этого перенос завёл бы их заново. Повторный прогон уже
            проставленные номера не трогает.
          </span>
        </div>
        <div>
          <button type="submit" disabled={tying}>
            {tying ? 'Привязываем…' : 'Привязать сделки к заявкам'}
          </button>
        </div>
        {answer(tied)}
      </form>

      <form className="stack" action={move}>
        <div className="field">
          <label className="key" htmlFor="bx-out-cat">Номер воронки спроса</label>
          <input id="bx-out-cat" name="category" inputMode="numeric" required placeholder="4 или 26" />
        </div>
        <div className="field">
          <label className="key" htmlFor="bx-out-after">С номера сделки</label>
          <input id="bx-out-after" name="after" inputMode="numeric" defaultValue="0" />
          <span className="key">
            За прогон берётся 500 сделок. Ответ скажет, с какого номера
            продолжать. Сделки в работе не трогаются: их этапы агенты
            двигали руками.
          </span>
        </div>
        <div>
          <button type="submit" disabled={moving}>
            {moving ? 'Переносим…' : 'Перенести исходы'}
          </button>
        </div>
        {answer(moved)}
      </form>
    </div>
  );
}
