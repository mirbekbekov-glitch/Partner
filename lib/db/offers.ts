import 'server-only';
import { all, batch, newId, now, one, stmt } from './sql';
import { auditStmt } from './audit';
import { isAdmin, requireAgent } from './session';
import { catalogByIds, type CatalogItem } from './catalog';
import { Forbidden, Invalid, NotFound } from './errors';

/**
 * Коммерческое предложение — подборы заявки, собранные в одну ссылку.
 *
 * Решение владельца, 07.12.2026. Агент отбирает объекты клиенту и кидает
 * ссылку в WhatsApp; клиент отмечает прямо в ней, что подходит, а что
 * нет. Ответ возвращается в CRM статусом подбора — до этого он жил в
 * переписке агента, и в карточке заявки его не было вовсе.
 *
 * ДВЕ СТОРОНЫ, И У НИХ РАЗНЫЕ ВОРОТА. Сборка и список КП требуют агента,
 * ведущего заявку. Чтение и ответ клиента не требуют НИЧЕГО, кроме
 * токена: клиент не регистрируется, иначе КП никто не откроет. Поэтому
 * здесь ровно две функции без requireAgent — offerByToken и reactToOffer,
 * — и обе работают только по токену, который нельзя угадать.
 */

export type OfferRow = {
  id: string;
  token: string;
  requirement_id: string;
  created_by_agent_id: string;
  note: string | null;
  opened_at: string | null;
  opened_count: number;
  created_at: string;
  updated_at: string;
};

/** Ответ клиента. Набор держит код, а не CHECK: он ещё будет расти. */
export const REACTIONS = ['liked', 'rejected'] as const;
export type Reaction = (typeof REACTIONS)[number];

export const isReaction = (v: unknown): v is Reaction =>
  typeof v === 'string' && (REACTIONS as readonly string[]).includes(v);

/**
 * Токен ссылки.
 *
 * Случайные 160 бит в виде двух UUID без дефисов: ссылку пересылают, и
 * по ней открывают без входа — угадываемый адрес означал бы, что чужое
 * КП читает кто угодно, подбирая номера.
 */
function newToken(): string {
  return (newId() + newId()).replace(/-/g, '');
}

// ---------------------------------------------------------------------------
// Сторона агента
// ---------------------------------------------------------------------------

/** Ведёт заявку её агент; админ может всё. Та же формула, что в карточке. */
async function requireOwnRequirement(requirementId: string): Promise<string> {
  const agent = await requireAgent();
  const row = await one<{ agent_id: string }>(
    'select agent_id from requirements where id = ?', requirementId,
  );
  if (!row) throw new NotFound('Заявка не найдена');
  if (row.agent_id !== agent.id && !(await isAdmin())) {
    throw new Forbidden('Собрать КП может агент, ведущий заявку, или админ');
  }
  return agent.id;
}

/**
 * Собрать КП из подборов заявки.
 *
 * Берутся подборы, которые ещё в работе: отклонённые клиентом и ушедшие
 * в сделку в предложение не попадают — первые он уже отверг, вторые
 * обсуждать поздно.
 *
 * Снимок, а не живая выборка: добавленный завтра подбор в отправленное
 * вчера КП не попадёт. Иначе ссылка, которую клиент открыл во второй раз,
 * показывала бы другой набор, и разговор «мы же смотрели четыре» терял бы
 * опору.
 */
/**
 * Собрать КП.
 *
 * Без objectIds берутся все подборы заявки, кроме отклонённых и ушедших
 * в сделку, — так КП собиралось с самого начала.
 *
 * С objectIds берутся ровно отмеченные. Это понадобилось, когда КП стали
 * собирать галочками из списка объектов: у заявки может быть десяток
 * старых подборов, и молча доложить их в свежее КП значило бы отправить
 * клиенту то, чего агент не выбирал.
 */
