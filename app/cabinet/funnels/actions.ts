'use server';

import { revalidatePath } from 'next/cache';
import { updateRequirement } from '@/lib/db/requirements';
import { attempt } from '@/lib/db/report';

export type FunnelResult = { error: string | null };

/** Этапы, между которыми потребность двигают руками. */
export type MovableStage = 'new' | 'qualified' | 'in_showings';

const MOVABLE: MovableStage[] = ['new', 'qualified', 'in_showings'];

/**
 * Перенос потребности между этапами воронки.
 *
 * Список этапов проверяется здесь, а не только в разметке: форму можно
 * отправить мимо доски, и слой доступа тогда получил бы любое значение,
 * какое прошло бы проверку схемы — например «в сделке», которое ставится
 * созданием сделки (инвариант 2).
 *
 * Завершение (закрыта, потеряна) сюда не входит намеренно: оно требует
 * причины, а перетаскиванием причину не спросишь. Для них — карточка.
 */
export async function moveRequirement(formData: FormData): Promise<FunnelResult> {
  const id = String(formData.get('id') ?? '');
  const status = String(formData.get('status') ?? '') as MovableStage;

  if (!MOVABLE.includes(status)) {
    return { error: 'Этот этап так не ставится — откройте карточку потребности.' };
  }

  const error = await attempt(() => updateRequirement(id, { status }));

  revalidatePath('/cabinet/funnels');
  revalidatePath(`/cabinet/requirements/${id}`);
  revalidatePath('/cabinet/requirements');
  revalidatePath('/cabinet');

  return { error };
}
