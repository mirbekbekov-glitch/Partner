'use server';

import { revalidatePath } from 'next/cache';
import { createOffer, deleteOffer } from '@/lib/db/offers';
import { createMatch } from '@/lib/db/matches';
import { Invalid } from '@/lib/db/errors';
import { attempt } from '@/lib/db/report';

export type OfferResult = { error: string | null };

/**
 * Собрать КП из подборов заявки и удалить собранное.
 *
 * Кто вправе — решает слой доступа: КП собирает агент, ведущий заявку,
 * или админ. Здесь только обновление страницы.
 */
export async function buildOffer(formData: FormData): Promise<OfferResult> {
  const id = String(formData.get('id') ?? '');
  const error = await attempt(() => createOffer(id, String(formData.get('note') ?? '')));
  revalidatePath(`/cabinet/requirements/${id}`);
  return { error };
}

/**
 * Отобрали галочками — собрали КП.
 *
 * Два шага одной кнопкой: отмеченные объекты становятся подборами, из
 * них собирается КП. Раньше это были два разных экрана — «подобрать
 * вручную» по одному объекту за раз, а потом «собрать КП» где-то выше, —
 * и связь между ними приходилось держать в голове.
 *
 * Подбор заводится и при сборе КП, а не только по кнопке «в подборы»:
 * КП и есть предложение объекта клиенту, и не записать его подбором
 * значило бы потерять историю того, что клиенту показывали.
 */
export async function offerFromObjects(formData: FormData): Promise<OfferResult> {
  const id = String(formData.get('id') ?? '');
  const objectIds = formData.getAll('objects').map(String).filter(Boolean);
  const onlyMatch = formData.get('what') === 'match';

  const error = await attempt(async () => {
    if (objectIds.length === 0) {
      throw new Invalid('Ничего не отмечено: отметьте объекты, которые покажете клиенту.');
    }
    // Последовательно, а не Promise.all: D1 не любит пачку независимых
    // транзакций разом, а объектов в одном КП единицы.
    for (const objectId of objectIds) {
      await createMatch(objectId, id);
    }
    if (!onlyMatch) {
      await createOffer(id, String(formData.get('note') ?? ''), objectIds);
    }
  });

  revalidatePath(`/cabinet/requirements/${id}`);
  return { error };
}

export async function dropOffer(formData: FormData): Promise<OfferResult> {
  const id = String(formData.get('id') ?? '');
  const error = await attempt(() => deleteOffer(String(formData.get('offer_id') ?? '')));
  revalidatePath(`/cabinet/requirements/${id}`);
  return { error };
}
