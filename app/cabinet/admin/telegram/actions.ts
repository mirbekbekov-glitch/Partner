'use server';

import { revalidatePath } from 'next/cache';
import { pointHookHere } from '@/lib/db/telegram-webhook';
import { sendGroupMessage } from '@/lib/db/notify';
import { attempt } from '@/lib/db/report';

export type GroupMessageResult = { ok: boolean; error: string | null };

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

/**
 * Отправка произвольного сообщения в группу агентства.
 *
 * Здесь же, рядом с переводом обработчика: обе формы живут на одной
 * странице про бота. Проверка «только админ» — в слое доступа.
 */
export async function sendToGroup(
  _prev: GroupMessageResult | null,
  formData: FormData,
): Promise<GroupMessageResult> {
  const error = await attempt(() => sendGroupMessage(String(formData.get('text') ?? '')));
  return { ok: error === null, error };
}
