'use client';

import { useState } from 'react';
import { Images } from 'lucide-react';
import { Photo } from '../../../Photo';
import { Viewer, type Shot } from './Viewer';
import { t, type Lang } from '@/lib/i18n';

type Slot = { photo: string | null; facade: React.ReactNode; caption?: string | null };

/**
 * Снимки объекта: три на странице, все — в просмотре.
 *
 * Нажатие на любой снимок открывает его на весь экран. Раньше нажатие на
 * боковой менял его местами с главным, и только: снимок оставался
 * обрезанным под рамку, а четвёртый и дальше не показывались нигде.
 *
 * Места без снимка занимает рисунок-фасад, и он не кнопка: открывать там
 * нечего.
 */
export function Gallery({ lang, slots, shots }: { lang: Lang; slots: Slot[]; shots: Shot[] }) {
  const d = t(lang);
  // Номер открытого снимка; null — просмотр закрыт.
  const [open, setOpen] = useState<number | null>(null);
  const hidden = shots.length - slots.length;

  const tile = (slot: Slot, i: number) => {
    const last = i === slots.length - 1;
    if (!slot.photo) return <div key={i} className="pic">{slot.facade}</div>;
    return (
      <button key={i} type="button" className="pic pic-btn" onClick={() => setOpen(i)}
              aria-label={d.shotOpen(i + 1)}>
        <Photo src={slot.photo} fallback={slot.facade} eager={i === 0} signed />
        {/* Подпись агента: то, что он сказал бы голосом на показе. */}
        {i === 0 && slot.caption ? <span className="pic-cap">{slot.caption}</span> : null}
        {last && hidden > 0 ? <span className="pic-more num" aria-hidden="true">+{hidden}</span> : null}
      </button>
    );
  };

  return (
    <div className="gal">
      <div className="gal-main">
        {tile(slots[0]!, 0)}
        {shots.length > 1 ? (
          <button type="button" className="gal-all" onClick={() => setOpen(0)}>
            <Images size={16} aria-hidden="true" />{d.shotsAll(shots.length)}
          </button>
        ) : null}
      </div>
      <div className="side">{slots.slice(1).map((s, i) => tile(s, i + 1))}</div>
      {open === null ? null : (
        <Viewer lang={lang} shots={shots} start={open} fallback={slots[0]!.facade}
                onClose={() => setOpen(null)} />
      )}
    </div>
  );
}
