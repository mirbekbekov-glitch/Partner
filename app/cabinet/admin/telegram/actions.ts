'use server';

import { revalidatePath } from 'next/cache';
import { pointHookHere } from '@/lib/db/telegram-webhook';
import { attempt } from '@/lib/db/report';

/**
 * Перевод обработчика бота на этот сайт.
 *
 * Проверка «только админ» живёт в слое доступа, а не здесь: действие
 * формы защищает только путь через форму.
 */
export async function pointWebhook(): Promise<{ error: string | null }> {
  const error = await attempt(() => pointHookHere());
  revalidatePath('/cabinet/admin/telegram');
  return { error };
}
