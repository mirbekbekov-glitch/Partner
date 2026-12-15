'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { findObjects } from './form-actions';

/**
 * ПО КАКОМУ ОБЪЯВЛЕНИЮ ПОЗВОНИЛИ.
 *
 * Выбранное показывается строкой со ссылкой, а не id в поле: агент
 * должен видеть, что выбрал именно тот объект, и уметь открыть его, не
 * теряя форму. Поиск появляется только когда ничего не выбрано.
 *
 * Запрос уходит через 300 мс после последней буквы: агент печатает
 * адрес целиком, и восемь запросов на «Токомбаева» никому не нужны.
 *
 * Если объект уже передан ссылкой (из карточки объекта), поиск не
 * открывается вовсе — выбирать нечего.
 */
export function ObjectPick({ value, label }: {
  value?: string | null;
  label?: string | null;
}) {
  const [picked, setPicked] = useState<{ id: string; label: string } | null>(
    value ? { id: value, label: label || value } : null,
  );
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ id: string; label: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    if (picked || q.trim().length < 2) { setFound([]); return; }
    const mine = ++seq.current;
    setBusy(true);
    const t = setTimeout(() => {
      findObjects(q).then((rows) => {
        // Ответ на устаревший запрос не затирает свежий: агент печатает
        // быстрее, чем отвечает сеть.
        if (mine === seq.current) { setFound(rows); setBusy(false); }
      }).catch(() => { if (mine === seq.current) setBusy(false); });
    }, 300);
    return () => clearTimeout(t);
  }, [q, picked]);

  return (
    <div className="field">
      <label className="key" htmlFor="source-object">
        По какому объявлению позвонили
      </label>
      <input type="hidden" name="source_object_id" value={picked?.id ?? ''} />

      {picked ? (
        <p className="statusline">
          <Link href={`/cabinet/objects/${picked.id}`}>{picked.label}</Link>
          {' · '}
          <button type="button" className="btn ink"
                  onClick={() => { setPicked(null); setQ(''); }}>
            убрать
          </button>
        </p>
      ) : (
        <>
          <input id="source-object" type="search" value={q}
                 onChange={(e) => setQ(e.target.value)}
                 placeholder="Адрес объекта" autoComplete="off" />
          {busy ? <p className="key">Ищу…</p> : null}
          {!busy && q.trim().length >= 2 && found.length === 0 ? (
            <p className="key">Ничего не нашлось. Можно оставить пустым.</p>
          ) : null}
          {found.length > 0 ? (
            <div className="checks">
              {found.map((o) => (
                <button key={o.id} type="button" className="btn"
                        onClick={() => setPicked(o)}>
                  {o.label}
                </button>
              ))}
            </div>
          ) : null}
        </>
      )}
      <p className="key">
        Видно, какое объявление приводит звонки.
      </p>
    </div>
  );
}
