'use client';

import { useActionState } from 'react';
import { peek } from './actions';

/**
 * Разведка публичной страницы Threads.
 *
 * Отвечает на один вопрос, от которого зависит, есть ли смысл в сборе
 * постов без официального поиска: видит ли НАШ сервер тексты постов,
 * когда просит страницу без входа в аккаунт. Проверка только читает: ни
 * сохранения, ни ответов, ни входа.
 */
const DEFAULT = 'https://www.threads.com/search?q=%D0%B8%D1%89%D1%83%20%D0%BA%D0%B2%D0%B0%D1%80%D1%82%D0%B8%D1%80%D1%83%20%D0%91%D0%B8%D1%88%D0%BA%D0%B5%D0%BA';

export function Peek() {
  const [said, action, pending] = useActionState(peek, null);

  return (
    <form className="stack" action={action}>
      <div className="field">
        <label className="key" htmlFor="th-peek">Адрес страницы Threads</label>
        <input id="th-peek" name="url" required defaultValue={DEFAULT} />
        <span className="key">
          Поиск по словам или лента автора. Проверка сходит по адресу с
          нашего сервера, без входа в аккаунт, и скажет, есть ли в странице
          тексты постов. Ничего не сохраняет и никому не пишет.
        </span>
      </div>

      <div>
        <button type="submit" disabled={pending}>
          {pending ? 'Смотрим страницу…' : 'Посмотреть страницу'}
        </button>
      </div>

      {said ? <p className={said.ok ? 'key' : 'error'}>{said.text}</p> : null}
    </form>
  );
}
