/**
 * Чтение CRM Битрикс24 через входящий вебхук.
 *
 * Адрес вебхука — секрет воркера (BITRIX_WEBHOOK). В репозитории его нет
 * и быть не должно: он даёт полный доступ к CRM без пароля.
 *
 * Только чтение. Методы записи сюда не добавляются: перенос идёт в одну
 * сторону, и случайная правка чужой системы из нашего кода — не та цена,
 * которую стоит платить за удобство.
 */

export type BitrixDeal = {
  ID: string;
  TITLE: string;
  CONTACT_ID: string | null;
  CATEGORY_ID: string;
  STAGE_ID: string;
};

export type BitrixContact = {
  ID: string;
  NAME: string;
  LAST_NAME: string;
  SECOND_NAME: string;
  PHONE?: { VALUE: string }[];
};

/** Адрес вебхука без хвостового слэша, либо null — секрет не задан. */
function base(): string | null {
  const raw = (process.env.BITRIX_WEBHOOK ?? '').trim();
  if (!raw) return null;
  return raw.replace(/\/+$/, '');
}

export function bitrixConfigured(): boolean {
  return base() !== null;
}

/**
 * Один вызов метода.
 *
 * Ошибку Битрикса поднимаем как есть по полю error_description: там
 * написано, чего не хватает — чаще всего прав вебхука.
 */
type Envelope<T> = {
  result?: T; next?: number; total?: number;
  error?: string; error_description?: string;
};

async function raw<T>(method: string, params: Record<string, unknown>): Promise<Envelope<T>> {
  const root = base();
  if (!root) throw new Error('BITRIX_WEBHOOK не задан');

  const response = await fetch(`${root}/${method}.json`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params),
  });

  const body = await response.json() as Envelope<T>;
  if (body.error) {
    throw new Error(`Битрикс ${method}: ${body.error_description || body.error}`);
  }
  return body;
}

async function call<T>(method: string, params: Record<string, unknown>): Promise<T> {
  return (await raw<T>(method, params)).result as T;
}

/**
 * Все страницы списочного метода.
 *
 * Обход идёт по полю `next`, которое Битрикс кладёт рядом с ответом, а
 * НЕ по длине страницы. Разница не теоретическая: короткая страница у
 * Битрикса встречается в середине списка — выборку режет не только
 * предел в пятьдесят записей, но и права на отдельные элементы. Прежний
 * обход считал такую страницу концом и молча возвращал часть. Так
 * выглядел бы полный перенос, в котором нет половины данных: ни ошибки,
 * ни признака, что чего-то не хватает.
 *
 * `total` — проверка честности: если собрано меньше, чем обещал портал,
 * об этом говорится вслух, а не глотается.
 *
 * Предел страниц стоит намеренно: зацикленный `next` увёл бы маршрут в
 * бесконечный обход, а воркеру на это отведено время.
 */
async function list<T>(
  method: string,
  params: Record<string, unknown>,
  maxPages = 400,
  from = 0,
): Promise<T[]> {
  const rows: T[] = [];
  let start: number | undefined = from;

  for (let page = 0; page < maxPages; page++) {
    const body: Envelope<T[]> = await raw<T[]>(method, { ...params, start });
    rows.push(...(body.result ?? []));
    if (body.next === undefined || body.next === null) break;
    start = body.next;
  }

  return rows;
}

/** Сделки одной воронки: только поля, нужные переносу. */
export function bitrixDeals(categoryId: number): Promise<BitrixDeal[]> {
  return list<BitrixDeal>('crm.deal.list', {
    filter: { CATEGORY_ID: categoryId },
    select: ['ID', 'TITLE', 'CONTACT_ID', 'CATEGORY_ID', 'STAGE_ID'],
    order: { ID: 'ASC' },
  });
}

/** Контакты по списку идентификаторов, пачками. */
export async function bitrixContacts(ids: string[]): Promise<Map<string, BitrixContact>> {
  const found = new Map<string, BitrixContact>();
  for (let i = 0; i < ids.length; i += 50) {
    const slice = ids.slice(i, i + 50);
    const rows = await list<BitrixContact>('crm.contact.list', {
      filter: { ID: slice },
      select: ['ID', 'NAME', 'LAST_NAME', 'SECOND_NAME', 'PHONE'],
      order: { ID: 'ASC' },
    });
    for (const row of rows) found.set(String(row.ID), row);
  }
  return found;
}

