'use client';

import { useActionState } from 'react';
import { removeObject, type FormResult } from './form-actions';

/**
 * Кнопка удаления объекта.
 *
 * Показывается только админу, но это лишь вежливость: право проверяет
 * слой доступа. Спрятанная кнопка — не защита, адрес набирается руками.
 *
 * Подтверждение называет адрес и перечисляет, что уйдёт вместе с
 * объектом. «Вы уверены?» не говорит ничего: уверен в чём и ценой чего —
 * как раз то, чего человек в этот момент не знает.
 */
export function DeleteObject({ objectId, address }: { objectId: string; address: string }) {
  const [state, action, pending] = useActionState<FormResult, FormData>(
    async (_prev, fd) => removeObject(fd),
    { error: null },
  );

  return (
    <>
      <form
        action={action}
        style={{ display: 'inline' }}
        onSubmit={(e) => {
          const ok = window.confirm(
            `Удалить «${address}»?\n\n`
            + 'Вместе с объектом уйдут его снимки, заявки с сайта, подборы, '
            + 'договоры и задачи по нему. Отменить это нельзя.\n\n'
            + 'Если объект просто ушёл с рынка — закройте его вместо удаления: '
            + 'он останется в завершённых.',
          );
          if (!ok) e.preventDefault();
        }}
      >
        <input type="hidden" name="id" value={objectId} />
        <button type="submit" disabled={pending} className="ghost danger">
          {pending ? '…' : 'Удалить'}
        </button>
      </form>
      {state.error ? <span className="error inline-error">{state.error}</span> : null}
    </>
  );
}
