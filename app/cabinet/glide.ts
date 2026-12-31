'use client';

import { useCallback, useLayoutEffect, useRef } from 'react';

/** Старше этого снимок не годится: ответа сервера не дождались, экран другой. */
const FRESH_MS = 8000;

/**
 * Плавный переезд вместо скачка: карточка доски едет на новый этап, а
 * список дел смыкается, когда дело выполнено.
 *
 * `snap()` зовут ДО перемены: он запоминает, где что стояло. После того
 * как `now` изменилось, каждый элемент с `data-glide` проезжает от старого
 * места к новому. Без снимка ничего не движется, поэтому открытие страницы
 * и чужие обновления экран не дёргают.
 *
 * Кто просил меньше движения — видит результат сразу.
 */
export function useGlide(within: string, now: unknown) {
  const old = useRef<{ at: number; places: Map<string, DOMRect> } | null>(null);
  const all = useCallback(
    () => document.querySelectorAll<HTMLElement>(`${within} [data-glide]`), [within]);

  const snap = useCallback(() => {
    const places = new Map<string, DOMRect>();
    for (const el of all()) places.set(el.dataset.glide!, el.getBoundingClientRect());
    old.current = { at: performance.now(), places };
  }, [all]);

  useLayoutEffect(() => {
    const was = old.current;
    old.current = null;
    if (!was || performance.now() - was.at > FRESH_MS) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    // Сперва все замеры, потом движение: иначе браузер пересчитывал бы
    // раскладку на каждой из двухсот карточек.
    const moves = [...all()].map((el) => ({
      el, from: was.places.get(el.dataset.glide!), to: el.getBoundingClientRect(),
    }));
    const seen = (r: DOMRect) => r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
    for (const { el, from, to } of moves) {
      if (!from) {
        if (seen(to)) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
        continue;
      }
      const dx = from.left - to.left;
      const dy = from.top - to.top;
      if (Math.abs(dx) + Math.abs(dy) < 2 || (!seen(from) && !seen(to))) continue;
      el.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
        { duration: 280, easing: 'cubic-bezier(.2, .8, .2, 1)' },
      );
    }
  }, [now, all]);

  return snap;
}
