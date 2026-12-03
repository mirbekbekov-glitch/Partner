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

/**
 * Итог запроса: либо данные, либо причина отказа по-русски.
 *
 * `unclear` ставится в одном случае — когда неизвестно, состоялось ли
 * действие. Это не то же самое, что отказ: отказ можно повторить, а
 * неизвестность повторять нельзя, иначе под постом окажется два ответа.
 */
export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; unclear?: boolean };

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

/**
 * Заголовки запроса. Токен идёт в `Authorization`, а не в адресе.
 *
 * Адреса оседают в журналах, у прокси и в сообщениях об ошибках, а токен
 * Threads — это право писать от имени аккаунта шестьдесят дней. В
 * заголовке он остаётся между нами и площадкой.
 *
 * Исключение — запросы самой выдачи и продления токена: там токен не
 * удостоверяет запрос, а является его предметом, и площадка ждёт его
 * параметром. Такие вызовы передают его в params осознанно.
 */
function headers(token?: string): Record<string, string> {
  return token
    ? { accept: 'application/json', authorization: `Bearer ${token}` }
    : { accept: 'application/json' };
}

async function get<T>(
  path: string,
  params: Record<string, string>,
  token?: string,
): Promise<Result<T>> {
  const url = new URL(path.startsWith('http') ? path : `${API}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  try {
    return await readJson<T>(await fetch(url, { headers: headers(token) }));
  } catch (e) {
    return { ok: false, error: failed(e) };
  }
}

async function post<T>(
  path: string,
  params: Record<string, string>,
  token?: string,
): Promise<Result<T>> {
  const form = new URLSearchParams(params);

  try {
    return await readJson<T>(await fetch(`${API}${path}`, {
      method: 'POST',
      headers: { ...headers(token), 'content-type': 'application/x-www-form-urlencoded' },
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
  };
  if (opts.since) params.since = opts.since;

  type Row = { id?: string; text?: string; username?: string; permalink?: string; timestamp?: string };
  const r = await get<{ data?: Row[] }>('/keyword_search', params, token);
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

/**
 * Один пост по его id.
 *
 * Нужен для ручного добавления в очередь, пока поиск по чужим постам не
 * одобрен. Площадка вполне может отказать в чужом посте — тогда её отказ
 * уходит наверх дословно, и человек впишет текст поста руками.
 */
export async function fetchPost(token: string, id: string): Promise<Result<FoundPost>> {
  type Row = { id?: string; text?: string; username?: string; permalink?: string; timestamp?: string };
  const r = await get<Row>(`/${encodeURIComponent(id)}`, { fields: SEARCH_FIELDS }, token);
  if (!r.ok) return r;

  return {
    ok: true,
    data: {
      id: typeof r.data.id === 'string' ? r.data.id : id,
      body: typeof r.data.text === 'string' ? r.data.text : '',
      author: typeof r.data.username === 'string' ? r.data.username : null,
      permalink: typeof r.data.permalink === 'string' ? r.data.permalink : null,
      publishedAt: typeof r.data.timestamp === 'string' ? r.data.timestamp : null,
    },
  };
}

/**
 * Числовой id поста из короткого кода в ссылке.
 *
 * В адресе `threads.com/@автор/post/DgfZb4aCCaw` стоит не отдельное имя,
 * а ТО ЖЕ САМОЕ число, которым пост зовётся в API, записанное своим
 * алфавитом — по шесть бит на знак. Threads вырос из Instagram и
 * унаследовал эту запись.
 *
 * Документацией это не обещано, поэтому полученный id — догадка, пусть и
 * проверяемая: 11 знаков дают девятнадцатизначное число, как и выглядят
 * настоящие id. Вызывающий обязан быть готов к отказу площадки и иметь
 * запасной ход, а не считать перевод истиной.
 */
const CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function postIdFromCode(code: string | null): string | null {
  if (!code || code.length < 8 || code.length > 16) return null;

  let n = 0n;
  for (const ch of code) {
    const i = CODE_ALPHABET.indexOf(ch);
    if (i < 0) return null;
    n = n * 64n + BigInt(i);
  }
  return n.toString();
}

/**
 * Развернуть короткую ссылку «Поделиться».
 *
 * Кнопка «Поделиться» в Threads даёт адрес вида `threads.com/share/КОД`:
 * ни автора, ни поста в нём не видно, это просто переадресация. Люди
 * копируют именно её — она на виду, — поэтому разворачиваем сами: идём
 * по адресу и смотрим, куда он привёл.
 *
 * Запрос идёт БЕЗ токена: это обычная страница, а не вызов API, и
 * отдавать ей право писать от имени аккаунта незачем.
 */
export async function resolveShareLink(raw: string): Promise<Result<string>> {
  try {
    const r = await fetch(raw, { redirect: 'follow', headers: { accept: 'text/html' } });
    if (!r.url || r.url === raw) {
      return { ok: false, error: `Ссылка никуда не переадресовала (ответ ${r.status})` };
    }
    return { ok: true, data: r.url };
  } catch (e) {
    return { ok: false, error: failed(e) };
  }
}

/**
 * Ссылка на пост, приведённая к одному виду.
 *
 * Один и тот же пост приходит разными ссылками: `threads.com` и
 * `threads.net` — это одна площадка, к адресу цепляются метки перехода,
 * в конце появляется и пропадает косая черта. Без приведения к общему
 * виду один пост лёг бы в очередь дважды и получил бы два наших ответа.
 *
 * Возвращает пустую строку, если это вообще не ссылка.
 */
export function samePostKey(raw: string): string {
  const text = raw.trim();
  if (!text) return '';

  try {
    const url = new URL(text.startsWith('http') ? text : `https://${text}`);
    const host = url.hostname.replace(/^www\./, '').replace(/^threads\.net$/, 'threads.com');
    const path = url.pathname.replace(/\/+$/, '').toLowerCase();
    return path ? `https://${host}${path}` : '';
  } catch {
    return '';
  }
}

