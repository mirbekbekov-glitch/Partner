'use server';

import { reactToOffer, type Reaction } from '@/lib/db/offers';
import { revalidatePath } from 'next/cache';

export type OfferReactResult = { error: string | null };

/**
 * Ответ клиента по объекту в КП.
 *
 * Сюда приходит аноним: ключ один — токен из ссылки, и все проверки
 * лежат в слое доступа (lib/db/offers.ts). Здесь только сведение ответа
 * к известным значениям и обновление страницы.
 */
export async function reactOnOffer(formData: FormData): Promise<OfferReactResult> {
  const token = String(formData.get('token') ?? '');
  const itemId = String(formData.get('item') ?? '');
  const raw = String(formData.get('reaction') ?? '');
  const reaction = (raw === 'liked' || raw === 'rejected' ? raw : null) as Reaction | null;

  try {
    await reactToOffer(token, itemId, reaction);
    // По ШАБЛОНУ маршрута, а не по собранному пути: у страницы два
    // параметра, язык и токен, и готовый путь Next не сопоставит.
    revalidatePath('/[lang]/kp/[token]', 'page');
    return { error: null };
  } catch {
    // Клиенту нечего знать о внутренностях: он нажал сердечко, а не
    // открыл консоль. Одна фраза — и возможность нажать ещё раз.
    return { error: 'Не получилось сохранить ответ. Попробуйте ещё раз.' };
  }
}
