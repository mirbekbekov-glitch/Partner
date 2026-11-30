'use client';

import { useEffect } from 'react';
import { useToast } from '../../../Toaster';

/**
 * Тост «сохранено» после возврата с формы.
 *
 * Сохранение объекта кончается redirect-ом на карточку, и состояние формы
 * до неё не доезжает: об удачном сохранении сказать нечем. Поэтому форма
 * ставит в адрес метку, а карточка её здесь читает.
 *
 * Метка тут же снимается через replaceState: иначе обновление страницы
 * или возврат по истории показывали бы тост снова, уже без события.
 * Читаем location, а не useSearchParams: хук тянет за собой Suspense и
 * динамическую отрисовку, а нам нужно одно разовое чтение после загрузки.
 */
export function SavedToast() {
  const { showToast } = useToast();

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const message = q.has('created')
      ? 'Объект создан.'
      : q.has('saved')
        ? 'Изменения сохранены.'
        : null;
    if (!message) return;

    showToast(message, 'success');

    q.delete('created');
    q.delete('saved');
    const rest = q.toString();
    window.history.replaceState(
      null,
      '',
      window.location.pathname + (rest ? `?${rest}` : ''),
    );
  }, [showToast]);

  return null;
}