/**
 * Что из ссылки на пост можно взять.
 *
 * Ссылка выглядит как `threads.com/@кто-то/post/КОД`, и КОД — не тот
 * числовой id, которым пост зовётся в API. Превратить код в id
 * документированным способом я не нашёл, поэтому разбираем то, что
 * видно: ник автора и сам код. Если в ссылке стоит число — считаем его
 * готовым id.
 */
export function readPostLink(raw: string): { id: string | null; code: string | null; author: string | null } {
  const text = raw.trim();
  if (/^\d+$/.test(text)) return { id: text, code: null, author: null };

  let path = text;
  try {
    path = new URL(text.startsWith('http') ? text : `https://${text}`).pathname;
  } catch {
    // Не ссылка — пусть разбирается как путь, ниже всё равно вернётся null.
  }

  const parts = path.split('/').filter(Boolean);
  const at = parts.find((p) => p.startsWith('@')) ?? null;
  const i = parts.indexOf('post');
  const tail = i >= 0 && parts[i + 1] ? parts[i + 1] : null;

  return {
    id: tail && /^\d+$/.test(tail) ? tail : null,
    code: tail && !/^\d+$/.test(tail) ? tail : null,
    author: at ? at.slice(1) : null,
  };
}

/**
 * Кто мы: ник аккаунта, которому принадлежит токен.
 *
 * Спрашиваем через `/me`, а не по числовому id. Id, который площадка
 * называет при выдаче токена, не всегда тот же, по которому аккаунт
 * открывается в API: на такой запрос приходит «Object with ID … does
 * not exist», хотя токен рабочий. `/me` же означает «тот, чей токен», и
 * площадка сама решает, кого показать.
 *
 * Названный id остаётся запасным ответом — на случай, если в выдаче его
 * не окажется.
 */
