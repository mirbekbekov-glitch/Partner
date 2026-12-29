/**
 * Где агент был на доске, когда открыл карточку.
 *
 * Адрес — в sessionStorage: переживает обновление карточки и не мешает
 * другой вкладке. Место прокрутки — просто в памяти: оно нужно на один
 * переход, а после обновления доска всё равно строится заново.
 */
const KEY = 'lt:board';
const BASE = '/cabinet/funnels';

let place = { left: 0, top: 0 };
let returning = false;

export function rememberBoard(href: string): void {
  try { sessionStorage.setItem(KEY, href); } catch { /* приватное окно */ }
}

/** Последняя открытая доска — со вкладкой и отбором. */
export function lastBoard(): string | null {
  try {
    const v = sessionStorage.getItem(KEY);
    return v && (v === BASE || v.startsWith(`${BASE}?`)) ? v : null;
  } catch { return null; }
}

export const keepPlace = (left: number, top: number): void => { place = { left, top }; };

/** Нажали крестик: следующая доска откроется на том же месте. */
export const comeBack = (): void => { returning = true; };

/** Место, если на доску вернулись крестиком. Спрашивают один раз. */
export function takePlace(): { left: number; top: number } | null {
  const p = returning ? place : null;
  returning = false;
  return p;
}
