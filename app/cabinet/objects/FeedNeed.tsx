'use client';

import { useEffect, useRef, useState } from 'react';
import { missingFields } from '@/lib/feed-gaps';
import { goTo } from '../form-kit';
import type { ObjectDraft } from './ObjectForm';

/** Название пробела → поле формы. */
const FIELD: Record<string, string> = {
  координаты: 'latitude', регион: 'region', описание: 'description',
  фото: 'photos_sec', 'срок аренды': 'term', комнат: 'rooms',
  площадь: 'area', этаж: 'floor', 'этажей в доме': 'floors_total',
  'тип дома': 'building_type', серия: 'serie', 'площадь участка': 'land_area',
  'вид коммерции': 'subkind', 'где комната': 'room_location',
  'паркинг или гараж': 'parking_type',
};

/**
 * ЧЕГО НЕ ХВАТАЕТ ПЛОЩАДКАМ — пока форма ещё открыта.
 *
 * Считает то же правило, что строит фид (lib/feed-gaps.ts), по живым
 * полям. Не запрет: сохранить можно и так, а сайту и группе этого набора
 * не нужно вовсе.
 */
export function FeedNeed({ draft, watch }: {
  draft?: ObjectDraft;
  /** Состояние формы, от которого меняется набор полей. */
  watch: string;
}) {
  const box = useRef<HTMLParagraphElement>(null);
  const [gaps, setGaps] = useState<string[] | null>(null);

  useEffect(() => {
    const form = box.current?.closest('form');
    if (!form) return;

    const read = () => {
      const fd = new FormData(form);
      const text = (name: string) => String(fd.get(name) ?? '').trim() || null;
      const num = (name: string) => {
        const s = (text(name) ?? '').replace(/\s/g, '').replace(',', '.');
        return s !== '' && Number.isFinite(Number(s)) ? Number(s) : null;
      };
      // Срок в форме — код, а правилу нужны дни: важно лишь, назван ли он.
      const term = text('term');
      const next = missingFields({
        kind: text('kind') ?? 'flat',
        subkind: text('subkind'),
        deal_type: text('deal_type') === 'rent' ? 'rent' : 'sale',
        term_days_min: term ? 30 : null,
        term_days_max: term ? 90 : null,
        rental_term: draft?.rental_term ?? null,
        commercial_type: draft?.commercial_type ?? null,
        city: text('city') ?? '',
        region: text('region'),
        description: text('description'),
        photos: (text('photos') ?? '').split('\n').filter(Boolean),
        rooms: num('rooms'), area: num('area'),
        floor: num('floor'), floors_total: num('floors_total'),
        latitude: num('latitude'), longitude: num('longitude'),
        building_type: text('building_type'), serie: text('serie'),
        land_area: num('land_area'), room_location: text('room_location'),
        parking_type: text('parking_type'),
      });
      setGaps((prev) => (prev?.join() === next.join() ? prev : next));
    };

    read();
    form.addEventListener('input', read);
    form.addEventListener('change', read);
    // Точку на карте и снимки ставит не набор текста, а код: событий
    // ввода при этом нет, меняется только значение поля.
    const seen = new MutationObserver(read);
    seen.observe(form, { subtree: true, attributes: true, attributeFilter: ['value'] });
    return () => {
      form.removeEventListener('input', read);
      form.removeEventListener('change', read);
      seen.disconnect();
    };
  }, [draft, watch]);

  return (
    <p className="req-need" ref={box}>
      {gaps === null ? null : gaps.length === 0 ? 'Для площадок всё заполнено' : (
        <>
          Для площадок не хватает:{' '}
          {gaps.map((g, i) => (
            <span key={g}>
              {i ? ', ' : ''}
              {FIELD[g] ? (
                <button type="button" className="linklike" onClick={() => goTo(FIELD[g])}>{g}</button>
              ) : g}
            </span>
          ))}
        </>
      )}
    </p>
  );
}
