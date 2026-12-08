/**
 * Клиент API МоиЗвонки (moizvonki.ru).
 *
 * Один эндпоинт на весь сервис: POST на адрес вида
 * https://<аккаунт>.moizvonki.ru/api/v1, а что именно сделать — поле
 * `action` в теле. Подпись запроса не предусмотрена вовсе: подлинность
 * держится на `user_name` (почта аккаунта) и `api_key`, которые идут в
 * каждом теле. Отсюда два следствия, важных для всего остального кода:
 *
 *   1. Ключ нельзя отдавать в браузер ни в каком виде — модуль серверный.
 *   2. Входящий вебхук НЕ самоподтверждается: МоиЗвонки не присылают
 *      ни подписи, ни ключа. Поэтому его маршрут закрыт своим секретом
 *      в адресе подписки, а не проверкой тела.
 *
 * Формат тела. В двух работающих реализациях он РАЗНЫЙ: вендорский
 * PHP-модуль «CRM Руководитель» шлёт чистый JSON с
 * Content-Type: application/json, а известный клиент на Python —
 * form-encoded `request_data=<JSON>`. Проверить по документации нельзя:
 * moizvonki.ru недоступен из окружения сборки. Поэтому запрос идёт
 * JSON-ом, и ТОЛЬКО если сервис ответил кодом ошибки, повторяется
 * form-encoded. Молчаливо неработающая интеграция хуже лишнего запроса
 * раз в четверть часа.
 */
import 'server-only';

/** Настройки доступа. Все три обязательны. */
export type MoizvonkiConfig = {
  apiUrl: string;
  userName: string;
  apiKey: string;
};

/**
 * Настройки или причина, почему их нет.
 *
 * Возвращает причину строкой, а не бросает: «телефония не настроена» —
 * это состояние, а не поломка. Маршруты расписания должны отвечать
 * внятным «не настроено», а не пятисоткой.
 */
/**
 * Адрес API из того, что человек скопировал из кабинета.
 *
 * В кабинете МоиЗвонки поле называется «Ваш адрес API», и в нём стоит
 * ГОЛЫЙ домен: `liberterra.moizvonki.ru`. Запрос же идёт на
 * `https://liberterra.moizvonki.ru/api/v1`. Человек, который настраивает
 * привязку, копирует ровно то, что видит, — и получает не отказ, а
 * двадцатисекундный таймаут, по которому причину не угадать.
 *
 * Поэтому адрес достраивается: протокол, если его нет, и `/api/v1`, если
 * указан только домен. Угадывание здесь уместно ровно потому, что
 * вариант один: у сервиса нет других путей, и ошибиться в пользу
 * работающего адреса безопаснее, чем требовать точности от того, кто
 * видит в кабинете другую строку.
 */
function apiEndpoint(raw: string): string {
  const text = raw.trim().replace(/\/+$/, '');
  const withScheme = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  return /\/api\/v\d+$/i.test(withScheme) ? withScheme : `${withScheme}/api/v1`;
}

/**
 * Как выглядят настройки, не раскрывая их.
 *
 * Когда сервис отвечает «Not authorized by credentials», причина всегда
 * в одном из трёх: не тот адрес, не та почта, не тот ключ. Отличить их
 * снаружи нельзя — ответ один и тот же, — и настройка превращается в
 * перебор вслепую, по четверти часа на попытку.
 *
 * Поэтому при отказе в журнал уходит ЭТО: адрес целиком (он не секрет),
 * почта с закрытой серединой и длина ключа с указанием, из каких он
 * символов. Такой строки хватает, чтобы увидеть обрезанный ключ, лишнюю
 * кавычку или почту не от того аккаунта, и не хватает, чтобы ключом
 * воспользоваться.
 */
export function configShape(config: MoizvonkiConfig): Record<string, unknown> {
  const [name = '', domain = ''] = config.userName.split('@');
  const masked = name.length <= 2 ? `${name}…` : `${name.slice(0, 2)}…${name.slice(-1)}`;

  return {
    адрес: config.apiUrl,
    почта: domain ? `${masked}@${domain}` : `${masked} (без @ — это не почта)`,
    ключ_длина: config.apiKey.length,
    ключ_состав: /^[A-Za-z0-9_-]+$/.test(config.apiKey)
      ? 'буквы и цифры'
      : 'есть посторонние знаки — кавычки, пробел внутри или перенос',
  };
}

export function moizvonkiConfig(): { config: MoizvonkiConfig } | { error: string } {
  // Пробелы по краям срезаются у всех трёх: ключ, скопированный из
  // кабинета, часто приезжает с хвостовым пробелом или переносом строки.
  // Визуально их нет, а сервис отвечает «Not authorized by credentials»,
  // и ищут ошибку где угодно, только не в невидимом символе.
  const apiUrl = process.env.MOIZVONKI_API_URL?.trim();
  const userName = process.env.MOIZVONKI_USER?.trim();
  const apiKey = process.env.MOIZVONKI_API_KEY?.trim();

  if (!apiUrl) return { error: 'MOIZVONKI_API_URL не задан' };
  if (!userName) return { error: 'MOIZVONKI_USER не задан' };
  if (!apiKey) return { error: 'MOIZVONKI_API_KEY не задан' };

  return { config: { apiUrl: apiEndpoint(apiUrl), userName, apiKey } };
}

