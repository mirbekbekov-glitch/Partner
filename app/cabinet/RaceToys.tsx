'use client';

import { useRef, useState, type PointerEvent, type ReactNode } from 'react';

/**
 * Человечков гонки можно таскать мышкой — просто так, для настроения.
 *
 * Отпустил — вернулся на своё место: положение на дорожке это счёт, и
 * мышкой его не поправишь. Поэтому сдвиг живёт только в стиле, пока держат,
 * и никуда не сохраняется.
 */

type Spot = { x: number; y: number };

/** Меньше этого сдвига — щелчок, а не перетаскивание. */
const SLOP = 5;

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Возврат пружиной: проскочил, качнулся и встал. put рисует положение. */
function springBack(from: Spot, put: (p: Spot | null) => void): () => void {
  if (calm()) { put(null); return () => {}; }
  const began = performance.now();
  let frame = requestAnimationFrame(function step(t) {
    const s = Math.max(0, t - began) / 1000;
    const k = Math.exp(-5.2 * s) * Math.cos(13 * s);
    if (s > 1.1) { put(null); return; }
    put({ x: from.x * k, y: from.y * k });
    frame = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(frame);
}

type Grip = {
  id: number; start: Spot; at: Spot; moved: boolean;
  put: (p: Spot | null) => void; done?: (moved: boolean) => boolean | void;
};

/**
 * Захват и возврат. Положение пишется прямо в стиль, мимо React: дашборд
 * на каждый пиксель движения перерисовывать незачем.
 */
function useGrip() {
  const grip = useRef<Grip | null>(null);
  const stop = useRef<() => void>(() => {});

  return {
    grab(e: PointerEvent<HTMLElement>, put: Grip['put'], done?: Grip['done']) {
      if (e.button !== 0 || grip.current) return;
      stop.current();
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.dataset.held = '';
      grip.current = {
        id: e.pointerId, start: { x: e.clientX, y: e.clientY }, at: { x: 0, y: 0 }, moved: false, put, done,
      };
    },
    move(e: PointerEvent<HTMLElement>) {
      const g = grip.current;
      if (!g || g.id !== e.pointerId) return;
      g.at = { x: e.clientX - g.start.x, y: e.clientY - g.start.y };
      if (!g.moved && Math.hypot(g.at.x, g.at.y) < SLOP) return;
      g.moved = true;
      g.put(g.at);
    },
    drop(e: PointerEvent<HTMLElement>) {
      const g = grip.current;
      if (!g || g.id !== e.pointerId) return;
      grip.current = null;
      const box = e.currentTarget;
      delete box.dataset.held;
      // Отменённое касание (страницу начали листать) — не щелчок.
      const kept = e.type === 'pointerup' && g.done?.(g.moved) === true;
      if (kept || !g.moved) { g.put(null); return; }
      box.dataset.back = '';
      const cancel = springBack(g.at, (p) => { g.put(p); if (!p) delete box.dataset.back; });
      stop.current = () => { cancel(); delete box.dataset.back; };
    },
  };
}

/** Бегун: в воздухе перебирает ногами и клонится туда, куда тащат. */
export function RunnerToy({ children }: { children: ReactNode }) {
  const box = useRef<HTMLSpanElement>(null);
  const { grab, move, drop } = useGrip();
  const put = (p: Spot | null) => {
    const el = box.current;
    if (!el) return;
    el.style.translate = p ? `${p.x}px ${p.y}px` : '';
    el.style.setProperty('--tilt', p ? `${Math.max(-28, Math.min(28, p.x / 6))}deg` : '0deg');
  };
  return (
    <span className="race-runner" ref={box} onPointerDown={(e) => grab(e, put)}
      onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}>
      {children}
    </span>
  );
}

const PLOP = ['Алма быш, оозума түш!', 'Ой! Ладно, звоню…', 'Ещё пять минут…', 'Само не упадёт, да?'];
const YUM = ['Ням! За работу', 'Вкусно. Кому звонить?', 'А ещё одно?'];

/**
 * Сидящий. Его можно стащить со скамейки, яблоко — сорвать с ветки.
 *
 * Щелчок по человечку: яблоко падает ему на голову. Донёс яблоко до рта —
 * съел. Новое вырастает само.
 */
export function SitterToy({ children }: { children: ReactNode }) {
  const box = useRef<HTMLSpanElement>(null);
  const { grab, move, drop } = useGrip();
  const [say, setSay] = useState<string | null>(null);
  const turn = useRef(0);
  const busy = useRef(false);

  const part = (name: string) => box.current?.querySelector<SVGGElement>(name) ?? null;
  // Рисунок уменьшен: точка на экране — это больше единицы в рисунке.
  const scale = () => {
    const svg = box.current?.querySelector('svg');
    return svg ? svg.viewBox.baseVal.width / svg.getBoundingClientRect().width : 1;
  };
  const putter = (name: string) => {
    const el = part(name);
    const k = scale();
    return (p: Spot | null) => {
      if (el) el.style.transform = p ? `translate(${p.x * k}px, ${p.y * k}px)` : '';
    };
  };

  /** Сцена на две секунды: класс включает анимацию, реплика — рядом. */
  const play = (act: 'bonk' | 'yum', lines: string[]) => {
    const el = box.current;
    if (!el) return;
    busy.current = true;
    el.dataset.act = act;
    setSay(lines[turn.current++ % lines.length]);
    setTimeout(() => {
      busy.current = false;
      delete el.dataset.act;
      setSay(null);
    }, 2200);
  };

  const down = (e: PointerEvent<HTMLSpanElement>) => {
    if (busy.current) return;
    if (!(e.target as Element).closest('.st-pull')) {
      grab(e, putter('.st-man'), (moved) => { if (!moved) play('bonk', PLOP); });
      return;
    }
    grab(e, putter('.st-pull'), (moved) => {
      const a = part('.st-red')?.getBoundingClientRect();
      const h = part('.st-head')?.getBoundingClientRect();
      if (!moved || !a || !h) return false;
      const near = Math.hypot(
        a.x + a.width / 2 - h.x - h.width / 2, a.y + a.height / 2 - h.y - h.height / 2,
      ) < h.width * 0.75;
      if (near) play('yum', YUM);
      return near;
    });
  };

  return (
    <span className="sitter-box" ref={box} onPointerDown={down}
      onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}>
      {children}
      {say ? <span className="st-say" aria-hidden>{say}</span> : null}
    </span>
  );
}
