'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Число статистики, доезжающее от 0 до значения за ~600мс на
 * requestAnimationFrame (п.7). Анимация ровно один раз на монтирование:
 * при навигации на страницу она повторяется (это и есть «первая загрузка
 * страницы»), но не на каждый ререндер того же экрана.
 *
 * Начальное состояние равно итогу — чтобы серверная разметка и первая
 * клиентская совпали (без гидрационного рассинхрона) и чтобы при
 * выключенном JS число было правильным. Разбег запускается уже в эффекте.
 *
 * При prefers-reduced-motion, saveData или 2g число показывается сразу:
 * разбег — это анимация появления, а её на таких условиях не делаем.
 */
export function Counter({ value, duration = 600 }: { value: number; duration?: number }) {
  const [shown, setShown] = useState(value);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    if (value <= 0) return;

    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const conn = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    const slow = !!conn && (conn.saveData === true
      || conn.effectiveType === '2g' || conn.effectiveType === 'slow-2g');
    if (reduce || slow) return; // итог уже на экране

    let raf = 0;
    const start = performance.now();
    setShown(0);
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3); // ease-out: мягкое торможение
      setShown(Math.round(value * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);

  return <>{shown}</>;
}
