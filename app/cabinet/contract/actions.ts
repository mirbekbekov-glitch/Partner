'use server';

import { requireAgent } from '@/lib/db/session';
import { checkContract, tooShort, type Deal, type Report } from '@/lib/contract/check';

export type CheckState = { report: Report | null; error: string | null };

/**
 * Проверка договора.
 *
 * ТЕКСТ НЕ СОХРАНЯЕТСЯ НИГДЕ, и это решение, а не недоделка. В договоре
 * паспортные данные, ФИО и адреса живых людей — ни агентство, ни я не
 * спрашивали у них разрешения это хранить. Поэтому текст приходит,
 * считается и уходит: ни в D1, ни в R2, ни в журнал действий, ни в
 * историю обращений к ассистентам. В журнале не остаётся даже факта
 * проверки: по нему было бы видно, кто и когда смотрел чей договор.
 *
 * Расчёт целиком в lib/contract/check.ts — поиском по тексту, без
 * модели. Почему не моделью, написано там же; коротко: её главная ошибка
 * не в придуманном риске, а в неназванном, и выглядит она как «всё в
 * порядке».
 */
export async function checkContractAction(
  _prev: CheckState | null,
  formData: FormData,
): Promise<CheckState> {
  // Проверка доступа всё равно нужна: страницы кабинета не для гостей,
  // и действие вызывается не только со страницы.
  await requireAgent();

  const text = String(formData.get('text') ?? '');
  const deal: Deal = formData.get('deal') === 'sale' ? 'sale' : 'rent';

  if (tooShort(text)) {
    return {
      report: null,
      error: 'Слишком мало текста. Вставьте договор целиком: по двум абзацам'
        + ' проверка ничего не значит, а сказать «всё в порядке» она не может.',
    };
  }

  return { report: checkContract(text, deal), error: null };
}
