/**
 * Threads: тонкий слой над чужим API.
 *
 * Здесь только запросы и разбор ответов. Решения — кому отвечать и что
 * писать — приняты в classify.ts и reply.ts, а порядок действий — в
 * run.ts. Разделение то же, что у обхода house.kg: чужая сеть отдельно от
 * логики, которую можно проверить.
 *
 * ЧТО ЗДЕСЬ НАДО ЗНАТЬ ПРО ЧУЖОЙ API (из документации Meta на декабрь
 * 2026 года).
 *
 * Хост у Threads свой — graph.threads.com, не graph.facebook.com.
 *
 * Поиск: GET /v1.0/keyword_search. Без одобрения права
 * `threads_keyword_search` он ищет ТОЛЬКО по постам самого аккаунта —
 * то есть до одобрения приложения вся затея выдаёт пустоту, и это не
 * поломка. Предел: 2200 запросов в сутки на аккаунт, пустые выдачи не
 * считаются.
 *
 * Публикация в два шага, и обойти это нельзя: сначала создаётся
 * «контейнер» (POST /{user_id}/threads), потом он публикуется (POST
 * /{user_id}/threads_publish с creation_id). Между шагами документация
 * просит подождать — около 30 секунд для вложений; для текста столько
 * ждать незачем, но пауза нужна.
 *
 * Пределы: 250 постов и 1000 ответов в сутки на аккаунт. Свои пределы
 * (run.ts) заметно ниже — не ради чужого правила, а потому что сотня
 * одинаковых ответов в час выглядит как рассылка, чем бы их ни разрешала
 * площадка.
 *
 * ПРО reply_to_id — честно. Поле, которым ответ привязывается к посту, в
 * прочитанных мной страницах документации не описано: страница про ответы
 * рассказывает только про управление ответами под СВОИМИ постами, а
 * страница про публикацию про ответы молчит. Поиск при этом прямо
 * говорит, что найденные публичные посты «можно комментировать». Поэтому
 * отправка сделана так: шлём reply_to_id и, если площадка откажет, её
 * отказ целиком ложится в базу и показывается в кабинете, а не теряется.
 * Угадывать тут нечего — первый живой ответ покажет, принимается поле или
 * нет.
 */

const HOST = 'https://graph.threads.com';
const API = `${HOST}/v1.0`;

/** Поля, которые просим у поиска. */
const SEARCH_FIELDS = 'id,text,username,permalink,timestamp';

/** Пост, найденный поиском. */
export type FoundPost = {
  id: string;
  body: string;
  author: string | null;
  permalink: string | null;
  publishedAt: string | null;
};

/** Итог запроса: либо данные, либо причина отказа по-русски. */
export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

function failed(e: unknown): string {
  return e instanceof Error ? e.message : 'сеть не ответила';
}

/**
 * Разбор ответа площадки.
 *
 * Чужая ошибка передаётся СЛОВАМИ площадки, а не общей фразой: «неверный
 * токен», «нет права на поиск» и «превышен предел» лечатся по-разному, а
 * «не получилось» об этом молчит. Ровно то же правило, что в отправке
 * сообщений в группу.
 */
async function readJson<T>(response: Response): Promise<Result<T>> {
  const text = await response.text();

  let body: unknown = null;
  try { body = JSON.parse(text); } catch { /* не JSON — скажем как есть */ }

  const message = (body as { error?: { message?: string; code?: number } } | null)?.error?.message;

  if (!response.ok) {
    return {
      ok: false,
      error: message
        ? `Threads: ${message}`
        : `Threads ответил ${response.status}: ${text.slice(0, 200) || 'пустое тело'}`,
    };
  }

  if (message) return { ok: false, error: `Threads: ${message}` };
  if (body === null) return { ok: false, error: 'Threads ответил не JSON' };

  return { ok: true, data: body as T };
}

async function get<T>(path: string, params: Record<string, string>): Promise<Result<T>> {
  const url = new URL(path.startsWith('http') ? path : `${API}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  try {
    return await readJson<T>(await fetch(url, { headers: { accept: 'application/json' } }));
  } catch (e) {
    return { ok: false, error: failed(e) };
  }
}

async function post<T>(path: string, params: Record<string, string>): Promise<Result<T>> {
  const form = new URLSearchParams(params);

  try {
    return await readJson<T>(await fetch(`${API}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: form.toString(),
    }));
  } catch (e) {
    return { ok: false, error: failed(e) };
  }
}

/**
 * Поиск по ключевому слову.
 *
 * `RECENT`, а не `TOP`: нам нужны свежие объявления, а не самые заметные
 * посты за всё время. Под постом трёхлетней давности ответ бесполезен —
 * квартиру давно продали.
 */
export async function searchThreads(
  token: string,
  query: string,
  opts: { since?: string; limit?: number } = {},
): Promise<Result<FoundPost[]>> {
  const params: Record<string, string> = {
    q: query,
    search_type: 'RECENT',
    search_mode: 'KEYWORD',
    fields: SEARCH_FIELDS,
    limit: String(opts.limit ?? 25),
    access_token: token,
  };
  if (opts.since) params.since = opts.since;

  type Row = { id?: string; text?: string; username?: string; permalink?: string; timestamp?: string };
  const r = await get<{ data?: Row[] }>('/keyword_search', params);
  if (!r.ok) return r;

  const rows = Array.isArray(r.data.data) ? r.data.data : [];
  return {
    ok: true,
    data: rows
      .filter((row): row is Row & { id: string } => typeof row.id === 'string')
      .map((row) => ({
        id: row.id,
        body: typeof row.text === 'string' ? row.text : '',
        author: typeof row.username === 'string' ? row.username : null,
        permalink: typeof row.permalink === 'string' ? row.permalink : null,
        publishedAt: typeof row.timestamp === 'string' ? row.timestamp : null,
      })),
  };
}