export async function whoAmI(
  token: string,
  userId?: string,
): Promise<Result<{ id: string; username: string | null }>> {
  const r = await get<{ id?: string; username?: string }>(
    '/me',
    { fields: 'id,username' },
    token,
  );
  if (!r.ok) return r;
  return {
    ok: true,
    data: {
      id: typeof r.data.id === 'string' ? r.data.id : (userId ?? ''),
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
    { fields: 'reply_quota_usage,reply_config' },
    token,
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
/**
 * Отказ первого шага, переведённый на понятный язык.
 *
 * «Param reply_to_id is not a valid threads_media ID» сама по себе
 * ничего не говорит человеку в кабинете: он видел ссылку на пост, пост
 * существует, а площадка отвечает «неверный id». Беда в том, что id мы
 * вывели из короткого кода ссылки, и площадка своим его не признала.
 * Проверить догадку можно в карточке «Проверка поиска»: она сверяет код
 * и id на постах, которые площадка отдала сама.
 */
function explainReplyRefusal(error: string, postId: string): string {
  if (!/reply_to_id/i.test(error)) return error;

  return `${error}. Площадка не признала id поста (${postId}) своим. `
    + 'Он выведен из короткого кода ссылки, а не получен от самой площадки: '
    + 'пока поиск по чужим постам не одобрен, настоящий id чужого поста взять неоткуда. '
    + 'Сверить догадку можно проверкой поиска — она считает совпадения на наших постах.';
}

export async function replyToPost(
  token: string,
  userId: string,
  postId: string,
  text: string,
  pause: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<Result<{ replyId: string }>> {
  const container = await post<{ id?: string }>(
    `/${encodeURIComponent(userId)}/threads`,
    { media_type: 'TEXT', text, reply_to_id: postId },
    token,
  );
  if (!container.ok) return { ...container, error: explainReplyRefusal(container.error, postId) };

  const creationId = container.data.id;
  if (typeof creationId !== 'string' || !creationId) {
    return { ok: false, error: 'Threads не вернул id заготовки ответа' };
  }

  await pause(PUBLISH_PAUSE_MS);

  const published = await post<{ id?: string }>(
    `/${encodeURIComponent(userId)}/threads_publish`,
    { creation_id: creationId },
    token,
  );
  // Отказ на ВТОРОМ шаге неясен по своей природе: заготовка создана, и
  // площадка могла её опубликовать до того, как оборвалась связь. Первый
  // шаг таким не является — там публиковать ещё нечего.
  if (!published.ok) return { ...published, unclear: true };

  const replyId = published.data.id;
  if (typeof replyId !== 'string' || !replyId) {
    // Опасный случай: заготовка создана, а подтверждения нет. Считаем
    // отправкой НЕ состоявшейся, но говорим об этом отдельно — если ответ
    // всё-таки появился, повтор создаст второй, и знать об этом надо.
    return {
      ok: false,
      unclear: true,
      error: 'Threads принял публикацию, но не вернул id ответа — неизвестно, появился ответ или нет',
    };
  }

  return { ok: true, data: { replyId } };
}

/**
 * Права, которые просим в окне авторизации.
 *
 * Все разом, и это главное: права выдаются ОДИН РАЗ, вместе с токеном, и
 * добавить их потом нельзя — нужен новый токен. 3 декабря 2026 на боевом
 * у токена оказалось одно `threads_basic`, и поиск ответил «Application
 * does not have permission for this action»; публикация упёрлась бы в то
 * же самое, просто позже.
 *
 * `threads_keyword_search` в списке прав окна авторизации документация не
 * называет, хотя страница самого поиска его требует, а в настройках
 * приложения оно есть. Поэтому его можно не просить: если окно ответит,
 * что право неизвестно, снимите галочку в кабинете — остальное
 * подключится без него, а поиск останется закрытым.
 */
export const SCOPES = [
  'threads_basic',
  'threads_content_publish',
  'threads_manage_replies',
  'threads_read_replies',
];

export const SEARCH_SCOPE = 'threads_keyword_search';

/** Адрес окна авторизации Threads. */
export function authorizeUrl(input: {
  appId: string;
  redirectUri: string;
  state: string;
  withSearch: boolean;
}): string {
  const scope = [...SCOPES, ...(input.withSearch ? [SEARCH_SCOPE] : [])].join(',');
  const url = new URL('https://threads.com/oauth/authorize');
  url.searchParams.set('client_id', input.appId);
  url.searchParams.set('redirect_uri', input.redirectUri);
  url.searchParams.set('scope', scope);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', input.state);
  return url.toString();
}

/**
 * Код из окна авторизации → короткий токен.
 *
 * Код живёт час и годен ОДИН раз: повторный обмен тем же кодом площадка
 * отвергает. Поэтому обмен делает обработчик возврата сразу, а не
 * откладывает.
 *
 * `redirect_uri` обязан совпасть с тем, что было в окне авторизации,
 * посимвольно: иначе площадка отказывает. Отсюда один источник адреса —
 * lib/site.ts, а не строка, вписанная в двух местах.
 */
export async function exchangeCode(input: {
  appId: string;
  appSecret: string;
  code: string;
  redirectUri: string;
}): Promise<Result<{ token: string; userId: string }>> {
  const form = new FormData();
  form.set('client_id', input.appId);
  form.set('client_secret', input.appSecret);
  form.set('code', input.code);
  form.set('grant_type', 'authorization_code');
  form.set('redirect_uri', input.redirectUri);

  try {
    const response = await fetch(`${HOST}/oauth/access_token`, { method: 'POST', body: form });
    const r = await readJson<{ access_token?: string; user_id?: string | number }>(response);
    if (!r.ok) return r;

    if (typeof r.data.access_token !== 'string' || r.data.user_id === undefined) {
      return { ok: false, error: 'Threads не вернул токен в обмен на код' };
    }
    return { ok: true, data: { token: r.data.access_token, userId: String(r.data.user_id) } };
  } catch (e) {
    return { ok: false, error: failed(e) };
  }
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
