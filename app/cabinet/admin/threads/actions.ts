'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/db/session';
import { connectThreads, requeuePost, setThreadsAutopost, skipPost } from '@/lib/db/threads';
import {
  checkRights, probeThreads, publishOne, publishQueued, scanThreads, type Right,
} from '@/lib/threads/run';
import { attempt, explain } from '@/lib/db/report';

/**
 * Действия страницы Threads.
 *
 * Проверка «только админ» живёт в слое базы (requireAdmin в каждой
 * функции), а здесь стоит ещё раз у тех действий, которые ходят НАРУЖУ до
 * первого обращения к базе: поиск и отправка. Иначе обычный агент, вызвав
 * действие мимо страницы, потратил бы суточный предел чужой площадки.
 */

const PATH = '/cabinet/admin/threads';

export type Said = { ok: boolean; text: string };

export async function connect(_prev: Said | null, form: FormData): Promise<Said> {
  try {
    const r = await connectThreads({
      userId: String(form.get('user_id') ?? ''),
      token: String(form.get('token') ?? ''),
      appSecret: String(form.get('app_secret') ?? '') || null,
    });
    revalidatePath(PATH);
    return {
      ok: true,
      text: `Подключено${r.username ? `: @${r.username}` : ''}. Токен действует до ${r.expires_at.slice(0, 10)}.`,
    };
  } catch (e) {
    return { ok: false, text: explain(e) };
  }
}

export async function toggleAutopost(on: boolean): Promise<{ error: string | null }> {
  const error = await attempt(() => setThreadsAutopost(on));
  revalidatePath(PATH);
  return { error };
}

/** Поиск по нажатию: чтение чужого, никому ничего не пишет. */
export async function scanNow(): Promise<Said> {
  try {
    await requireAdmin();
    const r = await scanThreads();

    if (r.notConnected) return { ok: false, text: 'Аккаунт Threads не подключён.' };

    const found = `Запросов ${r.queries}, постов ${r.seen}: в очередь ${r.queued}, мимо ${r.skipped}, уже были ${r.known}.`;
    revalidatePath(PATH);
    return r.errors.length
      ? { ok: false, text: `${found} Threads: ${r.errors.join('; ')}` }
      : { ok: true, text: found };
  } catch (e) {
    return { ok: false, text: explain(e) };
  }
}

/**
 * Отправка очереди по нажатию.
 *
 * `force`: нажатие человека и есть решение, переключатель самостоятельной
 * работы здесь не спрашивается. Суточный предел соблюдается всё равно.
 */
export async function publishNow(): Promise<Said> {
  try {
    await requireAdmin();
    const r = await publishQueued({ force: true });
    revalidatePath(PATH);

    if (r.held && r.replied === 0 && r.failed === 0) return { ok: false, text: r.held };

    const said = `Отправлено ${r.replied} из ${r.taken}${r.failed ? `, сорвалось ${r.failed}` : ''}.`;
    return r.errors.length
      ? { ok: false, text: `${said} ${r.errors.join('; ')}` }
      : { ok: true, text: said };
  } catch (e) {
    return { ok: false, text: explain(e) };
  }
}

/** Права токена: три запроса, только чтение. */
export async function rights(): Promise<Right[]> {
  await requireAdmin();
  return checkRights();
}

/**
 * Проверка одного запроса к поиску: только читает.
 *
 * Отдельно от «Искать посты сейчас», потому что отвечает на другой
 * вопрос: не «что нового по нашим темам», а «работает ли поиск вообще и
 * видит ли он чужие посты».
 */
export async function probe(_prev: Said | null, form: FormData): Promise<Said> {
  try {
    await requireAdmin();
    const query = String(form.get('query') ?? '').trim();
    if (!query) return { ok: false, text: 'Впишите слово для проверки.' };

    const r = await probeThreads(query);
    if (r.error) return { ok: false, text: r.error };

    if (r.count === 0) {
      return {
        ok: false,
        text: `По «${query}» площадка не вернула ни одного поста (искали ${r.window}). `
          + 'Если это слово есть в вашем собственном посте — дело в запросе или токене, '
          + 'а не в одобрении права на поиск.',
      };
    }

    return {
      ok: !r.mineOnly,
      text: r.mineOnly
        ? `Нашлось ${r.count}, и все они — ваши собственные посты. Это и есть неодобренное `
          + 'право threads_keyword_search: по чужим постам поиск пока не ищет.'
        : `Нашлось ${r.count}, авторы: ${r.authors.slice(0, 5).join(', ')}. `
          + 'Поиск видит чужие посты — право на поиск работает.',
    };
  } catch (e) {
    return { ok: false, text: explain(e) };
  }
}

/** Один ответ по нажатию. */
export async function sendOne(id: string): Promise<Said> {
  try {
    await requireAdmin();
    const r = await publishOne(id);
    revalidatePath(PATH);
    return typeof r === 'string' ? { ok: false, text: r } : { ok: true, text: 'Ответ отправлен.' };
  } catch (e) {
    return { ok: false, text: explain(e) };
  }
}

export async function skipOne(id: string): Promise<{ error: string | null }> {
  const error = await attempt(() => skipPost(id));
  revalidatePath(PATH);
  return { error };
}

export async function requeueOne(id: string): Promise<{ error: string | null }> {
  const error = await attempt(() => requeuePost(id));
  revalidatePath(PATH);
  return { error };
}
