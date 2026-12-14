'use server';

import { revalidatePath } from 'next/cache';
import { setObjectIntakeStage } from '@/lib/db/objects';
import { createMandate, setObjectContractConfirmed } from '@/lib/db/mandates';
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
 * Два последних этапа — «устная договорённость» и «договор подписан» —
 * ставит договор, а не intake_stage: щелчок по ним подтверждает договор
 * или снимает подтверждение. Раньше они не ставились ничем, и объект,
 * заведённый кнопкой с карточки, доходил только до первого из них.
 *
 * Особый случай — 'verbal': это не перенос, а заключение устного договора
 * для объекта, у которого договора ещё нет. Отдельное имя, а не
 * 'no_contract', потому что действия разные: там снимают подтверждение с
 * существующего договора, здесь создают новый.
 */
export async function moveObjectStage(formData: FormData): Promise<SupplyResult> {
  const id = String(formData.get('id') ?? '');
  const stage = String(formData.get('stage') ?? '');

  let error: string | null;

  if (stage === 'verbal') {
    // Устная договорённость прямо с доски: собственник согласен, бумаги не
    // будет. Заводим неэксклюзив по базовому правилу без документа —
    // ровно то, что кнопка на карточке объекта. Условия уточняются там же,
    // формой; здесь важнее, чтобы объект за один щелчок перестал выглядеть
    // недоработанным и попал в колонку, откуда его берут в работу.
    error = await attempt(() => createMandate({ object_id: id, kind: 'non_exclusive' }));
  } else if (stage === 'contract' || stage === 'no_contract') {
    error = await attempt(() => setObjectContractConfirmed(id, stage === 'contract'));
  } else if (!isIntakeStage(stage) || !MOVABLE.includes(stage as MovableIntake)) {
    error = 'Этот этап так не ставится — откройте карточку объекта.';
  } else {
    error = await attempt(() => setObjectIntakeStage(id, stage));
  }

  revalidatePath('/cabinet/funnels');
  revalidatePath(`/cabinet/objects/${id}`);
  revalidatePath('/cabinet/objects');

  return { error };
}
