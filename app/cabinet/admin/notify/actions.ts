'use server';

import { sendGroupMessage } from '@/lib/db/notify';
import { attempt } from '@/lib/db/report';

export type GroupMessageResult = { ok: boolean; error: string | null };

/**
 * Отправка сообщения в группу.
 *
 * Проверка «только админ» живёт в слое доступа, а не здесь: действие формы
 * защищает только путь через форму.
 */
export async function sendToGroup(
  _prev: GroupMessageResult | null,
  formData: FormData,
): Promise<GroupMessageResult> {
  const error = await attempt(() => sendGroupMessage(String(formData.get('text') ?? '')));
  return { ok: error === null, error };
}
