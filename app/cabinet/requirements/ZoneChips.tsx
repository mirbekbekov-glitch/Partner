'use client';

import { useState } from 'react';
import { Suggest } from '@/app/Suggest';
import { zonesOf } from '@/lib/geo';

/**
 * Районы, которые спрашивают чаще всего, — по самим потребностям в базе.
 * Остальные сорок находятся поиском: стена из сорока фишек заняла бы
 * экран телефона, а нажимают в девяти случаях из десяти одни и те же.
 */
const OFTEN = ['Центр', 'Золотой квадрат', 'Джал', 'Политех', 'Асанбай',
  'Кок-Жар', 'Тунгуч', 'Восток-5'];
const ALL = zonesOf('Бишкек');

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * РАЙОНЫ — НАЖАТИЕМ, а не перечислением через запятую.
 *
 * В базу уходит та же строка через запятую, что и раньше: меняется
 * только то, как её набирают.
 */
export function ZoneChips({ value, onChange }: {
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const [text, setText] = useState('');

  const add = (raw: string) => {
    const next = [...value];
    for (const part of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
      const zone = ALL.find((o) => same(o, part)) ?? part;
      if (!next.some((z) => same(z, zone))) next.push(zone);
    }
    onChange(next);
    setText('');
  };

  // Выбранное не из частых встаёт в тот же ряд: снимают его так же.
  const shown = [...OFTEN, ...value.filter((z) => !OFTEN.includes(z))];

  return (
    <fieldset className="field">
      <legend className="key">Район</legend>
      {/* Недобранное в поле тоже уходит: агент напечатал район и нажал
          «Сохранить», не нажав Enter. */}
      <input type="hidden" name="zones" value={[...value, text.trim()].filter(Boolean).join(', ')} />
      <div className="choices">
        {shown.map((z, i) => (
          <label key={z} className="choice">
            <input type="checkbox" id={i === 0 ? 'zones' : undefined} checked={value.includes(z)}
                   onChange={(e) => onChange(e.target.checked
                     ? [...value, z] : value.filter((v) => v !== z))} />
            <span>{z}</span>
          </label>
        ))}
      </div>
      <div className="zone-more" onKeyDown={(e) => {
        // Enter добавляет район, а не отправляет недозаполненную форму.
        if (e.key === 'Enter' && !e.defaultPrevented && text.trim()) {
          e.preventDefault();
          add(text);
        }
      }}>
        <label className="key" htmlFor="zone_text">Другой район</label>
        <Suggest id="zone_text" name="zone_text" value={text} onChange={setText} onPick={add}
                 options={ALL.filter((z) => !value.includes(z))}
                 placeholder="Начните писать: 12 микрорайон"
                 hint="Такого района нет в списке — сохраним как есть" />
      </div>
    </fieldset>
  );
}

/** Комнаты — нажатием. Шесть и больше почти не спрашивают, но своё не теряется. */
export function RoomChips({ initial }: { initial: number[] }) {
  const [rooms, setRooms] = useState<number[]>(initial);
  const shown = [...new Set([1, 2, 3, 4, 5, ...initial])].sort((a, b) => a - b);

  return (
    <fieldset className="field">
      <legend className="key">Комнат</legend>
      <input type="hidden" name="rooms" value={rooms.join(', ')} />
      <div className="choices">
        {shown.map((n) => (
          <label key={n} className="choice">
            <input type="checkbox" checked={rooms.includes(n)}
                   onChange={(e) => setRooms((prev) => (e.target.checked
                     ? [...prev, n].sort((a, b) => a - b) : prev.filter((r) => r !== n)))} />
            <span>{n}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
