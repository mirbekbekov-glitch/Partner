'use client';

import { useActionState, useEffect, useRef } from 'react';
import { sendToGroup } from './actions';
import { useToast } from '../../../Toaster';

/**
 * Форма ручного сообщения в группу.
 *
 * Исход показывается тостом: сообщение уходит людям, и подтверждение
 * должно быть заметным, а не строкой где-то под кнопкой. Текст ошибки
 * остаётся ещё и в разметке — тост живёт четыре секунды, а причину
 * неудачи надо успеть прочитать.
 *
 * После удачной отправки поле очищается: иначе тот же текст уходит в
 * группу второй раз одним случайным нажатием.
 */
export function GroupMessageForm({ chat }: { chat: string }) {
  const [result, action, pending] = useActionState(sendToGroup, null);
  const { showToast } = useToast();
  const form = useRef<HTMLFormElement>(null);

  const sent = result?.ok ?? false;
  useEffect(() => {
    if (!sent) return;
    showToast('Сообщение ушло в группу.', 'success');
    form.current?.reset();
  }, [sent, showToast]);

  useEffect(() => {
    if (result && !result.ok && result.error) showToast(result.error, 'error');
  }, [result, showToast]);

  return (
    <form className="stack" action={action} ref={form}>
      <div className="field">
        <label className="key" htmlFor="group-text">Текст сообщения</label>
        <textarea
          id="group-text"
          name="text"
          rows={4}
          maxLength={2000}
          required
          placeholder="Например: заявка от «ТЕСТ» — техническая проверка, звонить не нужно."
        />
        <span className="key">Уйдёт в {chat}. Отменить отправку нельзя.</span>
      </div>

      <div>
        <button type="submit" disabled={pending}>
          {pending ? 'Отправляем…' : 'Отправить в группу'}
        </button>
      </div>

      {result && !result.ok && result.error ? <p className="error">{result.error}</p> : null}
    </form>
  );
}
