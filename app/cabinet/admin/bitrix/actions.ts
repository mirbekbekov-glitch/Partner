'use server';

import { requireAdmin } from '@/lib/db/session';
import {
  bitrixActivities, bitrixCategories, bitrixComments, bitrixConfigured, bitrixDealsFull,
} from '@/lib/bitrix';

/**
 * Действия страницы переноса из Битрикса.
 *
 * Сперва РАЗВЕДКА, потом перенос. Лента Битрикса устроена не так, как
 * наша: дела и комментарии лежат порознь, у звонка свой поставщик, у
 * записи разговора — свой способ хранения. Писать импорт по памяти о
 * том, как «обычно устроен Битрикс», значит писать его дважды: один раз
 * наугад и второй раз по правде. Разведка спрашивает портал и
 * показывает, что там есть на самом деле.
 *
 * Только чтение. Ни одно действие здесь ничего в Битриксе не меняет.
 */

export type Said = { ok: boolean; text: string };

/** Воронки портала: без их номеров перенос спроса не с чего начинать. */
export async function funnels(): Promise<Said> {
  try {
    await requireAdmin();
    if (!bitrixConfigured()) {
      return { ok: false, text: 'BITRIX_WEBHOOK не задан: адрес вебхука кладётся секретом воркера.' };
    }

    const rows = await bitrixCategories();
    if (rows.length === 0) return { ok: true, text: 'Портал не вернул ни одной воронки.' };

    return { ok: true, text: rows.map((c) => `${c.ID} — ${c.NAME}`).join('\n') };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Не вышло.' };
  }
}

/**
 * Что лежит в ленте сделок одной воронки.
 *
 * Берётся НЕСКОЛЬКО свежих сделок, а не все: ответ нужен, чтобы понять
 * устройство, а обход тысячи сделок по два запроса на каждую не уложится
 * в отведённое воркеру время и ничего не добавит к ответу.
 */
export async function peek(_prev: Said | null, form: FormData): Promise<Said> {
  try {
    await requireAdmin();
    if (!bitrixConfigured()) {
      return { ok: false, text: 'BITRIX_WEBHOOK не задан.' };
    }

    const category = Number(form.get('category'));
    if (!Number.isFinite(category)) return { ok: false, text: 'Номер воронки не похож на число.' };

    const deals = await bitrixDealsFull(category);
    if (deals.length === 0) {
      return { ok: true, text: `В воронке ${category} сделок нет.` };
    }

    // Самые свежие: у них больше шансов иметь и звонок, и комментарий.
    const sample = deals.slice(-8);

    const lines: string[] = [`Сделок в воронке: ${deals.length}. Смотрим последние ${sample.length}.`];
    const kinds = new Map<string, number>();
    let comments = 0;
    let activities = 0;
    let withFiles = 0;
    let example = '';

    for (const deal of sample) {
      const [acts, notes] = await Promise.all([
        bitrixActivities(String(deal.ID)).catch(() => []),
        bitrixComments(String(deal.ID)).catch(() => []),
      ]);

      activities += acts.length;
      comments += notes.length;

      for (const a of acts) {
        const key = `тип ${a.TYPE_ID}${a.PROVIDER_ID ? ` · ${a.PROVIDER_ID}` : ''}`;
        kinds.set(key, (kinds.get(key) ?? 0) + 1);

        const files = a.FILES;
        if (Array.isArray(files) && files.length > 0) {
          withFiles++;
          // Один пример целиком: по нему видно, где лежит ссылка на
          // запись разговора и достаётся ли она без входа в портал.
          if (!example) example = JSON.stringify({ FILES: files, SETTINGS: a.SETTINGS }).slice(0, 900);
        }
      }

      lines.push(`#${deal.ID} «${String(deal.TITLE ?? '').slice(0, 40)}» — дел ${acts.length}, комментариев ${notes.length}`);
    }

    lines.push('');
    lines.push(`Итого по выборке: дел ${activities}, комментариев ${comments}, дел с файлами ${withFiles}.`);
    if (kinds.size) {
      lines.push('Виды дел:');
      for (const [key, n] of [...kinds].sort((a, b) => b[1] - a[1])) lines.push(`  ${key}: ${n}`);
    }
    if (example) {
      lines.push('');
      lines.push(`Пример файлов у дела: ${example}`);
    }

    return { ok: true, text: lines.join('\n') };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Не вышло.' };
  }
}
