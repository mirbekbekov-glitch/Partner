'use client';

import { useEffect, useState } from 'react';
import { isFavorite, onFavoritesChange, toggleFavorite } from './favorites';
import { t, type Lang } from '@/lib/i18n';

/**
 * Сердечко на карточке объявления.
 *
 * Состояние читается ПОСЛЕ монтирования, а не при рендере: разметку
 * отдаёт сервер, а избранное лежит в браузере, и если нарисовать
 * заполненное сердце сразу, React поругается на расхождение с сервером.
 * До чтения сердце пустое — это честно: сервер и правда не знает.
 *
 * Кнопка, а не ссылка, и внутри карточки-ссылки стоит ОТДЕЛЬНО, поверх:
 * вложенная в <a> кнопка невалидна, и нажатие на сердце уводило бы на
 * страницу объекта.
 */
export function FavButton({
  lang, id, className,
}: {
  lang: Lang;
  id: string;
  className?: string;
}) {
  const d = t(lang);
  const [on, setOn] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setOn(isFavorite(id));
    setReady(true);
    return onFavoritesChange(() => setOn(isFavorite(id)));
  }, [id]);

  const label = on ? d.favRemove : d.favAdd;

  return (
    <button
      type="button"
      className={`fav${on ? ' is-on' : ''}${className ? ` ${className}` : ''}`}
      aria-pressed={ready ? on : undefined}
      title={label}
      aria-label={label}
      onClick={(e) => {
        // Карточка целиком — ссылка: без этого нажатие на сердце
        // одновременно открывало бы объявление.
        e.preventDefault();
        e.stopPropagation();
        setOn(toggleFavorite(id));
      }}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path
          d="M12 20.5 4.2 13a4.6 4.6 0 0 1 0-6.5 4.6 4.6 0 0 1 6.5 0l1.3 1.3 1.3-1.3a4.6 4.6 0 0 1 6.5 0 4.6 4.6 0 0 1 0 6.5z"
          fill={on ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
