'use client';

import { useActionState } from 'react';
import { importComments, matchReport, type Said } from './actions';

/**
 * Перенос комментариев из ленты Битрикса.
 *
 * Сперва сверка, потом перенос — и это не формальность. Сделки с
 * заявками сцепляются по заголовку и дню заведения, потому что
 * идентификатор сделки при переносе не сохранили. Сверка показывает, с
 * каким качеством сцепилось, ДО того как что-то ляжет в ленту.
 *
 * Перенос идёт окном: воркеру отведено время, а сделок больше тысячи.
 * «Место» — с какой по счёту сцепленной сделки продолжать; ответ
 * подсказывает следующее. Повторное нажатие безопасно: у перенесённой
 * записи стоит идентификатор комментария, и второй раз она не ляжет.
 */
export function CommentsImport() {
  const [checked, check, checking] = useActionState(matchReport, null);
  const [moved, move, moving] = useActionState(importComments, null);

  const answer = (said: Said | null) => (said ? (
    <pre className={said.ok ? 'key' : 'error'} style={{ whiteSpace: 'pre-wrap' }}>{said.text}</pre>
  ) : null);

  return (
    <div className="stack">
      <form className="stack" action={check}>
        <div className="field">
          <label className="key" htmlFor="bx-match-cat">Номер воронки</label>
          <input id="bx-match-cat" name="category" inputMode="numeric" required placeholder="например 1" />
          <span className="key">Сверка только читает: в ленту ничего не кладёт.</span>
        </div>
        <div>
          <button type="submit" disabled={checking}>
            {checking ? 'Сверяем…' : 'Сверить сделки с заявками'}
          </button>
        </div>
        {answer(checked)}
      </form>

      <form className="stack" action={move}>
        <div className="field">
          <label className="key" htmlFor="bx-move-cat">Номер воронки</label>
          <input id="bx-move-cat" name="category" inputMode="numeric" required placeholder="например 1" />
        </div>
        <div className="field">
          <label className="key" htmlFor="bx-move-from">С какого места</label>
          <input id="bx-move-from" name="from" inputMode="numeric" defaultValue="0" />
          <span className="key">
            За один прогон берётся 200 сцепленных сделок. Ответ скажет, с какого
            места продолжать.
          </span>
        </div>
        <div>
          <button type="submit" disabled={moving}>
            {moving ? 'Переносим…' : 'Перенести комментарии'}
          </button>
        </div>
        {answer(moved)}
      </form>
    </div>
  );
}
