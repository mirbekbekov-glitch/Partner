'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronRight, X } from 'lucide-react';

/**
 * Плашка дашборда: одна строка на виду, блок целиком — всплывающим окном.
 *
 * На главной стояло двенадцать блоков сразу, и то, за что пора браться,
 * терялось среди справок, которые смотрят раз в неделю. Плашка говорит
 * главное число, подробности — по щелчку.
 *
 * Диалог родной: Escape, фокус внутри и возврат его на плашку делает
 * браузер. Содержимое рисуется, только пока окно открыто: графикам за
 * закрытой дверью считать нечего.
 */
export function DashPop({ title, note, icon, hue, wide = false, row = false, children }: {
  title: string;
  /** Главное одной строкой. */
  note: ReactNode;
  icon: ReactNode;
  hue: string;
  /** Широкое окно: графики и таблицы. */
  wide?: boolean;
  /** Строка во всю ширину, название и число рядом. */
  row?: boolean;
  children: ReactNode;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId();

  useEffect(() => {
    if (open && !box.current?.open) box.current?.showModal();
  }, [open]);

  return (
    <>
      <button type="button" className="pop-tile" data-hue={hue} data-row={row ? '' : undefined}
        aria-haspopup="dialog" aria-labelledby={`${id}-t`} aria-describedby={`${id}-n`}
        onClick={() => setOpen(true)}>
        <span className="nav-mark" aria-hidden>{icon}</span>
        <span className="pop-text">
          <b id={`${id}-t`}>{title}</b>
          <span id={`${id}-n`} className="pop-note">{note}</span>
        </span>
        <ChevronRight size={18} aria-hidden className="today-go" />
      </button>
      <dialog ref={box} className="pop" data-wide={wide ? '' : undefined} aria-label={title}
        onClose={() => setOpen(false)}
        // Щелчок мимо окна закрывает его. Цель — сам диалог, только когда
        // попали в подложку: внутри всё занимает .pop-in.
        onClick={(e) => { if (e.target === e.currentTarget) box.current?.close(); }}>
        {open ? (
          <div className="pop-in">
            <button type="button" className="showing-x pop-x" aria-label="Закрыть"
              onClick={() => box.current?.close()}>
              <X size={20} aria-hidden />
            </button>
            <div className="dash-stack">{children}</div>
          </div>
        ) : null}
      </dialog>
    </>
  );
}
