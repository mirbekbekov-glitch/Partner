'use client';

import { useActionState, useEffect } from 'react';
import { startOauth } from './actions';

/**
 * Подключение через окно авторизации Threads.
 *
 * Главный способ, а не «ещё один»: права в Threads выдаются вместе с
 * токеном и добавить их потом нельзя. Токен, добытый руками, легко
 * оказывается с одним `threads_basic` — так и вышло на боевом. Окно
 * авторизации просит права списком, и ошибиться в нём нечем.
 *
 * Секрет приложения вводится здесь и НЕ СОХРАНЯЕТСЯ: он нужен ровно на
 * один обмен кода на токен и живёт десять минут в cookie.
 *
 * Переход делает страница, а не серверное действие: увести браузер на
 * чужой сайт из действия нельзя.
 */
export function OauthStart({ redirectUri }: { redirectUri: string }) {
  const [said, action, pending] = useActionState(startOauth, null);

  useEffect(() => {
    if (said?.ok && said.text.startsWith('https://')) window.location.assign(said.text);
  }, [said]);

  return (
    <form className="stack" action={action}>
      <p className="key">
        Сначала впишите адрес возврата в настройках приложения Threads:
        Settings → Client OAuth Settings → Valid OAuth Redirect URIs.
      </p>
      <p><code>{redirectUri}</code></p>

      <div className="field">
        <label className="key" htmlFor="th-app">Threads App ID</label>
        <input id="th-app" name="app_id" required inputMode="numeric" />
        <span className="key">
          Именно Threads App ID, а не App ID самого приложения Meta: у
          приложения их два, и подходит второй.
        </span>
      </div>

      <div className="field">
        <label className="key" htmlFor="th-app-secret">Threads App Secret</label>
        <input id="th-app-secret" name="app_secret" required type="password" autoComplete="off" />
        <span className="key">Не сохраняется: нужен на один обмен кода на токен.</span>
      </div>

      <label className="key">
        <input type="checkbox" name="with_search" defaultChecked /> просить право на поиск
        (threads_keyword_search)
      </label>
      <span className="key">
        Если окно авторизации ответит, что такое право неизвестно, — снимите
        галочку и подключитесь без него: всё остальное заработает, а поиск
        останется закрытым.
      </span>

      <div>
        <button type="submit" disabled={pending}>
          {pending ? 'Готовим переход…' : 'Подключить через Threads'}
        </button>
      </div>

      {said && !said.ok ? <p className="error">{said.text}</p> : null}
    </form>
  );
}
