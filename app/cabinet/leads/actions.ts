'use server';

import { revalidatePath } from 'next/cache';
import { setLeadStatus as applyStatus } from '@/lib/db/leads';
import { attempt } from '@/lib/db/report';

export type LeadActionResult = { error: string | null };

/**
 * Смена статуса заявки.
 *
 * Права проверяет слой доступа: заявки ведёт тот, кто ведёт объект. Здесь
 * только передача значений формы.
 */
export async function setLeadStatus(formData: FormData): Promise<LeadActionResult> {
  const error = await attempt(() => applyStatus(
    String(formData.get('lead_id') ?? ''),
    String(formData.get('status') ?? '') as Parameters<typeof applyStatus>[1],
  ));

  if (error) return { error };

  revalidatePath('/cabinet/leads');
  return { error: null };
}

/**
 * Массовая смена статуса: отметить пачку спама или взять в работу
 * несколько заявок разом. По одной — права проверяются на каждой, и
 * отказ по чужому объекту не отменяет остальные.
 */
export async function setLeadsStatus(
  ids: string[], status: string,
): Promise<{ done: number; failed: string[] }> {
  if (!['in_work', 'done', 'spam'].includes(status)) {
    return { done: 0, failed: ['Неизвестный статус'] };
  }
  let done = 0;
  const failed: string[] = [];
  for (const id of ids.slice(0, 50)) {
    const error = await attempt(() => applyStatus(String(id), status as Parameters<typeof applyStatus>[1]));
    if (error) failed.push(error); else done += 1;
  }
  revalidatePath('/cabinet/leads');
  revalidatePath('/cabinet');
  return { done, failed: [...new Set(failed)] };
}
