'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Фотография объекта с запасным видом.
 *
 * Ссылки на фото вставляют агенты руками, и они протухают: хостинг закрылся,
 * файл удалили, адрес опечатан. По значку сломанной картинки посетитель
 * судит не о ссылке, а об агентстве.
 *
 * Одного onError мало, и это проверено: браузер грузит картинку из серверной
 * разметки ДО того, как React оживит страницу, и к моменту навешивания
 * обработчика событие уже прошло. Поэтому после подключения мы ещё и
 * спрашиваем саму картинку: загрузка завершена, а ширины нет — значит, не
 * вышло. Тогда показываем то же, что и у объекта без фото, — рисунок,
 * который передан сюда готовым.
 */
export function Photo({ src, fallback, eager }: {
  src: string; fallback: React.ReactNode;
  /** Снимок первого экрана: грузить сразу, а не когда до него долистают. */
  eager?: boolean;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const [failed, setFailed] = useState(false);
  // Появление из прозрачности после загрузки (п.6). Картинка из разметки
  // может загрузиться ДО гидрации, и onLoad тогда не сработает: проверяем
  // complete вручную, иначе фото осталось бы невидимым под opacity: 0.
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const img = ref.current;
    if (!img || !img.complete) return;
    if (img.naturalWidth === 0) setFailed(true);
    else setLoaded(true);
  }, [src]);

  if (failed) return <>{fallback}</>;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img ref={ref} src={src} alt="" loading={eager ? 'eager' : 'lazy'}
         fetchPriority={eager ? 'high' : undefined}
         className={loaded ? 'ph loaded' : 'ph'}
         onLoad={() => setLoaded(true)} onError={() => setFailed(true)} />
  );
}
