'use client';

import { useRef, useState } from 'react';

/**
 * Перетаскивание карточки между колонками доски.
 *
 * Вынесено из доски сделок, когда такой же доской обзавелись
 * потребности. Копия этих ста строк разошлась бы с оригиналом в первую же
 * правку: порог срабатывания, захват указателя и подавление клика после
 * броска — вещи, которые чинят в одном месте и забывают во втором.
 *
 * Захват на Pointer Events, а НЕ на штатном HTML5 drag-and-drop. Тот на
 * тач-экранах не срабатывает вовсе: ни draggable, ни dragstart там не
 * возникают, и доска на телефоне превращалась в список с кнопками.
 *
 * Пальцем карточка берётся за ручку ⠿ — только у неё снят touch-action.
 * Будь перетаскиваемой вся карточка, колонку нельзя было бы прокрутить:
 * любое движение пальца уходило бы в перетаскивание. Мышью можно тянуть
 * за что угодно, кроме ссылки и кнопок.
 *
 * Перетаскивание — удобство, а не единственный путь: доска обязана
 * оставить и кнопки перехода. Мышь есть не у всех, и клавиатура с пальцем
 * должны уметь то же самое.
 */

/** Порог в пикселях, ниже которого движение — это нажатие, а не бросок. */
const THRESHOLD = 6;

type Drag<K> = {
  id: string;
  from: K;
  el: HTMLElement;
  dx: number;
  dy: number;
  w: number;
  x0: number;
  y0: number;
  started: boolean;
};

export type CardDrag<K extends string> = {
  /** Карточка, которую сейчас тянут, — ей задают data-dragging. */
  dragging: string | null;
  /** Колонка под указателем — ей задают data-over. */
  over: K | null;
  /** Обработчики для карточки. Выключённая карточка их не получает. */
  handlers: (id: string, from: K, enabled: boolean) => {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => void;
    onClickCapture: (e: React.MouseEvent<HTMLElement>) => void;
  };
};

/**
 * keys — колонки, в которые МОЖНО бросить. Колонка, которой здесь нет,
 * целью не станет: карточка вернётся на место. Это не забывчивость, а
 * способ показать состояние, в которое переводят не доской.
 */
export function useCardDrag<K extends string>({
  keys,
  onDrop,
  busy = false,
}: {
  keys: readonly K[];
  onDrop: (id: string, to: K) => void;
  busy?: boolean;
}): CardDrag<K> {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<K | null>(null);
  const drag = useRef<Drag<K> | null>(null);
  // Перетаскивание кончается кликом по той же точке. Без этого отпускание
  // карточки над ссылкой уводило бы на страницу карточки.
  const justDragged = useRef(false);

  const columnUnder = (x: number, y: number): K | null => {
    const el = document.elementFromPoint(x, y);
    const col = el instanceof Element ? el.closest('[data-stage]') : null;
    const key = col?.getAttribute('data-stage');
    return keys.some((k) => k === key) ? (key as K) : null;
  };

  const handlers = (id: string, from: K, enabled: boolean) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (!enabled || busy) return;
      if (e.button) return;
      const t = e.target as HTMLElement;
      if (t.closest('button') || t.closest('a')) return;
      // Пальцем — только за ручку, иначе колонка перестанет прокручиваться.
      if (e.pointerType === 'touch' && !t.closest('[data-grip]')) return;

      const el = e.currentTarget;
      const r = el.getBoundingClientRect();
      drag.current = {
        id, from, el, w: r.width,
        dx: e.clientX - r.left, dy: e.clientY - r.top,
        x0: e.clientX, y0: e.clientY, started: false,
      };
      // Захват указателя: события продолжают приходить карточке, даже когда
      // палец ушёл за её границы. В обёртке, потому что брошенное здесь
      // исключение оставило бы карточку намертво приклеенной к курсору.
      try { el.setPointerCapture(e.pointerId); } catch { /* обойдёмся без захвата */ }
    },

    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const g = drag.current;
      if (!g) return;
      if (!g.started) {
        // Порог: иначе обычное нажатие по карточке считалось бы перетаскиванием.
        if (Math.abs(e.clientX - g.x0) + Math.abs(e.clientY - g.y0) < THRESHOLD) return;
        g.started = true;
        g.el.style.width = `${g.w}px`;
        setDragging(g.id);
      }
      e.preventDefault();
      g.el.style.left = `${e.clientX - g.dx}px`;
      g.el.style.top = `${e.clientY - g.dy}px`;
      setOver(columnUnder(e.clientX, e.clientY));
    },

    onPointerUp: end,
    onPointerCancel: end,

    onClickCapture: (e: React.MouseEvent<HTMLElement>) => {
      if (!justDragged.current) return;
      justDragged.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  });

  function end(e: React.PointerEvent<HTMLElement>) {
    const g = drag.current;
    if (!g) return;
    drag.current = null;
    if (!g.started) { setDragging(null); setOver(null); return; }

    g.el.style.width = '';
    g.el.style.left = '';
    g.el.style.top = '';
    justDragged.current = true;
    setDragging(null);
    setOver(null);

    // Отпустили мимо колонки — карточка возвращается на место, а не теряется.
    const to = columnUnder(e.clientX, e.clientY);
    if (to && to !== g.from) onDrop(g.id, to);
  }

  return { dragging, over, handlers };
}
