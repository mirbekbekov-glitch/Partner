'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { keepPlace, takePlace } from './board-place';

/**
 * ДОСКА С ПРОКРУТКОЙ ВБОК, КОТОРУЮ ВИДНО.
 *
 * Доска и раньше прокручивалась вбок, но её полоса прокрутки стояла в
 * самом низу, а доска с шестьюдесятью карточками в колонке вытягивалась
 * на девятнадцать тысяч пикселей: до полосы надо было пролистать два
 * десятка экранов. Седьмая колонка просто обрезалась у края, и как её
 * увидеть, было непонятно.
 *
 * Теперь доска занимает остаток окна и прокручивается внутри себя: полоса
 * всегда у нижнего края экрана. Поверх — стрелки по краям, как кружок со
 * стрелкой в Битриксе: щелчок сдвигает на одну колонку. Стрелка
 * показывается, только когда в её сторону есть что смотреть.
 */
export function BoardScroller({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(false);
  const [right, setRight] = useState(false);

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setLeft(el.scrollLeft > 4);
    setRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  const onScroll = () => {
    measure();
    if (ref.current) keepPlace(ref.current.scrollLeft, ref.current.scrollTop);
  };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Доска занимает ровно то, что осталось от окна под шапкой, вкладками
    // и поиском: тогда её нижний край и полоса прокрутки вбок видны сразу,
    // без прокрутки страницы. Меньше 420 пикселей не сжимаем: на низком
    // окне пусть лучше прокрутится страница, чем доска станет щелью.
    const fit = () => {
      const top = el.getBoundingClientRect().top + window.scrollY;
      el.style.maxHeight = `${Math.max(420, window.innerHeight - top - 16)}px`;
      measure();
    };
    fit();
    // Вернулись из карточки крестиком — на ту же колонку и ту же высоту.
    const back = takePlace();
    if (back) el.scrollTo(back);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', fit);
    return () => { ro.disconnect(); window.removeEventListener('resize', fit); };
  }, [measure]);

  const step = (dir: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    const col = el.firstElementChild as HTMLElement | null;
    const width = col ? col.getBoundingClientRect().width + 12 : 240;
    el.scrollBy({ left: dir * width, behavior: 'smooth' });
  };

  return (
    <div className="board-scroller">
      {left ? (
        <button type="button" className="board-arrow board-arrow-left"
          aria-label="Показать колонки левее" onClick={() => step(-1)}>‹</button>
      ) : null}
      <div className="board" ref={ref} onScroll={onScroll}>
        {children}
      </div>
      {right ? (
        <button type="button" className="board-arrow board-arrow-right"
          aria-label="Показать колонки правее" onClick={() => step(1)}>›</button>
      ) : null}
    </div>
  );
}
