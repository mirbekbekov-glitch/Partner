'use client';

/**
 * Избранное посетителя — в браузере, без регистрации.
 *
 * Решение владельца, 07.12.2026: сердечко должно работать с первого
 * нажатия. Просить регистрацию за первое же ♡ — потерять человека на
 * шаге, который ему ничего не даёт: он ещё не выбрал, он смотрит.
 *
 * Цена решения названа честно: подборка живёт в ОДНОМ браузере и
 * теряется при смене устройства и при чистке данных. Поэтому у подборки
 * есть кнопка «отправить агенту» — единственный способ сделать её
 * долговечной, и заодно то, ради чего всё это и нужно: подборка
 * становится заявкой в CRM, с телефоном и списком объектов.
 *
 * Своё событие, а не только storage: `storage` браузер шлёт ДРУГИМ
 * вкладкам, а счётчику в шапке нужно обновиться в этой же.
 */

const KEY = 'fav';
const EVENT = 'fav-changed';

/** Что лежит в хранилище: идентификаторы объектов, новые сверху. */
export function readFavorites(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    // Чужое значение не должно ронять каталог: берём только строки.
    return list.filter((v): v is string => typeof v === 'string').slice(0, 200);
  } catch {
    return [];
  }
}

function write(list: string[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, 200)));
  } catch {
    // Приватный режим и переполненное хранилище: сердечко просто не
    // запомнится, и это лучше, чем белая страница.
  }
  window.dispatchEvent(new CustomEvent(EVENT));
}

export function isFavorite(id: string): boolean {
  return readFavorites().includes(id);
}

/** Переключить и вернуть новое состояние. */
export function toggleFavorite(id: string): boolean {
  const list = readFavorites();
  const had = list.includes(id);
  write(had ? list.filter((v) => v !== id) : [id, ...list]);
  return !had;
}

export function clearFavorites(): void {
  write([]);
}

/** Подписка на изменения — для счётчика в шапке и списка избранного. */
export function onFavoritesChange(fn: () => void): () => void {
  const handler = () => fn();
  window.addEventListener(EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}