/**
 * Значения, которые принимает тело запроса.
 *
 * Вложенный объект нужен подписке: `hooks` у сервиса — это словарь
 * «событие → адрес», а не плоское поле.
 */
type Params = Record<string, string | number | Record<string, string>>;

/**
 * Запрос к API. Возвращает разобранный ответ или бросает с внятной
 * причиной — вызывающий маршрут ловит и записывает её в итог прогона.
 *
 * Ключ в текст ошибки не попадает: сервис его в ответе не повторяет, но
 * тело ответа всё равно обрезается, чтобы в журнал не уехал лишний объём.
 */
async function post(
  config: MoizvonkiConfig,
  action: string,
  params: Params = {},
): Promise<unknown> {
  const payload = { user_name: config.userName, api_key: config.apiKey, action, ...params };

  // Первая попытка: чистый JSON, как в вендорском модуле.
  const asJson = await send(config.apiUrl, {
    'content-type': 'application/json',
  }, JSON.stringify(payload));

  if (asJson.ok) return parse(asJson.text);

  // Вторая и последняя: form-encoded. Ровно один повтор — если сервис не
  // понял и эту форму, дело не в форме тела.
  const form = new URLSearchParams({ request_data: JSON.stringify(payload) });
  const asForm = await send(config.apiUrl, {
    'content-type': 'application/x-www-form-urlencoded; charset=utf-8',
  }, form.toString());

  if (asForm.ok) return parse(asForm.text);

  throw new Error(
    `МоиЗвонки ответили ${asJson.status} на ${action}: ${asJson.text.slice(0, 200)}`,
  );
}

/** Один обмен с сервисом. Таймаут обязателен: расписание не должно висеть. */
async function send(
  url: string,
  headers: Record<string, string>,
  body: string,
): Promise<{ ok: boolean; status: number; text: string }> {
  const signal = AbortSignal.timeout(20_000);

  try {
    const res = await fetch(url, { method: 'POST', headers, body, signal });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  } catch (e) {
    return {
      ok: false,
      status: 0,
      text: e instanceof Error ? e.message : 'не удалось соединиться',
    };
  }
}

/**
 * Тело ответа → объект.
 *
 * Часть действий отвечает не JSON-ом, а строкой («OK», «Make call
 * posted»), поэтому неразобранное возвращается как есть, а не считается
 * ошибкой.
 */
function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text.trim();
  }
}

/** Звонок, как его отдаёт calls.list. Все поля необязательны: доверять чужой схеме нельзя. */
type RawCall = {
  db_call_id?: string | number;
  direction?: string | number;
  client_number?: string;
  src_number?: string;
  user_account?: string;
  user_id?: string | number;
  start_time?: number | string;
  answer_time?: number | string;
  end_time?: number | string;
  duration?: number | string;
  answered?: number | string | boolean;
  recording?: string;
};

/** Звонок в том виде, в каком его принимает слой доступа. */
export type Call = {
  externalId: string;
  direction: 'in' | 'out' | 'unknown';
  /** Присланное значение направления как есть — см. 0047_call_direction_raw.sql. */
  directionRaw: string | null;
  clientPhone: string;
  srcPhone: string | null;
  userAccount: string | null;
  answered: boolean;
  duration: number | null;
  startedAt: string;
  answeredAt: string | null;
  endedAt: string | null;
  recordingUrl: string | null;
};

/**
 * Направление.
 *
 * У МоиЗвонки это 1 (входящий) и 2 (исходящий). Неизвестное значение НЕ
 * подменяется входящим: «не знаю» и «входящий» — разные утверждения, и
 * второе, сказанное наугад, потом никто не перепроверит. Поэтому в схеме
 * есть 'unknown'.
 */
/**
 * У МоиЗвонки 0 — входящий, 1 — исходящий (см. 0048_call_direction_meaning.sql:
 * сверено с Битриксом, где те же звонки подписаны словами).
 *
 * Прочее остаётся неизвестным: «не знаю» и «входящий» — разные
 * утверждения, и второе, сказанное наугад, потом никто не перепроверит.
 */
function direction(value: RawCall['direction']): Call['direction'] {
  const n = typeof value === 'string' ? Number(value) : value;
  if (n === 0) return 'in';
  if (n === 1) return 'out';
  return 'unknown';
}

/** Unix-секунды → ISO-8601, как время хранится во всей базе. */
function moment(value: number | string | undefined): string | null {
  const n = typeof value === 'string' ? Number(value) : value;
  if (n == null || !Number.isFinite(n) || n <= 0) return null;
  return new Date(n * 1000).toISOString();
}

/**
 * Строка или пустая строка.
 *
 * Через неё проходит КАЖДОЕ текстовое поле: номер, пришедший числом, —
 * обычное дело для чужого JSON, а `.trim()` на числе падает. Падение
 * здесь уронило бы разбор всего события.
 */
