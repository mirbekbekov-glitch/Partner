'use client';

import { useState, useTransition } from 'react';
import { Pencil } from 'lucide-react';
import { renameRequirement } from '../form-actions';
import { useToast } from '../../Toaster';

/**
 * Заголовок карточки, который правится на месте.
 *
 * Менялся он и раньше — полем «Требования словами» в самом низу формы, и
 * догадаться, что это одно и то же, было нельзя.
 */
export function WishTitle({ id, title, wish }: { id: string; title: string; wish: string }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const { showToast } = useToast();

  const save = () => start(async () => {
    setError(null);
    try {
      const r = await renameRequirement(id, text ?? '');
      if (r.error) { setError(r.error); return; }
      setText(null);
      showToast('Заголовок изменён', 'success');
    } catch {
      setError('Не сохранилось. Проверьте связь и нажмите ещё раз.');
    }
  });

  if (text === null) {
    return (
      <h1 className="req-wish">
        {title}
        <button type="button" className="req-pen" onClick={() => setText(wish)}
          aria-label="Изменить заголовок" title="Изменить заголовок">
          <Pencil size={18} aria-hidden />
        </button>
      </h1>
    );
  }

  return (
    <form className="req-rename" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <label className="sr" htmlFor="wish-title">Заголовок карточки</label>
      <textarea id="wish-title" rows={2} autoFocus maxLength={2000} value={text}
        placeholder="Что ищет клиент, своими словами"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setText(null);
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
        }} />
      <p className="key">Оставите пустым — заголовок соберётся из условий: вид, площадь, район, бюджет.</p>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <span className="inline">
        <button type="submit" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
        <button type="button" className="ghost" onClick={() => setText(null)} disabled={busy}>Отмена</button>
      </span>
    </form>
  );
}
