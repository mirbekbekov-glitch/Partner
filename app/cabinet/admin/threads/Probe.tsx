'use client';

import { useActionState } from 'react';
import { probe } from './actions';

/**
 * Проверка поиска одним словом.
 *
 * Отвечает на вопрос, который «Искать посты сейчас» различить не может:
 * выдача пуста потому, что право на поиск не одобрено, или потому, что по
 * нашим темам действительно никто не писал? Оба случая выглядят
 * одинаково — ноль постов и ни одной ошибки.
 *
 * Способ различить: поискать слово из своего собственного поста. Без
 * одобрения поиск ищет только по постам самого аккаунта, и тогда свои
 * найдутся, а чужие — нет.
 */
export function Probe() {
  const [said, action, pending] = useActionState(probe, null);

  return (
    <form className="stack" action={action}>
      <div className="field">
        <label className="key" htmlFor="th-probe">Слово для проверки</label>
        <input id="th-probe" name="query" required placeholder="квартира" />
        <span className="key">
          Лучше взять слово из вашего собственного поста в Threads: тогда
          ответ скажет, видит ли поиск чужие посты или только ваши.
        </span>
      </div>

      <div>
        <button type="submit" disabled={pending}>
          {pending ? 'Спрашиваем площадку…' : 'Проверить поиск'}
        </button>
      </div>

      {said ? <p className={said.ok ? 'key' : 'error'}>{said.text}</p> : null}
    </form>
  );
}