/* ───────────────────────── Лента сделки ─────────────────────────
 *
 * Перенос из Битрикса взял сделки и контакты и не взял ЛЕНТУ: звонки,
 * комментарии, заметки, задачи. Ниже — чтение этой ленты.
 *
 * Чтение в два метода, и это не лишняя работа: Битрикс хранит ленту
 * двумя разными способами. `crm.activity.list` отдаёт дела — звонок,
 * письмо, встречу, задачу; `crm.timeline.comment.list` отдаёт
 * комментарии, которые сотрудник написал в ленте руками. Спросив только
 * первое, мы потеряли бы ровно то, ради чего ленту и читают.
 */

/** Воронка: идентификатор и название. Нужна, чтобы не гадать номер. */
export type BitrixCategory = { ID: string; NAME: string };

/**
 * Воронки сделок.
 *
 * Два метода подряд: `crm.category.list` — нынешний, `crm.dealcategory.list` —
 * прежний. Какой отвечает, зависит от версии портала, и выяснять это
 * перепиской с человеком дороже, чем попробовать оба.
 */
export async function bitrixCategories(): Promise<BitrixCategory[]> {
  try {
    const fresh = await call<{ categories?: { id: number | string; name: string }[] }>(
      'crm.category.list', { entityTypeId: 2 },
    );
    if (fresh?.categories?.length) {
      return fresh.categories.map((c) => ({ ID: String(c.id), NAME: String(c.name) }));
    }
  } catch {
    // Метода нет на этом портале — пробуем прежний.
  }

  const old = await call<Record<string, { ID: string; NAME: string }> | { ID: string; NAME: string }[]>(
    'crm.dealcategory.list', { order: { SORT: 'ASC' } },
  );
  const rows = Array.isArray(old) ? old : Object.values(old ?? {});
  return rows.map((c) => ({ ID: String(c.ID), NAME: String(c.NAME) }));
}

/** Дело из ленты: звонок, письмо, встреча, задача. */
export type BitrixActivity = {
  ID: string;
  OWNER_ID: string;
  TYPE_ID: string;
  PROVIDER_ID: string | null;
  PROVIDER_TYPE_ID: string | null;
  SUBJECT: string | null;
  DESCRIPTION: string | null;
  DESCRIPTION_TYPE: string | null;
  DIRECTION: string | null;
  COMPLETED: string | null;
  CREATED: string | null;
  START_TIME: string | null;
  END_TIME: string | null;
  AUTHOR_ID: string | null;
  RESPONSIBLE_ID: string | null;
  FILES?: unknown;
  SETTINGS?: unknown;
};

/** Дела одной сделки. */
export function bitrixActivities(dealId: string): Promise<BitrixActivity[]> {
  return list<BitrixActivity>('crm.activity.list', {
    filter: { OWNER_TYPE_ID: 2, OWNER_ID: dealId },
    select: [
      'ID', 'OWNER_ID', 'TYPE_ID', 'PROVIDER_ID', 'PROVIDER_TYPE_ID',
      'SUBJECT', 'DESCRIPTION', 'DESCRIPTION_TYPE', 'DIRECTION', 'COMPLETED',
      'CREATED', 'START_TIME', 'END_TIME', 'AUTHOR_ID', 'RESPONSIBLE_ID',
      'FILES', 'SETTINGS',
    ],
    order: { ID: 'ASC' },
  });
}

/** Комментарий, написанный в ленте руками. */
export type BitrixComment = {
  ID: string;
  ENTITY_ID: string;
  CREATED: string | null;
  AUTHOR_ID: string | null;
  COMMENT: string | null;
};

/** Комментарии одной сделки. */
export function bitrixComments(dealId: string): Promise<BitrixComment[]> {
  return list<BitrixComment>('crm.timeline.comment.list', {
    filter: { ENTITY_ID: dealId, ENTITY_TYPE: 'deal' },
    select: ['ID', 'ENTITY_ID', 'CREATED', 'AUTHOR_ID', 'COMMENT'],
    order: { ID: 'ASC' },
  });
}

/**
 * Комментарии многих сделок разом.
 *
 * По одному запросу на сделку перенос не уложится во время воркера:
 * сделок больше тысячи. Битрикс умеет батч — до 50 команд за вызов, и
 * это тот же метод, только собранный в строку запроса.
 *
 * Батч режет КАЖДУЮ команду на тех же 50 записях и своего `next` для
 * вложенной команды не отдаёт. Поэтому сделки, у которых комментариев
 * оказалось больше, дочитываются поштучно обычным постраничным обходом:
 * `result_total` говорит, у кого именно. Молча отдать первые пятьдесят
 * означало бы потерять самую живую переписку — ту, где её много.
 */
