'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/db/session';
import {
  addPostByHand, connectThreads, editReply, markRepliedByHand, requeuePost, resolveUnclear,
  setThreadsAutopost, skipPost,
} from '@/lib/db/threads';
import {
  checkRights, probeThreads, publishOne, publishQueued, scanThreads, type Right,
} from '@/lib/threads/run';
import { peekPage } from '@/lib/threads/peek';
import { attempt, explain } from '@/lib/db/report';
import { cookies } from 'next/headers';
import { authorizeUrl } from '@/lib/threads/api';
import { CALLBACK_PATH, OAUTH_COOKIE, OAUTH_TTL_SEC, writeOauthCookie } from '@/lib/threads/oauth';
import { siteUrl } from '@/lib/site';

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

/**
 * Начало подключения через окно авторизации Threads.
 *
 * Возвращает адрес, а не делает переход сам: серверное действие не может
 * увести браузер на чужой сайт, это делает страница.
 *
 * id приложения и его секрет кладутся в cookie на десять минут — секрет
 * нужен ровно на один обмен кода и нигде не сохраняется.
 */
export async function startOauth(_prev: Said | null, form: FormData): Promise<Said> {
  try {
    await requireAdmin();

    const appId = String(form.get('app_id') ?? '').trim();
    const appSecret = String(form.get('app_secret') ?? '').trim();
    const withSearch = form.get('with_search') !== null;

    if (!appId || !appSecret) return { ok: false, text: 'Впишите id приложения и его секрет.' };

    const state = crypto.randomUUID();
    const jar = await cookies();
    jar.set(OAUTH_COOKIE, writeOauthCookie({ appId, appSecret, state }), {
      httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: OAUTH_TTL_SEC,
    });

    return {
      ok: true,
      text: authorizeUrl({
        appId, state, withSearch,
        redirectUri: siteUrl(CALLBACK_PATH),
      }),
    };
  } catch (e) {
    return { ok: false, text: explain(e) };
  }
}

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
/**
 * Добавить пост в очередь руками.
 *
 * Дорога в обход поиска: пока право на поиск по чужим постам не одобрено,
 * пост находит человек, а всё остальное — разбор, язык, текст ответа,
 * очередь — делается как обычно.
 */
export async function addByHand(_prev: Said | null, form: FormData): Promise<Said> {
  try {
    const r = await addPostByHand({
      ref: String(form.get('ref') ?? ''),
      body: String(form.get('body') ?? ''),
    });
    revalidatePath(PATH);

    const said = r.state === 'added'
      ? 'Пост в очереди, ответ составлен — посмотрите ниже и решите, отправлять ли.'
      : r.state === 'known'
        ? 'Этот пост уже был у нас: ничего не изменилось.'
        : 'Пост добавлен, но в очередь не попал: по тексту не видно, что это объявление о недвижимости.';

    return { ok: r.state !== 'skipped', text: r.note ? `${said} ${r.note}` : said };
  } catch (e) {
    return { ok: false, text: explain(e) };
  }
}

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

/**
 * Разрешить неясный случай: человек посмотрел пост своими глазами.
 *
 * `appeared` — что он там увидел. Догадки у нас нет и быть не может:
 * площадка на этот вопрос уже не ответила, иначе случай не был бы
 * неясным.
 */
export async function resolveOne(id: string, appeared: boolean): Promise<{ error: string | null }> {
  const error = await attempt(() => resolveUnclear(id, appeared));
  revalidatePath(PATH);
  return { error };
}

/**
 * Сохранить текст ответа, поправленный руками.
 *
 * Отдельным действием, а не частью отправки: человек должен иметь
 * возможность переписать текст, перечитать его на странице и только
 * потом решать, отправлять ли. Отправка берёт текст из базы, так что
 * сохранённое здесь — ровно то, что уйдёт под пост.
 */
export async function saveReply(id: string, text: string): Promise<{ error: string | null }> {
  const error = await attempt(() => editReply(id, text));
  revalidatePath(PATH);
  return { error };
}

/**
 * Отметить пост отвеченным, когда ответ поставлен руками.
 *
 * Слово человека — единственный источник: площадка о таком ответе нам не
 * скажет, потому что отправляли не мы.
 */
export async function markByHand(id: string): Promise<{ error: string | null }> {
  const error = await attempt(() => markRepliedByHand(id));
  revalidatePath(PATH);
  return { error };
}

/**
 * Разведка страницы Threads: что видит наш сервер без входа в аккаунт.
 *
 * Отдельно от «Проверки поиска»: та спрашивает API по правилам, эта —
 * смотрит обычную страницу. Ответ нужен для одного решения: можно ли
 * вообще собирать посты со страниц, или там пустая оболочка. Ничего не
 * сохраняет и никому не пишет.
 */
export async function peek(_prev: Said | null, form: FormData): Promise<Said> {
  try {
    await requireAdmin();
    const url = String(form.get('url') ?? '').trim();
    if (!url) return { ok: false, text: 'Впишите адрес страницы Threads.' };

    const r = await peekPage(url);
    if (r.error) return { ok: false, text: r.error };

    const head = `Ответ ${r.status}, страница ${r.kb} КБ`;
    const where = r.url !== url ? `, увело на ${r.url}` : '';

    if (r.texts > 0) {
      return {
        ok: true,
        text: `${head}${where}. Нашлось текстов: ${r.texts}. Первый: «${r.sample}». `
          + 'Значит тексты постов в странице есть, и сбор со страниц технически возможен — '
          + 'решать, делать ли его, нужно отдельно: правила Meta это запрещают.',
      };
    }

    return {
      ok: false,
      text: `${head}${where}. Текстов постов не нашлось`
        + `${r.login ? ', и страница просит войти в аккаунт' : ''}. `
        + 'Собирать со страниц нечего: содержимое подставляет JavaScript уже в браузере, '
        + 'а наш сервер получает пустую оболочку.',
    };
  } catch (e) {
    return { ok: false, text: explain(e) };
  }
}

export async function requeueOne(id: string): Promise<{ error: string | null }> {
  const error = await attempt(() => requeuePost(id));
  revalidatePath(PATH);
  return { error };
}
