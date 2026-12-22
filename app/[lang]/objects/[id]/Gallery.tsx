'use client';

import { useState } from 'react';
import { Photo } from '../../../Photo';

type Slot = { photo: string | null; facade: React.ReactNode; caption?: string | null };

/**
 * Интерактивная галерея объекта.
 *
 * Получает три слота с сервера (фото или рисунок-фасад). Клик по боковому
 * снимку делает его главным — Photo уже умеет fade-in при загрузке, поэтому
 * смена сопровождается кроссфейдом без дополнительных анимаций.
 *
 * key={active} на главном слоте сбрасывает Photo и запускает fade-in заново
 * при каждом переключении, даже если src совпал бы.
 */
export function Gallery({ slots }: { slots: Slot[] }) {
  const [active, setActive] = useState(0);

  const main = slots[active];
  const sides = slots.map((s, i) => ({ slot: s, idx: i })).filter(({ idx }) => idx !== active);

  return (
    <div className="gal">
      <div className="pic">
        {main.photo
          ? <Photo key={active} src={main.photo} fallback={main.facade} eager />
          : main.facade}
        {/* Подпись агента под снимком: то, что он сказал бы голосом на
            показе. Листать восемь одинаковых комнат и гадать, что
            именно показывают, посетителю не обязательно. */}
        {main.caption ? <figcaption className="pic-cap">{main.caption}</figcaption> : null}
      </div>
      <div className="side">
        {sides.map(({ slot, idx }) => (
          <button
            key={idx}
            type="button"
            className="pic pic-btn"
            onClick={() => setActive(idx)}
            aria-label={`Показать фото ${idx + 1}`}
          >
            {slot.photo
              ? <Photo src={slot.photo} fallback={slot.facade} />
              : slot.facade}
          </button>
        ))}
      </div>
    </div>
  );
}
