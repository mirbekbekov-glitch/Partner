'use client';

import { useEffect, useRef, useState } from 'react';
import type { AgencyLine } from '@/lib/agency';
import { phoneDigits } from '@/lib/contact-links';

/**
 * ПЛАВАЮЩАЯ КНОПКА «НАПИСАТЬ В WHATSAPP».
 *
 * Карточка объекта и так ведёт к агенту, который этот объект держит, —
 * там разговор начинается с дела. Эта кнопка для другого случая: человек
 * на списке, на карте, на странице цены, вопрос у него есть, а номера
 * перед глазами нет, и листать до подвала он не станет.
 *
 * НЕ «отдел продаж». Отдельного номера у агентства нет: в списке личные
 * мобильные агентов, и 11 декабря 2026 владелец решил не выдумывать
 * контору, которой нет. Поэтому кнопка не обещает «мы», а показывает,
 * кому пишешь, по имени. Если номер с WhatsApp один, список не нужен —
 * кнопка ведёт прямо в чат.
 *
 * Пустой не бывает: страниц без WhatsApp-номеров она просто не рисует.
 * Кнопка в пустоту хуже отсутствия кнопки.
 */
export function WhatsappBubble({ lines, label, pick }: {
  lines: AgencyLine[];
  /** Подпись кнопки — она же для экранного диктора. */
  label: string;
  /** Заголовок списка, когда номеров несколько. */
  pick: string;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  /* Закрыть по Esc и по щелчку мимо — иначе список останется висеть над
     каталогом и закроет собой карточки. */
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  const ready = lines.filter((l) => phoneDigits(l.href));
  if (ready.length === 0) return null;

  const href = (line: AgencyLine) => `https://wa.me/${phoneDigits(line.href)}`;

  // Один номер — выбирать не из чего, и лишний щелчок только мешает.
  if (ready.length === 1) {
    return (
      <a className="wa-bubble" href={href(ready[0])}
         target="_blank" rel="noopener noreferrer" aria-label={label} title={label}>
        <WaMark />
      </a>
    );
  }

  return (
    <div className="wa-wrap" ref={box}>
      {open ? (
        <div className="wa-list" role="group" aria-label={pick}>
          <p className="wa-list-head">{pick}</p>
          {ready.map((line) => (
            <a key={line.href} href={href(line)} target="_blank" rel="noopener noreferrer">
              <span className="wa-who">{line.name ?? line.display}</span>
              {line.name ? <span className="wa-num mono">{line.display}</span> : null}
            </a>
          ))}
        </div>
      ) : null}
      <button type="button" className="wa-bubble" aria-expanded={open}
              aria-label={label} title={label} onClick={() => setOpen((was) => !was)}>
        <WaMark />
      </button>
    </div>
  );
}

/* Трубка в кружке — узнаваемый знак мессенджера, нарисованный у себя:
   чужой логотип в репозиторий не кладём. */
function WaMark() {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 2a8 8 0 1 1-4.1 14.9l-.3-.2-2.6.7.7-2.5-.2-.3A8 8 0 0 1 12 4Z"/>
      <path fill="currentColor" d="M9.2 7.6c-.2-.5-.4-.5-.6-.5h-.5c-.2 0-.5.1-.700.4-.3.3-.9.9-.9 2.1s.9 2.4 1 2.6c.1.2 1.7 2.8 4.3 3.8 2.1.8 2.6.7 3 .6.5 0 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2l-.5-.3-1.6-.8c-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1-.2-.1-1-.4-1.9-1.2-.7-.6-1.2-1.4-1.3-1.6-.1-.2 0-.4.1-.5l.4-.5c.1-.2.2-.3.2-.5s0-.3-.1-.5l-.7-1.6Z"/>
    </svg>
  );
}
