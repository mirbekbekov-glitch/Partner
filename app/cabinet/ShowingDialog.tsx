'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, KeyRound, X } from 'lucide-react';
import { TIME_ZONE } from '@/lib/when';
import { addShowing, showingObjects } from './activity-actions';
import { useToast } from './Toaster';

/** Открыть окно откуда угодно: из гонки, из «Создать». Само оно одно, в макете. */
const OPEN = 'cabinet:showing';
export const openShowing = () => window.dispatchEvent(new Event(OPEN));

type Hit = { id: string; label: string; more: string };

const dayName = new Intl.DateTimeFormat('ru-RU', {
  timeZone: TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long',
});
const days = () => Array.from({ length: 7 }, (_, ago) => ({
  ago,
  label: ago === 0 ? 'Сегодня' : ago === 1 ? 'Вчера'
    : dayName.format(new Date(Date.now() - ago * 86_400_000)),
}));

/**
 * «Записать показ»: выбрал объект — нажал — засчитано в план недели.
 *
 * Сначала сразу видны свои объекты, без набора; буквы ищут по всей базе:
 * показывают и чужие. День и заметка — по желанию.
 */
export function ShowingDialog() {
  const box = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  /** Список не загрузился: это не то же, что «ничего не нашлось». */
  const [lost, setLost] = useState(false);
  const [picked, setPicked] = useState<Hit | null>(null);
  const [ago, setAgo] = useState(0);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const { showToast } = useToast();

  useEffect(() => {
    const show = () => {
      setQ(''); setPicked(null); setAgo(0); setNote(''); setError(null); setHits(null);
      setOpen(true);
      if (!box.current?.open) box.current?.showModal();
    };
    window.addEventListener(OPEN, show);
    // Ссылка из утреннего сообщения бота открывает окно сразу. Метку из
    // адреса убираем: обновил страницу — окно не выскакивает снова.
    const url = new URL(window.location.href);
    if (url.searchParams.has('pokaz')) {
      url.searchParams.delete('pokaz');
      window.history.replaceState(window.history.state, '', url);
      show();
    }
    return () => window.removeEventListener(OPEN, show);
  }, []);

  useEffect(() => {
    if (!open || picked) return;
    const mine = ++seq.current;
    const t = setTimeout(() => {
      showingObjects(q)
        .then((rows) => { if (mine === seq.current) { setHits(rows); setLost(false); } })
        .catch(() => { if (mine === seq.current) { setHits([]); setLost(true); } });
    }, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [open, q, picked]);

  // На компьютере сразу печатать, а на телефоне клавиатура закрыла бы
  // список своих объектов — ради него окно и открывают.
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open && !picked && window.matchMedia('(hover: hover)').matches) field.current?.focus();
  }, [open, picked]);

  const close = () => box.current?.close();

  const save = async () => {
    if (!picked || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await addShowing(picked.id, ago, note);
      if (r.error) { setError(r.error); return; }
      close();
      showToast(r.said, 'success');
    } catch {
      // Сеть оборвалась: окно остаётся с выбранным, нажать можно ещё раз.
      setError('Не записалось. Проверьте связь и нажмите ещё раз.');
    } finally {
      setBusy(false);
    }
  };

  const typed = q.trim().length >= 2;

  return (
    <dialog ref={box} className="showing" aria-labelledby="showing-title"
      onClose={() => setOpen(false)}
      onClick={(e) => { if (e.target === box.current) close(); }}>
      {open ? (
        <div className="showing-in">
          <div className="showing-top">
            <h2 id="showing-title"><KeyRound size={20} aria-hidden />Записать показ</h2>
            <button type="button" className="showing-x" aria-label="Закрыть" onClick={close}><X size={20} aria-hidden /></button>
          </div>

          {picked ? (
            <>
              <button type="button" className="showing-picked" onClick={() => setPicked(null)} title="Выбрать другой">
                <Check size={18} aria-hidden />
                <span><b>{picked.label}</b><small>{picked.more}</small></span>
                <em>сменить</em>
              </button>
              <div className="showing-row">
                <label htmlFor="showing-day">Когда</label>
                <select id="showing-day" value={ago} onChange={(e) => setAgo(Number(e.target.value))}>
                  {days().map((d) => <option key={d.ago} value={d.ago}>{d.label}</option>)}
                </select>
              </div>
              <div className="showing-row">
                <label htmlFor="showing-note">Кому показали и что сказал</label>
                <textarea id="showing-note" rows={2} maxLength={1000} value={note} placeholder="Можно не заполнять"
                  onChange={(e) => setNote(e.target.value)} />
              </div>
              {error ? <p className="error" role="alert">{error}</p> : null}
              <button type="button" className="showing-save" onClick={save} disabled={busy} autoFocus>
                {busy ? 'Записываем…' : 'Записать показ'}
              </button>
            </>
          ) : (
            <>
              <input ref={field} type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off"
                aria-label="Поиск объекта" placeholder="Адрес, район или ЖК" />
              <p className="key">
                {hits === null ? 'Ищу…'
                  : lost ? 'Список не загрузился. Проверьте связь и наберите адрес ещё раз.'
                  : hits.length === 0
                    ? (typed ? 'Ничего не нашлось. Попробуйте одно слово из адреса.'
                      : 'Своих опубликованных объектов нет. Найдите объект по адресу.')
                    : typed ? 'Найдено в базе' : 'Ваши объекты на сайте'}
              </p>
              <div className="showing-hits">
                {(hits ?? []).map((o) => (
                  <button key={o.id} type="button" onClick={() => setPicked(o)}>
                    <b>{o.label}</b><small>{o.more}</small>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      ) : null}
    </dialog>
  );
}

/** Кнопка в шапке гонки. */
export function ShowingButton() {
  return (
    <button type="button" className="showing-btn" onClick={openShowing}>
      <KeyRound size={15} aria-hidden />+ Показ
    </button>
  );
}
