'use client';

import { useActionState } from 'react';
import type { AddPersonResult } from './people-actions';

/**
 * Форма «добавить контакт» в блоке людей объекта.
 *
 * Когда у объекта нет ни одного контакта, форма раскрыта сразу: это и
 * есть первое, что надо сделать с таким объектом, — без номера
 * собственника объект не продать и не сдать. Когда контакты есть, она
 * свёрнута под строкой «+ Добавить контакт».
 */
export function AddPerson({
  objectId,
  action,
  open,
}: {
  objectId: string;
  action: (fd: FormData) => Promise<AddPersonResult>;
  open: boolean;
}) {
  const [state, formAction, pending] = useActionState<AddPersonResult, FormData>(
    async (_prev, fd) => action(fd),
    { error: null, done: null },
  );

  return (
    <details className="add-person" open={open || undefined}>
      <summary>+ Добавить контакт</summary>
      <form action={formAction} className="add-person-form">
        <input type="hidden" name="object_id" value={objectId} />
        <label className="fld">
          <span>Телефон</span>
          <input name="phone" type="tel" placeholder="0555 12 34 56" autoComplete="off" />
        </label>
        <label className="fld">
          <span>Имя</span>
          <input name="name" placeholder="как записать человека" autoComplete="off" />
        </label>
        <label className="fld">
          <span>Кто он объекту</span>
          <select name="role" defaultValue="owner">
            <option value="owner">собственник</option>
            <option value="co_owner">совладелец</option>
            <option value="proxy">по доверенности</option>
            <option value="contact_person">контактное лицо</option>
          </select>
        </label>
        <button type="submit" className="ghost" disabled={pending}>
          {pending ? 'Сохраняю…' : 'Добавить'}
        </button>
        {state.error ? <p className="warn">{state.error}</p> : null}
        {state.done ? <p className="ok">{state.done}</p> : null}
        <p className="tbl-note">
          Если номер уже есть в базе, второй записи не будет — привяжется
          существующий контакт.
        </p>
      </form>
    </details>
  );
}
