'use client';

import { useEffect, useRef, useState } from 'react';
import sign from '../public/liberterra-dark.png';
import { isOwnPhoto } from '@/lib/photo-url';

/** Сборка сайта отдаёт объект с полем src, стенд — саму строку. */
const SIGN = (sign as unknown as { src?: string }).src ?? (sign as unknown as string);

/**
 * Срезала ли рамка угол, в который впечатан знак.
 *
 * Знак Liberterra стоит в правом нижнем углу самого снимка (см.
 * lib/photo-watermark.ts), а карточка показывает снимок обрезанным. Пока
 * формы близки, снимок просто прижат к этому углу. Но вертикальный кадр
 * в широкой рамке от этого показал бы один пол: его оставляем по центру,
 * знак уходит за край целиком, и он рисуется поверх. Пороги взяты так,
 * чтобы от впечатанного знака не оставалось куска рядом с новым.
 */
function signLost(img: HTMLImageElement): boolean {
  if (!img.clientHeight || !img.naturalHeight) return false;
  const r = (img.naturalWidth / img.naturalHeight) / (img.clientWidth / img.clientHeight);
  return r < 0.75 || r > 1.7;
}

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
export function Photo({ src, fallback, eager, signed }: {
  src: string; fallback: React.ReactNode;
  /** Снимок первого экрана: грузить сразу, а не когда до него долистают. */
  eager?: boolean;
  /** Снимок объекта в рамке, которая его обрезает: знак обязан быть виден. */
  signed?: boolean;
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

  // У чужой ссылки впечатанного знака нет вовсе.
  const foreign = !isOwnPhoto(src.replace(/@thumb\.webp$/, ''));
  const [lost, setLost] = useState(false);
  useEffect(() => {
    const img = ref.current;
    if (!signed || !loaded || !img) return;
    const look = () => setLost(signLost(img));
    look();
    // Рамка меняет форму вместе с окном: на телефоне она другая.
    const watch = new ResizeObserver(look);
    watch.observe(img);
    return () => watch.disconnect();
  }, [signed, loaded, src]);

  if (failed) return <>{fallback}</>;

  const photo = (
    // eslint-disable-next-line @next/next/no-img-element
    <img ref={ref} src={src} alt="" loading={eager ? 'eager' : 'lazy'}
         fetchPriority={eager ? 'high' : undefined}
         className={`ph${loaded ? ' loaded' : ''}${signed && !lost ? ' to-sign' : ''}`}
         onLoad={() => setLoaded(true)} onError={() => setFailed(true)} />
  );
  if (!signed || !loaded || !(lost || foreign)) return photo;
  return (
    <>
      {photo}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="ph-sign" src={SIGN} alt="" width={664} height={144} />
    </>
  );
}
