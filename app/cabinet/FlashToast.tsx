'use client';

import { useEffect } from 'react';
import { useToast } from '../Toaster';

/**
 * Тост о том, что случилось на предыдущей странице.
 *
 * Сохранение, создание и удаление кончаются redirect-ом, и состояние формы
 * до новой страницы не доезжает: сказать об удаче нечем. Поэтому действие
 * ставит в адрес метку, а страница, куда оно привело, читает её здесь.
 *
 * Метка тут же снимается через replaceState: иначе обновление страницы или
 * возврат по истории показывали бы тост снова, уже без события.
 *
 * Читаем location, а не useSearchParams: хук тянет за собой Suspense и
 * динамическую отрисовку, а нам нужно одно разовое чтение после загрузки.
 */
const MESSAGES: Record<string, string> = {
  created: 'Объект создан.',
  saved: 'Изменения сохранены.',
  deleted: 'Объект удалён.',
};

export function FlashToast() {
  const { showToast } = useToast();

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const mark = Object.keys(MESSAGES).find((k) => q.has(k));
    if (!mark) return;

    showToast(MESSAGES[mark], 'success');

    q.delete(mark);
    const rest = q.toString();
    window.history.replaceState(
      null,
      '',
      window.location.pathname + (rest ? `?${rest}` : ''),
    );
  }, [showToast]);

  return null;
}
