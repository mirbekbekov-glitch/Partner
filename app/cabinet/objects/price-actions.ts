'use server';

import { revalidatePath } from 'next/cache';
import { proposePrice } from '@/lib/db/price-proposals';
import { attempt } from '@/lib/db/report';

export type ProposeResult = { error: string | null; done: string | null };

/**
 * Предложить собственнику новую цену.
 *
 * Цена и доводы приходят с карточки — те самые, что агент видел на
 * экране. Пересчитывать их здесь нельзя: собственник должен получить
 * то, что агент прочитал и решил отправить, а не то, что насчиталось
 * секундой позже.
 */
export async function proposeObjectPrice(formData: FormData): Promise<ProposeResult> {
  const objectId = String(formData.get('object_id') ?? '');
  const priceMinor = Number(formData.get('price_minor') ?? 0);

  let reasons: string[] = [];
  try {
    const raw: unknown = JSON.parse(String(formData.get('reasons') ?? '[]'));
    if (Array.isArray(raw)) reasons = raw.filter((r): r is string => typeof r === 'string');
  } catch {
    // Без доводов предложение всё равно отправится: цена и согласие
    // важнее подписи под ними.
  }

  const error = await attempt(async () => {
    await proposePrice(objectId, priceMinor, reasons);
  });

  if (!error) revalidatePath(`/cabinet/objects/${objectId}`);
  return { error, done: error ? null : 'Ссылка готова — отправьте её собственнику' };
}