export async function bitrixCommentsOf(
  dealIds: string[],
): Promise<Map<string, BitrixComment[]>> {
  const found = new Map<string, BitrixComment[]>();
  const select = ['ID', 'ENTITY_ID', 'CREATED', 'AUTHOR_ID', 'COMMENT'];

  for (let i = 0; i < dealIds.length; i += 50) {
    const slice = dealIds.slice(i, i + 50);
    const cmd: Record<string, string> = {};

    for (const id of slice) {
      const query = new URLSearchParams({
        'filter[ENTITY_ID]': id,
        'filter[ENTITY_TYPE]': 'deal',
        'order[ID]': 'ASC',
      });
      for (const field of select) query.append('select[]', field);
      cmd[`d${id}`] = `crm.timeline.comment.list?${query.toString()}`;
    }

    type BatchBody = {
      result?: Record<string, BitrixComment[]>;
      result_error?: Record<string, { error_description?: string; error?: string }>;
      result_total?: Record<string, number>;
    };
    const body = await raw<BatchBody>('batch', { halt: 0, cmd });
    const out = body.result ?? {};

    const failed = Object.entries(out.result_error ?? {});
    if (failed.length > 0) {
      const [key, why] = failed[0];
      throw new Error(
        `Битрикс batch: сделка ${key.slice(1)} — ${why.error_description || why.error || 'без объяснения'}`,
      );
    }

    for (const id of slice) {
      const rows = (out.result ?? {})[`d${id}`] ?? [];
      const total = (out.result_total ?? {})[`d${id}`] ?? rows.length;
      found.set(id, total > rows.length ? await bitrixComments(id) : rows);
    }
  }

  return found;
}

/** Сотрудники портала: идентификатор → имя. Нужны, чтобы у записи был автор. */
export type BitrixUser = { ID: string; NAME: string; LAST_NAME: string; EMAIL: string | null };

export function bitrixUsers(): Promise<BitrixUser[]> {
  return list<BitrixUser>('user.get', {});
}

/**
 * Сделки воронки с полями, нужными для сопоставления с нашими заявками.
 *
 * ASSIGNED_BY_ID — ответственный. Нужен переносу исходов: заявка не может
 * остаться ничьей, а ставить всю историю агентства на того, кто нажал
 * кнопку, значит приписать ему пять тысяч чужих сделок.
 */
export function bitrixDealsFull(categoryId: number): Promise<(BitrixDeal & {
  DATE_CREATE: string | null; COMMENTS: string | null; ASSIGNED_BY_ID: string | null;
})[]> {
  return list('crm.deal.list', {
    filter: { CATEGORY_ID: categoryId },
    select: ['ID', 'TITLE', 'CONTACT_ID', 'CATEGORY_ID', 'STAGE_ID', 'DATE_CREATE',
             'COMMENTS', 'ASSIGNED_BY_ID'],
    order: { ID: 'ASC' },
  });
}

/**
 * Сделки воронки ОКНОМ, начиная с места в списке.
 *
 * Перенос исходов идёт в несколько прогонов: сделок в воронке «Снять в
 * аренду» пять тысяч, и в один заход они не укладываются.
 *
 * ОКНО ПО МЕСТУ В СПИСКЕ, А НЕ ПО НОМЕРУ СДЕЛКИ. Прежняя редакция
 * отбирала сделки условием «ID больше такого-то» — и это молча съело
 * почти всю воронку. Портал сравнил номера КАК СТРОКИ: при пороге 85200
 * «85201» строкой больше, а «100000» — меньше, потому что «1» идёт
 * раньше «8». Прогон отчитался «взял 71 сделку, это был последний» и
 * выглядел законченным; на деле из 5284 сделок он посмотрел 571, и
 * узналось это только по числу заведённых заявок.
 *
 * Смещение такой двусмысленности не знает: оно считает позиции, а не
 * сравнивает значения. Список упорядочен по ID, и пока в воронку не
 * добавляют сделок задним числом, окна идут встык. Даже если список
 * сдвинется, пропущенное не пропадёт: номер сделки уникален, и
 * повторный прогон с нуля доберёт то, чего нет, ничего не задваивая.
 */