export async function createOffer(
  requirementId: string,
  note?: string | null,
  objectIds?: string[] | null,
): Promise<OfferRow> {
  const agentId = await requireOwnRequirement(requirementId);

  const all_matches = await all<{ id: string; object_id: string }>(
    `select mt.id, mt.object_id
       from matches mt
       join objects o on o.id = mt.object_id
      where mt.requirement_id = ?
        and mt.status not in ('rejected', 'in_deal')
        and o.publication_state = 'published'
      order by mt.created_at`,
    requirementId,
  );

  // Отмеченные, но неподходящие молча не пропадают: объект мог быть снят
  // с публикации, пока агент заполнял форму, и КП из трёх объектов
  // вместо четырёх, без единого слова, агент заметил бы у клиента.
  const wanted = objectIds?.length ? new Set(objectIds) : null;
  const matches = wanted
    ? all_matches.filter((m) => wanted.has(m.object_id))
    : all_matches;

  if (matches.length === 0) {
    throw new Invalid(
      wanted
        ? 'Отмеченные объекты в КП не попадают: объект должен быть опубликован и не отклонён клиентом.'
        : 'В заявке нет подборов, которые можно показать: отберите объекты клиенту.',
    );
  }
  if (wanted && matches.length < wanted.size) {
    throw new Invalid(
      `Из отмеченных показать можно ${matches.length} из ${wanted.size}: `
      + 'остальные сняты с публикации или уже отклонены клиентом.',
    );
  }

  const id = newId();
  const token = newToken();
  const at = now();

  const writes = [
    stmt(
      `insert into offers (id, token, requirement_id, created_by_agent_id,
                           note, opened_count, created_at, updated_at)
       values (?, ?, ?, ?, ?, 0, ?, ?)`,
      id, token, requirementId, agentId, (note ?? '').trim() || null, at, at,
    ),
    auditStmt('offers', id, 'insert', agentId, {
      requirement_id: requirementId, items: matches.length,
    }),
  ];

  matches.forEach((m, i) => {
    writes.push(stmt(
      `insert into offer_items (id, offer_id, object_id, match_id, position, created_at)
       values (?, ?, ?, ?, ?, ?)`,
      newId(), id, m.object_id, m.id, i, at,
    ));
  });

  await batch(writes);

  const row = await one<OfferRow>('select * from offers where id = ?', id);
  if (!row) throw new NotFound('КП не сохранилось');
  return row;
}

export type OfferSummary = OfferRow & {
  items: number;
  liked: number;
  rejected: number;
};

/** КП этой заявки — для карточки в кабинете. */
export async function offersOf(requirementId: string): Promise<OfferSummary[]> {
  await requireAgent();

  return all<OfferSummary>(
    `select o.*,
            (select count(*) from offer_items i where i.offer_id = o.id) as items,
            (select count(*) from offer_items i
              where i.offer_id = o.id and i.reaction = 'liked') as liked,
            (select count(*) from offer_items i
              where i.offer_id = o.id and i.reaction = 'rejected') as rejected
       from offers o
      where o.requirement_id = ?
      order by o.created_at desc`,
    requirementId,
  );
}

/** Удалить КП: ссылка перестаёт открываться. Ответы клиента уходят с ней. */
export async function deleteOffer(offerId: string): Promise<void> {
  const agent = await requireAgent();
  const row = await one<OfferRow>('select * from offers where id = ?', offerId);
  if (!row) throw new NotFound('КП не найдено');
  await requireOwnRequirement(row.requirement_id);

  await batch([
    stmt('delete from offers where id = ?', offerId),
    auditStmt('offers', offerId, 'delete', agent.id, { token: row.token }),
  ]);
}

// ---------------------------------------------------------------------------
// Сторона клиента: только токен, никакого входа
// ---------------------------------------------------------------------------

export type OfferItemView = {
  item_id: string;
  reaction: Reaction | null;
  object: CatalogItem;
};

export type OfferView = {
  token: string;
  note: string | null;
  agent_name: string | null;
  created_at: string;
  items: OfferItemView[];
};

/**
 * КП по токену — всё, что видит клиент.
 *
 * Объекты читаются ВИТРИННЫМ запросом (catalogByIds): точного адреса,
 * собственника и комиссии в КП нет и быть не может — ссылку пересылают.
 * Снятые с публикации объекты просто не возвращаются: показывать клиенту
 * то, что уже нельзя снять, значит назначать показ в пустоту.
 */
