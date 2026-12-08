'use client';

import { useActionState, useState } from 'react';
import { funnels, peek, type Said } from './actions';

/**
 * Разведка ленты Битрикса.
 *
 * Две кнопки по порядку: сперва воронки — иначе номер пришлось бы
 * угадывать, — потом заглянуть в ленту выбранной.
 *
 * Ответ показывается как есть, моноширинным: это не отчёт для чтения, а
 * то, что сказал портал. Причесать его сейчас значило бы спрятать ровно
 * те подробности, ради которых разведка и делается.
 */
export function Peek() {
  const [list, setList] = useState<Said | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, action, pending] = useActionState(peek, null);

  return (
    <div className="stack">
      <div>
        <button
          type="button"
          disabled={busy}
          onClick={async () => { setBusy(true); try { setList(await funnels()); } finally { setBusy(false); } }}
        >
          {busy ? 'Спрашиваем портал…' : 'Показать воронки'}
        </button>
      </div>

      {list ? (
        <pre className={list.ok ? 'key' : 'error'} style={{ whiteSpace: 'pre-wrap' }}>{list.text}</pre>
      ) : null}

      <form className="stack" action={action}>
        <div className="field">
          <label className="key" htmlFor="bx-cat">Номер воронки спроса</label>
          <input id="bx-cat" name="category" inputMode="numeric" required placeholder="например 1" />
          <span className="key">
            Та, из которой пришли заявки: «Снять в аренду» или «Купить».
          </span>
        </div>

        <div>
          <button type="submit" disabled={pending}>
            {pending ? 'Читаем ленту…' : 'Заглянуть в ленту'}
          </button>
        </div>

        {said ? (
          <pre className={said.ok ? 'key' : 'error'} style={{ whiteSpace: 'pre-wrap' }}>{said.text}</pre>
        ) : null}
      </form>
    </div>
  );
}
