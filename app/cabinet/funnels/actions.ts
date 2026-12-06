'use server';

import { revalidatePath } from 'next/cache';
import { setRequirementStage } from '@/lib/db/requirements';
import { attempt } from '@/lib/db/report';

export type FunnelResult = { error: string | null };

/** Этап доски спроса: ключ из DEMAND_STAGES (lib/request-labels.ts). */
export type MovableStage = string;

/**
 * Перенос потребности между этапами воронки.
 *
 * Набор этапов проверяет слой данных, а не разметка: форму можно
 * отправить мимо доски, и setRequirementStage сверит этап с набором
 * своего направления — «Royalololo» у аренды отклоняется, а «в сделке»
 * не принимается вовсе, его ставит сделка (инвариант 2).
 *
 * Поле называется stage, а прежнее имя status тоже принимается: старые
 * открытые вкладки ещё шлют его, и ломать им перенос незачем.
 *
 * Завершение (закрыта, отвал) сюда не входит намеренно: оно требует
 * причины, а перетаскиванием причину не спросишь. Для них — карточка.
 */
export async function moveRequirement(formData: FormData): Promise<FunnelResult> {
  const id = String(formData.get('id') ?? '');
  const stage = String(formData.get('stage') ?? formData.get('status') ?? '');

  if (!stage) return { error: 'Не указан этап.' };

  const error = await attempt(() => setRequirementStage(id, stage));

  revalidatePath('/cabinet/funnels');
  revalidatePath(`/cabinet/requirements/${id}`);
  revalidatePath('/cabinet/requirements');
  revalidatePath('/cabinet');

  return { error };
}