export async function offerByToken(token: string): Promise<OfferView | null> {
  const clean = (token ?? '').trim();
  if (clean.length < 20) return null;

  const offer = await one<OfferRow & { agent_name: string | null }>(
    `select o.*, a.full_name as agent_name
       from offers o
       left join agents a on a.id = o.created_by_agent_id
      where o.token = ?`,
    clean,
  );
  if (!offer) return null;

  const rows = await all<{ id: string; object_id: string; reaction: string | null }>(
    `select id, object_id, reaction from offer_items
      where offer_id = ? order by position`,
    offer.id,
  );

  const objects = await catalogByIds(rows.map((r) => r.object_id));
  const byId = new Map(objects.map((o) => [o.id, o]));

  const items: OfferItemView[] = [];
  for (const r of rows) {
    const object = byId.get(r.object_id);
    if (!object) continue;
    items.push({
      item_id: r.id,
      reaction: isReaction(r.reaction) ? r.reaction : null,
      object,
    });
  }

  return {
    token: offer.token,
    note: offer.note,
    agent_name: offer.agent_name,
    created_at: offer.created_at,
    items,
  };
}

/**
 * Отметить, что КП открыли.
 *
 * Отдельным вызовом, а не частью чтения: страницу отдаёт кеш, а открытие
 * — событие, и считать его на каждом рендере значило бы считать не то.
 * Ошибка здесь не должна ронять страницу: клиент пришёл смотреть
 * квартиры, а не вести нашу статистику.
 */
export async function markOfferOpened(token: string): Promise<void> {
  const at = now();
  await batch([stmt(
    `update offers set opened_at = coalesce(opened_at, ?),
            opened_count = opened_count + 1, updated_at = ?
      where token = ?`,
    at, at, (token ?? '').trim(),
  )]);
}

/**
 * Ответ клиента по одному объекту.
 *
 * БЕЗ СЕССИИ — и это намеренно: клиент не регистрируется, ключ один,
 * токен. Поэтому ответ ограничен ровно двумя значениями и может менять
 * только строки ЭТОГО КП: подделать чужой подбор, зная свой токен,
 * нельзя — идентификатор строки проверяется вместе с токеном.
 *
 * Ответ едет в подбор ТЕМ ЖЕ батчем: «нравится» — interested, «не
 * подходит» — rejected с причиной от клиента. Иначе в карточке заявки
 * агент видел бы отметку в КП и прежний статус подбора рядом, и не знал
 * бы, какой из них правда.
 *
 * Статус «в сделке» не трогается: инвариант 2 ставит его только сделкой,
 * и щелчок клиента не вправе его отменить.
 */
export async function reactToOffer(
  token: string,
  itemId: string,
  reaction: Reaction | null,
): Promise<void> {
  const clean = (token ?? '').trim();
  if (clean.length < 20) throw new NotFound('КП не найдено');
  if (reaction !== null && !isReaction(reaction)) {
    throw new Invalid('Неизвестный ответ');
  }

  const item = await one<{ id: string; match_id: string | null; offer_id: string }>(
    `select i.id, i.match_id, i.offer_id
       from offer_items i join offers o on o.id = i.offer_id
      where i.id = ? and o.token = ?`,
    itemId, clean,
  );
  if (!item) throw new NotFound('Объект в этом КП не найден');

  const at = now();
  const writes = [
    stmt(
      `update offer_items set reaction = ?, reacted_at = ? where id = ?`,
      reaction, reaction ? at : null, itemId,
    ),
  ];

  if (item.match_id && reaction) {
    writes.push(stmt(
      `update matches
          set status = ?,
              rejection_reason = case when ? = 'rejected'
                then coalesce(rejection_reason, 'клиент отметил в КП: не подходит')
                else rejection_reason end,
              updated_at = ?
        where id = ? and status not in ('in_deal')`,
      reaction === 'liked' ? 'interested' : 'rejected', reaction, at, item.match_id,
    ));
  }

  // Журнал без агента: действие совершил клиент, и приписывать его
  // кому-то из нас нельзя — по этой записи потом объясняют, откуда
  // взялся статус подбора.
  writes.push(auditStmt('offer_items', itemId, 'update', null, {
    reaction, by: 'client', offer_id: item.offer_id,
  }));

  await batch(writes);
}
