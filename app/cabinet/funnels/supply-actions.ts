'use server';

import { revalidatePath } from 'next/cache';
import { setObjectIntakeStage } from '@/lib/db/objects';
import { isIntakeStage } from '@/lib/object-state';
import { attempt } from '@/lib/db/report';

export type SupplyResult = { error: string | null };

/** Этапы, между которыми объект двигают руками, до мандата. */
export type MovableIntake = 'new' | 'calling' | 'inspection';

const MOVABLE: MovableIntake[] = ['new', 'calling', 'inspection'];

/**
 * Перенос объекта между этапами работы с собственником.
 *
 * Проверка списка стоит здесь, а не только в разметке: форму можно
 * отправить мимо доски. «Потерян» сюда не входит — ему нужна причина, а
 * перетаскиванием её не спросишь.
 *
 * Этапы «без договора» и «договор подписан» ставит мандат, и слой
 * доступа откажет, если мандат уже есть.
 */
export async function moveObjectStage(formData: FormData): Promise<SupplyResult> {
  const id = String(formData.get('id') ?? '');
  const stage = String(formData.get('stage') ?? '');

  if (!isIntakeStage(stage) || !MOVABLE.includes(stage as MovableIntake)) {
    return { error: 'Этот этап так не ставится — откройте карточку объекта.' };
  }

  const error = await attempt(() => setObjectIntakeStage(id, stage));

  revalidatePath('/cabinet/funnels');
  revalidatePath(`/cabinet/objects/${id}`);
  revalidatePath('/cabinet/objects');

  return { error };
}
