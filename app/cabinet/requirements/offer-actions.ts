'use server';

import { revalidatePath } from 'next/cache';
import { createOffer, deleteOffer } from '@/lib/db/offers';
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

export async function dropOffer(formData: FormData): Promise<OfferResult> {
  const id = String(formData.get('id') ?? '');
  const error = await attempt(() => deleteOffer(String(formData.get('offer_id') ?? '')));
  revalidatePath(`/cabinet/requirements/${id}`);
  return { error };
}