/** Кто мы: ник аккаунта, которому принадлежит токен. */
export async function whoAmI(
  token: string,
  userId: string,
): Promise<Result<{ id: string; username: string | null }>> {
  const r = await get<{ id?: string; username?: string }>(
    `/${encodeURIComponent(userId)}`,
    { fields: 'id,username', access_token: token },
  );
  if (!r.ok) return r;
  return {
    ok: true,
    data: {
      id: typeof r.data.id === 'string' ? r.data.id : userId,
      username: typeof r.data.username === 'string' ? r.data.username : null,
    },
  };
}

/** Сколько ответов аккаунт уже отправил за сутки и сколько ему можно. */
export async function replyQuota(
  token: string,
  userId: string,
): Promise<Result<{ used: number; cap: number | null }>> {
  type Row = { reply_quota_usage?: number; reply_config?: { quota_total?: number } };
  const r = await get<{ data?: Row[] }>(
    `/${encodeURIComponent(userId)}/threads_publishing_limit`,
    { fields: 'reply_quota_usage,reply_config', access_token: token },
  );
  if (!r.ok) return r;

  const row = Array.isArray(r.data.data) ? r.data.data[0] ?? {} : {};
  return {
    ok: true,
    data: {
      used: typeof row.reply_quota_usage === 'number' ? row.reply_quota_usage : 0,
      cap: typeof row.reply_config?.quota_total === 'number' ? row.reply_config.quota_total : null,
    },
  };
}

/** Пауза между созданием контейнера и публикацией. */
export const PUBLISH_PAUSE_MS = 3000;

/**
 * Ответ под постом: контейнер, пауза, публикация.
 *
 * `pause` параметром, а не константой внутри: тест не должен ждать
 * пять секунд, чтобы проверить порядок шагов.
 */
export async function replyToPost(
  token: string,
  userId: string,
  postId: string,
  text: string,
  pause: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<Result<{ replyId: string }>> {
  const container = await post<{ id?: string }>(`/${encodeURIComponent(userId)}/threads`, {
    media_type: 'TEXT',
    text,
    reply_to_id: postId,
    access_token: token,
  });
  if (!container.ok) return container;

  const creationId = container.data.id;
  if (typeof creationId !== 'string' || !creationId) {
    return { ok: false, error: 'Threads не вернул id заготовки ответа' };
  }

  await pause(PUBLISH_PAUSE_MS);

  const published = await post<{ id?: string }>(
    `/${encodeURIComponent(userId)}/threads_publish`,
    { creation_id: creationId, access_token: token },
  );
  if (!published.ok) return published;

  const replyId = published.data.id;
  if (typeof replyId !== 'string' || !replyId) {
    // Опасный случай: заготовка создана, а подтверждения нет. Считаем
    // отправкой НЕ состоявшейся, но говорим об этом отдельно — если ответ
    // всё-таки появился, повтор создаст второй, и знать об этом надо.
    return { ok: false, error: 'Threads принял публикацию, но не вернул id ответа — проверьте пост руками' };
  }

  return { ok: true, data: { replyId } };
}

/** Короткий токен (час) → долгий (60 дней). Нужен секрет приложения. */
export async function exchangeToken(
  shortToken: string,
  appSecret: string,
): Promise<Result<{ token: string; expiresIn: number }>> {
  const r = await get<{ access_token?: string; expires_in?: number }>(`${HOST}/access_token`, {
    grant_type: 'th_exchange_token',
    client_secret: appSecret,
    access_token: shortToken,
  });
  if (!r.ok) return r;
  if (typeof r.data.access_token !== 'string') {
    return { ok: false, error: 'Threads не вернул долгий токен' };
  }
  return {
    ok: true,
    data: {
      token: r.data.access_token,
      expiresIn: typeof r.data.expires_in === 'number' ? r.data.expires_in : 60 * 24 * 60 * 60,
    },
  };
}

/**
 * Продление долгого токена.
 *
 * Секрет приложения здесь НЕ нужен — только сам токен. Поэтому продление
 * умеет делать расписание, а значит ответы не выключаются раз в два
 * месяца сами собой. Продлевать можно токен старше суток и не старше 60
 * дней: просроченный не продлевается уже никак, его заводят заново руками.
 */
export async function refreshToken(
  token: string,
): Promise<Result<{ token: string; expiresIn: number }>> {
  const r = await get<{ access_token?: string; expires_in?: number }>(
    `${HOST}/refresh_access_token`,
    { grant_type: 'th_refresh_token', access_token: token },
  );
  if (!r.ok) return r;
  if (typeof r.data.access_token !== 'string') {
    return { ok: false, error: 'Threads не вернул продлённый токен' };
  }
  return {
    ok: true,
    data: {
      token: r.data.access_token,
      expiresIn: typeof r.data.expires_in === 'number' ? r.data.expires_in : 60 * 24 * 60 * 60,
    },
  };
}
