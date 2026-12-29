'use client';

import Link from 'next/link';
import { useRef, useState, useTransition } from 'react';
import type { RequirementPerson } from '@/lib/db/requirement-people';
import { ContactCell } from '../HiddenContact';
import { useToast } from '../Toaster';
import { WriteLinks } from '../WriteLinks';
import { addPerson, removePerson } from './people-actions';

/** Подсказки, а не список: должность агент может написать любую. */
const ROLES = ['Директор', 'Бухгалтер', 'Завхоз', 'Юрист', 'Ассистент', 'Супруг(а)', 'Партнёр'];

/**
 * Ещё контакты заявки: у компании решает один, смотрит другой, платит
 * третий. Главный клиент стоит выше, здесь остальные.
 */
export function People({ requirementId, people, canEdit }: {
  requirementId: string; people: RequirementPerson[]; canEdit: boolean;
}) {
  const box = useRef<HTMLDetailsElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const { showToast } = useToast();

  const run = (work: () => Promise<{ error: string | null; done: string | null }>, after?: () => void) =>
    start(async () => {
      setError(null);
      try {
        const r = await work();
        if (r.error) { setError(r.error); return; }
        if (r.done) showToast(r.done, 'success');
        after?.();
      } catch {
        setError('Не записалось. Проверьте связь и попробуйте ещё раз.');
      }
    });

  if (people.length === 0 && !canEdit) return null;

  return (
    <div className="req-people">
      {people.length > 0 ? (
        <ul>
          {people.map((p, i) => (
            <li key={p.contact_id ?? `hidden-${i}`}>
              <div className="req-person">
                <span>
                  {p.contact_id ? (
                    <Link className="people-name" href={`/cabinet/contacts/${p.contact_id}`}>{p.name}</Link>
                  ) : <ContactCell name={null} />}
                  {p.role ? <span className="key">{p.role}</span> : null}
                  {!p.contact_id && p.owner_name ? <span className="key">ведёт {p.owner_name}</span> : null}
                </span>
                {canEdit && p.contact_id ? (
                  <button type="button" className="ghost" disabled={busy}
                    aria-label={`Убрать из заявки: ${p.name}`}
                    onClick={() => {
                      if (window.confirm(`Убрать «${p.name}» из заявки? В контактах запись останется.`)) {
                        run(() => removePerson(requirementId, p.contact_id!));
                      }
                    }}>убрать</button>
                ) : null}
              </div>
              {p.phone ? <WriteLinks phone={p.phone} telegram={p.telegram} />
                : p.contact_id ? <p className="tbl-note">телефон не записан</p> : null}
            </li>
          ))}
        </ul>
      ) : null}

      {canEdit ? (
        <details className="add-person" ref={box}>
          <summary>+ Добавить контакт</summary>
          {/* onSubmit, а не action: при отказе React очистил бы поля, и имя
              с телефоном пришлось бы набирать заново. */}
          <form ref={form} className="add-person-form" onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            run(() => addPerson(fd), () => {
              form.current?.reset();
              if (box.current) box.current.open = false;
            });
          }}>
            <input type="hidden" name="requirement_id" value={requirementId} />
            <label className="fld">
              <span>Телефон</span>
              <input name="phone" type="tel" placeholder="0555 12 34 56" autoComplete="off" />
            </label>
            <label className="fld">
              <span>Имя</span>
              <input name="name" maxLength={120} placeholder="как записать человека" autoComplete="off" />
            </label>
            <label className="fld">
              <span>Должность или кем приходится</span>
              <input name="role" list={`roles-${requirementId}`} maxLength={60}
                placeholder="бухгалтер" autoComplete="off" />
              <datalist id={`roles-${requirementId}`}>
                {ROLES.map((r) => <option key={r} value={r} />)}
              </datalist>
            </label>
            <button type="submit" disabled={busy}>{busy ? 'Сохраняем…' : 'Добавить'}</button>
            <p className="tbl-note">
              Если номер уже есть в базе, второй записи не будет: добавится существующий контакт.
            </p>
          </form>
        </details>
      ) : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
    </div>
  );
}
