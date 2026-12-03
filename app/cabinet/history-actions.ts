'use server';

import { revalidatePath } from 'next/cache';
import { clearHistory, forgetAsk, surfaceOf } from '@/lib/db/assistant-history';

/**
 * Забыть свою историю обращений к ассистенту.
 *
 * Выключатель обязателен: журнал своей работы, который нельзя стереть,
 * это не удобство, а слежка. Удаляет только своё — условие по агенту
 * сидит в самом delete (lib/db/assistant-history.ts), а не в проверке
 * перед ним, потому что идентификатор приходит из браузера.
 */
export async function forgetOne(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  if (id) await forgetAsk(id);
  touch();
}

export async function forgetAll(formData: FormData): Promise<void> {
  const surface = surfaceOf(formData.get('surface'));
  if (surface) await clearHistory(surface);
  touch();
}

function touch() {
  revalidatePath('/cabinet/pick');
  revalidatePath('/cabinet/ask');
  revalidatePath('/cabinet/assistant');
}
