'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import { useToast } from '../../Toaster';
import type { AddPersonResult } from './people-actions';

/**
 * Записка для своих — то, что знают в агентстве и не знает никто снаружи.
 *
 * Хронология отвечает на «что происходило»: звонок, заметка, показ. Но у
 * объекта есть знание, которое не событие и потому в ленту не ложится:
 * код домофона, у какого соседа ключ, что собственник торопится, куда
 * заходить со двора. Записанное заметкой в июле, к декабрю оно лежит
 * двадцатью записями ниже — то есть его нет.
 *
 * ПОКАЗЫВАЕТСЯ, ТОЛЬКО ЕСЛИ ЧЕЛОВЕК И ТАК ВИДИТ ТОЧНЫЙ АДРЕС. Это одно и
 * то же право и одна и та же тайна агентства; решать её двумя правилами
 * значит однажды разойтись в них молча. Агент чужого агентства блока не
 * видит вовсе — не «видит пустым», а не знает, что он есть.
 */
export function PrivateNote({
  objectId, note, canEdit, action,
}: {
  objectId: string;
  note: string | null;
  canEdit: boolean;
  action: (formData: FormData) => Promise<AddPersonResult>;
}) {
  const { showToast } = useToast();
  const [state, run, pending] = useActionState(
    async (_prev: AddPersonResult, formData: FormData) => action(formData),
    { error: null, done: null },
  );

  // Правка открывается по кнопке: записку читают гораздо чаще, чем
  // дописывают, а поле ввода на её месте выглядит как незаполненная форма
  // и просит, чтобы в него что-то написали.
  const [editing, setEditing] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editing) area.current?.focus();
  }, [editing]);

  useEffect(() => {
    if (state.done) { showToast(state.done, 'success'); setEditing(false); }
    if (state.error) showToast(state.error, 'error');
  }, [state, showToast]);

  return (
    <section className="obj-panel obj-private">
      <h3>
        <Lock size={15} aria-hidden="true" />
        Только для своих
      </h3>

      {editing ? (
        <form action={run}>
          <input type="hidden" name="object_id" value={objectId} />
          <textarea
            ref={area}
            name="private_note"
            rows={5}
            defaultValue={note ?? ''}
            placeholder="Код домофона, у кого ключ, как заходить, о чём договорились на словах"
          />
          <div className="actions">
            <button type="submit" disabled={pending}>
              {pending ? 'Сохраняем…' : 'Сохранить'}
            </button>
            <button type="button" className="ghost" onClick={() => setEditing(false)}>
              Отмена
            </button>
          </div>
        </form>
      ) : (
        <>
          {note ? (
            // pre-wrap: записку пишут строками — код, ключ, подъезд, — и
            // склеенная в абзац она перестаёт быть списком.
            <p className="obj-private-text">{note}</p>
          ) : (
            <p className="key">
              Пусто. Сюда пишут то, что нужно знать своим и незачем знать
              остальным: код домофона, у кого ключ, с какой стороны заходить,
              о чём договорились на словах.
            </p>
          )}

          {canEdit ? (
            <button type="button" className="ghost" onClick={() => setEditing(true)}>
              {note ? 'Изменить' : 'Записать'}
            </button>
          ) : null}
        </>
      )}

      <p className="key obj-private-who">
        Видят агенты вашего агентства — те, чьё агентство подтвердил админ, —
        и сам админ. Ни в каталог, ни на площадки, ни агенту чужого агентства
        это не уходит.
      </p>
    </section>
  );
}
