'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Миниатюра в списке — с запасным видом.
 *
 * Снимок может не открыться, и это не редкость: часть объявлений пришла
 * с чужими ссылками — с Google Drive, из переписки, — а чужой хостинг
 * однажды перестаёт их отдавать или требует входа. Браузер в таком
 * случае рисует значок сломанной картинки, и в списке он читается как
 * поломка площадки, а не как протухшая чужая ссылка.
 *
 * Поэтому не открывшийся снимок показывается так же, как его отсутствие:
 * «нет фото». Это правда — снимка в списке действительно нет.
 *
 * Одного onError мало, и это проверено: страница приходит с сервера
 * готовой, браузер начинает грузить снимок сразу и успевает получить
 * отказ ДО того, как React подключит обработчики. Такое событие не
 * повторяется, и значок сломанной картинки остаётся висеть. Поэтому
 * после подключения состояние снимка проверяется ещё раз — по самому
 * элементу: загруженный и нулевой ширины значит «не открылся».
 */

export function Thumb({ src }: { src: string | null }) {
  const [failed, setFailed] = useState(false);
  const img = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const el = img.current;
    if (!el) return undefined;

    // Уже отказано до подключения — React об этом не узнает, проверяем
    // сами: загружен и нулевой ширины значит «не открылся».
    if (el.complete) {
      if (el.naturalWidth === 0) setFailed(true);
      return undefined;
    }

    // Ещё грузится: слушаем сам элемент, а не полагаемся на React.
    // Событие error не всплывает, и к моменту подключения оно могло уже
    // пройти мимо — прямой слушатель ловит и то, что случится дальше.
    const bad = () => setFailed(true);
    const settled = () => { if (el.naturalWidth === 0) setFailed(true); };
    el.addEventListener('error', bad);
    el.addEventListener('load', settled);
    return () => {
      el.removeEventListener('error', bad);
      el.removeEventListener('load', settled);
    };
  }, [src]);

  if (!src || failed) {
    return <span className="tbl-nopic">нет фото</span>;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img ref={img} src={src} alt="" loading="lazy" onError={() => setFailed(true)} />
  );
}
