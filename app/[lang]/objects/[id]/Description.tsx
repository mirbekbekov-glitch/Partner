'use client';

import { useRef, useState } from 'react';
import { t, type Lang } from '@/lib/i18n';

/** Короче этого прятать нечего: кнопка заняла бы больше места, чем текст. */
const LONG = 700;
const LINES = 14;

/**
 * Описание объекта: длинное показывается началом, остальное — по кнопке.
 *
 * Текст в разметке всегда целиком: поисковику и диктору он нужен весь,
 * обрезан только вид.
 */
export function Description({ lang, text }: { lang: Lang; text: string }) {
  const d = t(lang);
  const long = text.length > LONG || text.split('\n').length > LINES;
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  return (
    <>
      <div ref={box} id="desc-text" className={`desc-text${long && !open ? ' desc-cut' : ''}`}>{text}</div>
      {long ? (
        <button type="button" className="desc-more" aria-expanded={open} aria-controls="desc-text"
                onClick={() => {
                  // Свернули снизу длинного текста — вернуть к его началу,
                  // иначе человек остаётся посреди чужого раздела.
                  if (open) box.current?.closest('section')?.scrollIntoView({ block: 'start' });
                  setOpen(!open);
                }}>
          {open ? d.descLess : d.descMore}
        </button>
      ) : null}
    </>
  );
}
