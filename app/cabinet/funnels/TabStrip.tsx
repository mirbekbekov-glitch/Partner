'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/**
 * Вкладки воронок одной строкой, которая на телефоне листается вбок.
 *
 * Общие .tabs на узком экране переносятся: прокрутка прячет последнюю
 * вкладку, и о ней не узнают. Здесь вкладок пять, перенос занимал три
 * строки, и доска начиналась с середины экрана. Возражение против
 * прокрутки снимается двумя вещами: выбранная вкладка сама встаёт в
 * видимую часть, а край, за которым есть ещё, тает (data-more).
 */
export function TabStrip({ active, children }: { active: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const mark = () => {
      const left = el.scrollLeft > 4;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
      el.dataset.more = left && right ? 'both' : left ? 'left' : right ? 'right' : 'none';
    };
    // Только scrollLeft самой полосы: scrollIntoView сдвинул бы и страницу.
    const current = el.querySelector<HTMLElement>('[aria-current="page"]');
    if (current) {
      const strip = el.getBoundingClientRect();
      const tab = current.getBoundingClientRect();
      el.scrollLeft += tab.left + tab.width / 2 - (strip.left + strip.width / 2);
    }
    mark();
    el.addEventListener('scroll', mark, { passive: true });
    const seen = new ResizeObserver(mark);
    seen.observe(el);
    return () => {
      el.removeEventListener('scroll', mark);
      seen.disconnect();
    };
  }, [active]);

  return (
    <nav ref={ref} className="tabs tabstrip" aria-label="Воронка">
      {children}
    </nav>
  );
}
