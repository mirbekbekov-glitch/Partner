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
async function call<T>(method: string, params: Record<string, unknown>): Promise<T> {
  const root = base();
  if (!root) throw new Error('BITRIX_WEBHOOK не задан');

  const response = await fetch(`${root}/${method}.json`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params),
  });

  const body = await response.json() as {
    result?: T; error?: string; error_description?: string;
  };
  if (body.error) {
    throw new Error(`Битрикс ${method}: ${body.error_description || body.error}`);
  }
  return body.result as T;
}

/**
 * Все страницы списочного метода.
 *
 * Битрикс отдаёт по 50 записей и ждёт `start`. Предел страниц стоит
 * намеренно: зацикленный `next` увёл бы маршрут в бесконечный обход, а
 * воркеру на это отведено время.
 */
async function list<T>(
  method: string,
  params: Record<string, unknown>,
  maxPages = 400,
): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 0; page < maxPages; page++) {
    const chunk = await call<T[]>(method, { ...params, start: page * 50 });
    if (!chunk?.length) break;
    rows.push(...chunk);
    if (chunk.length < 50) break;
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

/** Сотрудники портала: идентификатор → имя. Нужны, чтобы у записи был автор. */
export type BitrixUser = { ID: string; NAME: string; LAST_NAME: string; EMAIL: string | null };

export function bitrixUsers(): Promise<BitrixUser[]> {
  return list<BitrixUser>('user.get', {});
}

/** Сделки воронки с полями, нужными для сопоставления с нашими заявками. */
export function bitrixDealsFull(categoryId: number): Promise<(BitrixDeal & {
  DATE_CREATE: string | null; COMMENTS: string | null;
})[]> {
  return list('crm.deal.list', {
    filter: { CATEGORY_ID: categoryId },
    select: ['ID', 'TITLE', 'CONTACT_ID', 'CATEGORY_ID', 'STAGE_ID', 'DATE_CREATE', 'COMMENTS'],
    order: { ID: 'ASC' },
  });
}
