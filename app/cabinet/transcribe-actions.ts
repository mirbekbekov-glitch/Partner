'use server';

import { revalidatePath } from 'next/cache';
import { requireAgent } from '@/lib/db/session';
import { callRecording, saveTranscript } from '@/lib/db/calls';
import { transcribeRecording } from '@/lib/ai/transcribe';
import { attempt } from '@/lib/db/report';

export type TranscribeResult = { error: string | null };

/**
 * Расшифровка одной записи по требованию.
 *
 * ЗАЧЕМ ОТДЕЛЬНО ОТ РАСПИСАНИЯ. Ночной прогон берёт только записи с
 * 8 декабря: в базе тридцать три тысячи разговоров, и прогнать их все
 * через распознавание стоило бы заметных денег ради текста, который
 * почти весь никто не прочитает. Но иногда нужен один старый звонок —
 * тот, о котором сейчас идёт спор. Кнопка покрывает этот случай, ничего
 * не стоя, пока на неё не нажали.
 *
 * Правила те же, что у расписания: тот же разбор, те же отсевы мусора и
 * кыргызской речи, тот же способ записать итог. Разная логика в двух
 * местах разошлась бы, и одна и та же запись давала бы разный ответ в
 * зависимости от того, кто её расшифровал.
 *
 * Расшифровывать может любой, кто вошёл в кабинет: запись он и так
 * может послушать, а текст — то же самое другими средствами.
 */
export async function transcribeCall(formData: FormData): Promise<TranscribeResult> {
  const id = String(formData.get('id') ?? '');

  const error = await attempt(async () => {
    await requireAgent();

    // Адрес записи берётся у провайдера здесь же, а не кладётся в
    // разметку: ссылка МоиЗвонки открывается без авторизации, то есть
    // работает как пароль.
    const { url } = await callRecording(id);
    const result = await transcribeRecording(url);
    await saveTranscript(id, result);
  });

  // Страницы, на которых звонок показан: карточка объекта, карточка
  // контакта и доска воронок. Какая из них открыта, действию неизвестно.
  revalidatePath('/cabinet/funnels');
  revalidatePath('/cabinet/objects', 'layout');
  revalidatePath('/cabinet/contacts', 'layout');

  return { error };
}