export async function bitrixDealsWindow(categoryId: number, from: number, pages: number): Promise<{
  deals: (BitrixDeal & { DATE_CREATE: string | null; ASSIGNED_BY_ID: string | null })[];
  /** Сколько сделок в воронке ВСЕГО — по ответу портала. */
  total: number;
}> {
  const params = {
    filter: { CATEGORY_ID: categoryId },
    select: ['ID', 'TITLE', 'CONTACT_ID', 'CATEGORY_ID', 'STAGE_ID', 'DATE_CREATE',
             'ASSIGNED_BY_ID'],
    order: { ID: 'ASC' },
  };
  // ВСЕГО СДЕЛОК портал говорит сам, в каждом ответе. Без этого числа
  // прогон мог отчитаться «это был последний» и выглядеть законченным,
  // пройдя восьмую часть воронки, — именно так и случилось. Отчёт,
  // который не сверяется ни с чем, подтверждает только сам себя.
  const head = await raw<unknown[]>('crm.deal.list', { ...params, start: from });
  return {
    deals: await list('crm.deal.list', params, pages, from),
    total: head.total ?? 0,
  };
}

/** Названия стадий воронки: без них STAGE_ID — это «C7:UC_8KZSQ6». */
export async function bitrixStages(categoryId: number): Promise<
  { STATUS_ID: string; NAME: string; SEMANTICS: string | null }[]
> {
  // Стадии сделок лежат в справочнике DEAL_STAGE, а у непервой воронки —
  // в DEAL_STAGE_<id>. Первая воронка (0) — без суффикса, это исключение
  // самого Битрикса, а не наша прихоть.
  const entityId = categoryId === 0 ? 'DEAL_STAGE' : `DEAL_STAGE_${categoryId}`;
  const rows = await list<{ STATUS_ID: string; NAME: string; SEMANTICS?: string | null }>(
    'crm.status.list',
    { filter: { ENTITY_ID: entityId }, order: { SORT: 'ASC' } },
  );
  return rows.map((r) => ({
    STATUS_ID: String(r.STATUS_ID),
    NAME: String(r.NAME),
    // Исход отдаётся ОДНОЙ БУКВОЙ: S — выиграна, F — провалена, P — в
    // работе. Прежний комментарий здесь утверждал «S — в работе,
    // S:SUCCESS — выиграна», и по нему была написана первая разметка:
    // «УСПЕШНАЯ СДЕЛКА» подписывалась «в работе», а все провальные —
    // «исход не указан». Что означает буква, знает lib/bitrix-outcome.ts;
    // здесь она только передаётся как есть.
    SEMANTICS: r.SEMANTICS == null ? null : String(r.SEMANTICS),
  }));
}

/* ──────────────────── История звонков ────────────────────
 *
 * Битрикс хранит журнал телефонии отдельно от ленты: в нём есть номер,
 * направление, длительность, сотрудник и ссылка на запись разговора.
 * Это и есть история звонков компании — с апреля 2024 года, задолго до
 * того, как МоиЗвонки начали привозить звонки прямо к нам.
 */

export type BitrixCall = {
  ID: string;
  PORTAL_USER_ID: string | null;
  PHONE_NUMBER: string | null;
  PORTAL_NUMBER: string | null;
  CALL_TYPE: string | null;
  CALL_DURATION: string | null;
  CALL_START_DATE: string | null;
  CALL_RECORD_URL: string | null;
  CALL_FAILED_CODE: string | null;
};

/**
 * Звонки за промежуток времени.
 *
 * Окно задаётся снаружи, а не внутри: шестьдесят пять тысяч звонков в
 * один заход не прочитать, и перенос идёт помесячно — так видно
 * продвижение, а прерванный перенос продолжается с того месяца, на
 * котором встал.
 */
export function bitrixCalls(fromIso: string, toIso: string): Promise<BitrixCall[]> {
  return list<BitrixCall>('voximplant.statistic.get', {
    FILTER: { '>=CALL_START_DATE': fromIso, '<CALL_START_DATE': toIso },
    SORT: 'CALL_START_DATE',
    ORDER: 'ASC',
  });
}

/** Сотрудники портала, чтобы у звонка был не номер сотрудника, а имя. */
export async function bitrixUserNames(): Promise<Map<string, string>> {
  const rows = await list<BitrixUser>('user.get', {});
  const names = new Map<string, string>();
  for (const u of rows) {
    const name = [u.LAST_NAME, u.NAME].filter(Boolean).join(' ').trim();
    names.set(String(u.ID), name || u.EMAIL || `сотрудник ${u.ID}`);
  }
  return names;
}
