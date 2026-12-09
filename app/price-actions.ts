'use server';

import { revalidatePath } from 'next/cache';
import { decideProposal } from '@/lib/db/price-proposals';

export type DecideResult = { error: string | null };

/**
 * Ответ собственника по ссылке.
 *
 * Сюда приходит человек без входа: ключ один — токен, и все проверки
 * лежат в слое доступа. Здесь только сведение ответа к двум известным
 * значениям и обновление страницы.
 */
export async function decidePrice(formData: FormData): Promise<DecideResult> {
  const token = String(formData.get('token') ?? '');
  const raw = String(formData.get('decision') ?? '');
  if (raw !== 'approved' && raw !== 'declined') return { error: 'Неизвестный ответ' };

  try {
    await decideProposal(token, raw);
    revalidatePath('/[lang]/cena/[token]', 'page');
    return { error: null };
  } catch {
    // Собственнику нечего знать о внутренностях: он нажал кнопку, а не
    // открыл консоль. Одна фраза — и возможность нажать ещё раз.
    return { error: 'Не получилось сохранить ответ. Попробуйте ещё раз.' };
  }
}
