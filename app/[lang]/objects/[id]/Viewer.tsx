'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Photo } from '../../../Photo';
import { thumbOf } from '@/lib/photo-url';
import { t, type Lang } from '@/lib/i18n';

export type Shot = { src: string; caption: string | null };

/**
 * Снимки на весь экран, целиком, без обрезки.
 *
 * Диалог — родной <dialog>: Escape, «назад» на Android, фокус внутри и
 * возврат фокуса на нажатый снимок браузер делает сам.
 *
 * Лента — обычная прокрутка с защёлкиванием, а не подмена картинки: палец
 * тянет снимок так же, как в любой галерее телефона, и ни строчки жестов
 * писать не пришлось. Кнопки и клавиши крутят ту же ленту, а номер
 * читается из её положения — разойтись им негде.
 *
 * Полные снимки грузятся по одному, когда до них доехали: на объекте их
 * бывает двадцать, по нескольку сотен килобайт каждый.
 */
export function Viewer({ lang, shots, start, fallback, onClose }: {
  lang: Lang; shots: Shot[]; start: number; fallback: React.ReactNode; onClose: () => void;
}) {
  const d = t(lang);
  const dialog = useRef<HTMLDialogElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(start);
  const many = shots.length > 1;

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (!el.open) el.showModal();
    // Сразу на нажатый снимок, без проезда через предыдущие.
    const tr = track.current;
    if (tr) tr.scrollTo({ left: start * tr.clientWidth, behavior: 'instant' });
    // Страница под просмотром не прокручивается.
    const was = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    return () => { document.documentElement.style.overflow = was; };
  }, [start]);

  useEffect(() => {
    const row = strip.current;
    const el = row?.children[at] as HTMLElement | undefined;
    if (row && el) row.scrollTo({ left: el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2 });
  }, [at]);

  const go = (i: number) => {
    const tr = track.current;
    if (!tr) return;
    const to = Math.max(0, Math.min(shots.length - 1, i));
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Соседний снимок подъезжает, дальний открывается сразу: проезд через
    // десять снимков заодно загрузил бы их все.
    tr.scrollTo({ left: to * tr.clientWidth, behavior: calm || Math.abs(to - at) > 1 ? 'instant' : 'smooth' });
  };

  return (
    <dialog ref={dialog} className="fullshots" aria-label={d.shotsLabel} onClose={onClose}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') { e.preventDefault(); go(at + 1); }
              if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1); }
            }}>
      <div className="fullshots-top">
        <span className="num" aria-live="polite">{at + 1} / {shots.length}</span>
        <button type="button" className="fullshots-btn" aria-label={d.shotClose}
                onClick={() => dialog.current?.close()}>
          <X size={22} aria-hidden="true" />
        </button>
      </div>

      <div className="fullshots-mid">
        <div ref={track} className="fullshots-track" onScroll={(e) => {
          const tr = e.currentTarget;
          if (tr.clientWidth) setAt(Math.round(tr.scrollLeft / tr.clientWidth));
        }}>
          {shots.map((s, i) => (
            // Мимо снимка — закрыть: так устроен любой просмотр картинок.
            <div key={s.src} className="fullshots-one" onClick={(e) => {
              if (e.target === e.currentTarget) dialog.current?.close();
            }}>
              <Photo src={s.src} fallback={fallback} eager={i === start} />
            </div>
          ))}
        </div>
        {many ? (
          <>
            <button type="button" className="fullshots-btn fullshots-prev" aria-label={d.shotPrev}
                    disabled={at === 0} onClick={() => go(at - 1)}>
              <ChevronLeft size={26} aria-hidden="true" />
            </button>
            <button type="button" className="fullshots-btn fullshots-next" aria-label={d.shotNext}
                    disabled={at === shots.length - 1} onClick={() => go(at + 1)}>
              <ChevronRight size={26} aria-hidden="true" />
            </button>
          </>
        ) : null}
      </div>

      {shots[at]?.caption ? <p className="fullshots-cap">{shots[at]!.caption}</p> : null}

      {many ? (
        <div ref={strip} className="fullshots-strip">
          {shots.map((s, i) => (
            <button key={s.src} type="button" aria-label={d.shotOpen(i + 1)}
                    aria-current={i === at ? 'true' : undefined} onClick={() => go(i)}>
              <Photo src={thumbOf(s.src)} fallback={fallback} />
            </button>
          ))}
        </div>
      ) : null}
    </dialog>
  );
}
