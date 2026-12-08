'use client';

import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { thumbOf } from '@/lib/photo-url';

/**
 * Снимки объекта: полоса превью и просмотр во весь экран.
 *
 * ДО ЭТОГО. Карточка показывала первый снимок картинкой без ссылки, а
 * остальные — рядом миниатюр под раскрытием. Щёлкнуть было некуда:
 * чтобы разглядеть планировку, агент шёл в редактирование объекта или
 * открывал объявление на сайте. При этом в обоих местах грузился
 * ПОЛНЫЙ файл — по полтора-два мегабайта на снимок, — хотя показывался
 * он в двести пикселей шириной. Отсюда и «не прогружаются».
 *
 * ТЕПЕРЬ. В карточке стоят миниатюры (их кладёт загрузка рядом с
 * оригиналом), полный файл грузится ровно один — тот, который открыли.
 *
 * Свой просмотрщик, а не ссылка на файл в новой вкладке: вкладка
 * уводит со страницы, теряет место в ленте и не даёт листать. Здесь
 * стрелки, Esc и щелчок мимо снимка.
 *
 * ПРОСМОТР ЖИВЁТ В КОНЦЕ СТРАНИЦЫ, а не на своём месте в разметке.
 * Колонка сведений прилипает к верху, а `position: sticky` заводит
 * собственный слой — и всё, что внутри него, остаётся внутри, как бы
 * высоко ни поднимали z-index. Снимок во весь экран оказывался ПОД
 * карточками ленты, которые лежат в соседней колонке: разговор с
 * проигрывателем проступал сквозь фотографию. Портал выносит
 * просмотрщик из этого слоя в конец <body>, где перекрывать его
 * нечему.
 */
export function Gallery({ photos, alt }: { photos: string[]; alt: string }) {
  // Какой снимок открыт во весь экран. null — просмотр закрыт.
  const [at, setAt] = useState<number | null>(null);

  const close = useCallback(() => setAt(null), []);
  const step = useCallback((by: number) => {
    setAt((i) => (i === null ? null : (i + by + photos.length) % photos.length));
  }, [photos.length]);

  // Клавиши работают, только пока просмотр открыт: висящий обработчик
  // перехватывал бы стрелки у формы записи под ним.
  useEffect(() => {
    if (at === null) return undefined;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    };
    document.addEventListener('keydown', onKey);

    // Страница под просмотром не прокручивается: иначе колесо уводит
    // карточку, а снимок остаётся висеть посреди чужого места.
    const kept = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = kept;
    };
  }, [at, close, step]);

  if (photos.length === 0) return null;

  return (
    <>
      <button type="button" className="shot-main" onClick={() => setAt(0)}
              title="Открыть снимок">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={thumbOf(photos[0])} alt={`Фото: ${alt}`} />
        {photos.length > 1 ? <span className="shot-count">{photos.length}</span> : null}
      </button>

      {photos.length > 1 ? (
        <div className="shot-strip">
          {photos.slice(1).map((url, i) => (
            <button key={url} type="button" onClick={() => setAt(i + 1)}
                    title={`Открыть снимок ${i + 2}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={thumbOf(url)} alt={`Фото ${i + 2}: ${alt}`} loading="lazy" />
            </button>
          ))}
        </div>
      ) : null}

      {at !== null ? createPortal(
        /* Подложка закрывает по щелчку; сам снимок — нет, иначе
           промах по стрелке закрывал бы просмотр. */
        <div className="shot-view" role="dialog" aria-modal="true"
             aria-label={`Фото ${at + 1} из ${photos.length}`}
             onClick={close}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photos[at]} alt={`Фото ${at + 1}: ${alt}`}
               onClick={(e) => e.stopPropagation()} />

          <button type="button" className="shot-x" onClick={close} aria-label="Закрыть">✕</button>

          {photos.length > 1 ? (
            <>
              <button type="button" className="shot-prev" aria-label="Предыдущий снимок"
                      onClick={(e) => { e.stopPropagation(); step(-1); }}>‹</button>
              <button type="button" className="shot-next" aria-label="Следующий снимок"
                      onClick={(e) => { e.stopPropagation(); step(1); }}>›</button>
              <span className="shot-at">{at + 1} / {photos.length}</span>
            </>
          ) : null}
        </div>,
        document.body,
      ) : null}
    </>
  );
}
