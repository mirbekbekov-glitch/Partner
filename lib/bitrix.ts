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