function text(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/** Число или null. Пустая строка и мусор дают null, а не ноль. */
function count(value: number | string | undefined): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  if (n == null || !Number.isFinite(n) || n < 0) return null;
  return Math.trunc(n);
}

/**
 * Сырой звонок → наш.
 *
 * Возвращает null, когда нечего записывать: без идентификатора звонок
 * нельзя записать идемпотентно, а без времени начала он не встанет в
 * ленту, и без номера клиента его не с кем связать. Это три обязательных
 * поля, остальные дополняют запись.
 *
 * Принимает `unknown`, а не готовую форму, намеренно: тем же разбором
 * пользуется обработчик вебхука, где тело пришло из интернета. Проверка
 * формы должна жить в одном месте с разбором, иначе один из двух путей
 * однажды её не сделает.
 */
export function toCall(input: unknown): Call | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const raw = input as RawCall;

  const externalId = raw.db_call_id == null ? '' : String(raw.db_call_id).trim();
  const startedAt = moment(raw.start_time);
  if (!externalId || !startedAt) return null;

  const clientPhone = text(raw.client_number);
  if (!clientPhone) return null;

  const answeredAt = moment(raw.answer_time);

  return {
    externalId,
    direction: direction(raw.direction),
    directionRaw: raw.direction == null ? null : String(raw.direction),
    clientPhone,
    srcPhone: text(raw.src_number) || null,
    userAccount: text(raw.user_account) || null,
    // Признак ответа у сервиса свой, но «есть время ответа» — то же самое
    // утверждение. Второе страхует первое, когда поле не пришло.
    answered: raw.answered === 1 || raw.answered === '1' || raw.answered === true
      || answeredAt !== null,
    duration: count(raw.duration),
    startedAt,
    answeredAt,
    endedAt: moment(raw.end_time),
    recordingUrl: text(raw.recording) || null,
  };
}

/** Ответ calls.list. */
type ListPage = {
  results?: RawCall[];
  results_remains?: number;
  results_next_offset?: number;
};

/**
 * Звонки за промежуток, со всех страниц.
 *
 * `supervised: 1` — звонки всех сотрудников аккаунта, а не только того,
 * чьей почтой подписан запрос. Нам нужны все: кабинет показывает звонки
 * каждого агента на карточке его контакта.
 *
 * Страниц берётся не больше `maxPages`. Это не осторожность ради
 * осторожности: прогон живёт внутри расписания, и бесконечная пагинация
 * из-за чужой ошибки в `results_next_offset` съела бы его целиком.
 */
export async function fetchCalls(
  config: MoizvonkiConfig,
  fromTs: number,
  toTs: number,
  { pageSize = 500, maxPages = 20 }: { pageSize?: number; maxPages?: number } = {},
): Promise<{
  calls: Call[];
  skipped: number;
  truncated: boolean;
  /**
   * Сырые значения поля direction у звонков, направление которых мы не
   * поняли, и сколько их. Нужно ровно затем, чтобы не гадать: у сервиса
   * это число, документации нет, и единственный способ узнать его
   * значения — посмотреть, что он прислал на самом деле. Пусто, когда
   * поняты все: лишней строки в журнале не будет.
   */
  unknownDirections: Record<string, number>;
}> {
  const calls: Call[] = [];
  const unknownDirections: Record<string, number> = {};
  let skipped = 0;
  let offset = 0;
  let truncated = false;

  for (let page = 0; page < maxPages; page++) {
    const body = await post(config, 'calls.list', {
      from_date: Math.trunc(fromTs),
      to_date: Math.trunc(toTs),
      from_offset: offset,
      max_results: pageSize,
      supervised: 1,
    }) as ListPage;

    const results = Array.isArray(body?.results) ? body.results : [];
    for (const raw of results) {
      const call = toCall(raw);
      if (call) {
        calls.push(call);
        if (call.direction === 'unknown') {
          const seen = JSON.stringify((raw as RawCall).direction ?? null);
          unknownDirections[seen] = (unknownDirections[seen] ?? 0) + 1;
        }
      } else skipped++;
    }

    if (!body?.results_remains) return { calls, skipped, truncated, unknownDirections };

    const next = body.results_next_offset ?? 0;
    // Сдвига нет — остановка. Иначе тот же запрос пошёл бы по кругу.
    if (next === offset) return { calls, skipped, truncated, unknownDirections };
    offset = next;

    if (page === maxPages - 1) truncated = true;
  }

  return { calls, skipped, truncated, unknownDirections };
}

/**
 * Подписка на завершение звонка.
 *
 * Адрес передаётся целиком, вместе с секретом в строке запроса: другого
 * способа подтвердить входящее событие сервис не даёт.
 */
export async function subscribeFinish(
  config: MoizvonkiConfig,
  url: string,
): Promise<unknown> {
  return post(config, 'webhook.subscribe', { hooks: { 'call.finish': url } });
}

/** Текущие подписки — чтобы видеть, на что сервис реально настроен. */
export async function listHooks(config: MoizvonkiConfig): Promise<unknown> {
  return post(config, 'webhook.list');
}
