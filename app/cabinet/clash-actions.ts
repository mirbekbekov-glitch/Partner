'use server';

import { revalidatePath } from 'next/cache';
import { seeClash } from '@/lib/db/clashes';

/** Уведомление прочитано. Чужое не отметить: условие в самом запросе. */
export async function clashSeen(form: FormData): Promise<void> {
  await seeClash(String(form.get('id') ?? ''));
  revalidatePath('/cabinet');
  revalidatePath('/cabinet/funnels');
}
