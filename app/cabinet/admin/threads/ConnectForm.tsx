'use client';

import { useActionState } from 'react';
import { connect } from './actions';

/**
 * Подключение аккаунта Threads.
 *
 * Токен вводится ЗДЕСЬ, а не задаётся секретом Worker'а, и это осознанно:
 * долгий токен Threads живёт 60 дней и продлевается запросом, а секреты
 * Cloudflare из Worker'а не пишутся. Через форму и базу продление делает
 * расписание само; через секрет его пришлось бы помнить руками раз в два
 * месяца — и забытое обновление выключило бы ответы молча.
 *
 * Секрет приложения — отдельное поле и НЕ СОХРАНЯЕТСЯ: он нужен один раз,
 * чтобы обменять часовой токен на долгий. Если на руках уже долгий токен,
 * поле оставляют пустым.
 */
export function ConnectForm({ connected }: { connected: boolean }) {
  const [said, action, pending] = useActionState(connect, null);

  return (
    <form className="stack" action={action}>
      <div className="field">
        <label className="key" htmlFor="th-user">id аккаунта Threads</label>
        <input id="th-user" name="user_id" required placeholder="1234567890123456" />
      </div>

      <div className="field">
        <label className="key" htmlFor="th-token">Токен доступа</label>
        <input id="th-token" name="token" required type="password" autoComplete="off" />
        <span className="key">
          Долгий токен (60 дней) — поле ниже оставьте пустым. Часовой токен из
          окна авторизации — впишите секрет приложения, обменяем сами.
        </span>
      </div>

      <div className="field">
        <label className="key" htmlFor="th-secret">Секрет приложения Threads (необязательно)</label>
        <input id="th-secret" name="app_secret" type="password" autoComplete="off" />
        <span className="key">Не сохраняется: нужен только для обмена токена.</span>
      </div>

      <div>
        <button type="submit" disabled={pending}>
          {pending ? 'Проверяем токен…' : connected ? 'Заменить доступ' : 'Подключить'}
        </button>
      </div>

      {said ? <p className={said.ok ? 'key' : 'error'}>{said.text}</p> : null}
    </form>
  );
}
