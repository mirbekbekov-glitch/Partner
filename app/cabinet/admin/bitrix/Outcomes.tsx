'use client';

import { useActionState, useRef, useState } from 'react';
import {
  importOutcomesRun, importOwnerOffersRun, linkOutcomeDeals, outcomeReport, type Said,
} from './actions';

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

  /* ПРОГОН ИДЁТ САМ, пока не кончится воронка.
   *
   * Воронка «Снять в аренду» — это одиннадцать прогонов по пятьсот
   * сделок. В первый раз их щёлкали руками, и на втором нажатии
   * отвалился браузер: перенос встал на середине, а понять это можно
   * было только заглянув в базу. Человек, сидящий над вкладкой
   * пятнадцать минут ради десяти одинаковых нажатий, — это не работа.
   *
   * Поэтому страница нажимает за него: каждый прогон возвращает номер,
   * с которого продолжать, и следующий начинается сам. Остановить можно
   * в любой момент — перенесённое остаётся, а продолжить потом можно с
   * того же номера: защита стоит на уникальности номера сделки, и
   * повторный прогон ничего не задваивает.
   *
   * Отчёт КОПИТСЯ, а не затирается: иначе от пятнадцати минут работы
   * осталась бы последняя строчка, и проверить середину было бы нечем. */
  const [log, setLog] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const stop = useRef(false);

  const runAll = (
    step: (category: number, from: number) => Promise<Said & { next: number | null }>,
  ) => async (form: FormData) => {
    const category = Number(form.get('category'));
    let from = Number(String(form.get('after') ?? '0').trim() || '0');

    stop.current = false;
    setRunning(true);
    setLog([]);
    try {
      // Предел прогонов — не перестраховка, а защита от зацикливания:
      // если место вдруг перестанет расти, цикл крутился бы вечно,
      // переписывая одно и то же окно.
      for (let i = 0; i < 40; i++) {
        const said = await step(category, from);
        setLog((was) => [...was, said.text]);
        if (!said.ok || said.next === null || stop.current) break;
        from = said.next;
      }
    } catch (e) {
      setLog((was) => [...was, e instanceof Error ? e.message : 'Прогон оборвался.']);
    } finally {
      setRunning(false);
    }
  };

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

      <form className="stack" action={runAll(importOutcomesRun)}>
        <div className="field">
          <label className="key" htmlFor="bx-out-cat">Номер воронки спроса</label>
          <input id="bx-out-cat" name="category" inputMode="numeric" required placeholder="4 или 26" />
        </div>
        <div className="field">
          <label className="key" htmlFor="bx-out-after">С какого места</label>
          <input id="bx-out-after" name="after" inputMode="numeric" defaultValue="0" />
          <span className="key">
            Место в списке сделок воронки, а не номер сделки. Ноль —
            с начала. Прогон идёт сам, по 500 сделок за раз, пока
            воронка не кончится; вкладку держать открытой. Прервётся —
            перенесённое останется, и продолжить можно хоть с нуля:
            повторный прогон ничего не задваивает. Сделки в работе не
            трогаются: их этапы агенты двигали руками.
          </span>
        </div>
        <div className="row">
          <button type="submit" disabled={running}>
            {running ? 'Переносим…' : 'Перенести исходы'}
          </button>
          {running ? (
            <button type="button" className="ghost" onClick={() => { stop.current = true; }}>
              Остановить после этого прогона
            </button>
          ) : null}
        </div>
        {log.length > 0 ? (
          <pre className="key" style={{ whiteSpace: 'pre-wrap' }}>
            {log.join('\n\n────────\n\n')}
          </pre>
        ) : null}
      </form>

      <hr />

      {/* СТОРОНА ПРЕДЛОЖЕНИЯ — другая сущность, а не другая воронка той
          же. У клиента заявка, у собственника предложение по объекту, и
          складывать их в одну таблицу значило бы считать спрос вместе с
          предложением. Поэтому отдельная форма, а не ещё один номер
          воронки в поле выше. */}
      <form className="stack" action={runAll(importOwnerOffersRun)}>
        <div className="field">
          <label className="key" htmlFor="bx-off-cat">Номер воронки предложения</label>
          <input id="bx-off-cat" name="category" inputMode="numeric" required placeholder="2 или 28" />
          <span className="key">
            2 — «Сдать в аренду», 28 — «Продажа». Здесь лежат 223 из 499
            выигранных сделок агентства и все 93 отказа от сотрудничества.
          </span>
        </div>
        <div className="field">
          <label className="key" htmlFor="bx-off-from">С какого места</label>
          <input id="bx-off-from" name="after" inputMode="numeric" defaultValue="0" />
          <span className="key">
            Переносятся ВСЕ сделки, и открытые тоже: предложений у нас не
            было вовсе, а открытое — это работа, которая идёт прямо сейчас.
            Собственник ищется по телефону; не нашёлся — заводится.
          </span>
        </div>
        <div className="row">
          <button type="submit" disabled={running}>
            {running ? 'Переносим…' : 'Перенести предложения собственников'}
          </button>
          {running ? (
            <button type="button" className="ghost" onClick={() => { stop.current = true; }}>
              Остановить после этого прогона
            </button>
          ) : null}
        </div>
        {log.length > 0 ? (
          <pre className="key" style={{ whiteSpace: 'pre-wrap' }}>
            {log.join('\n\n────────\n\n')}
          </pre>
        ) : null}
      </form>
    </div>
  );
}
