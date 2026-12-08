import 'server-only';
import { env } from 'cloudflare:workers';
import { all, batch, newId, now, one, stmt } from './sql';
import { auditStmt } from './audit';
import { isAdmin, requireAgent } from './session';
import { sniff } from './photos';
import { Forbidden, Invalid, NotFound } from './errors';

/**
 * Доказательства договорённости — снимки переписок.
 *
 * Решение владельца, 07.12.2026. Клиент или собственник пишет «да,
 * работаем», и до сих пор это жило в личном WhatsApp агента: уходит агент
 * — уходит доказательство, а спор «мы так не договаривались» разрешать
 * нечем.
 *
 * ЗАКРЫТЫ ПО СУЩЕСТВУ. Снимки объектов лежат в том же ведре и отдаются
 * всем — они в объявлении. Эти никому, кроме агентства: это переписка с
 * человеком, в ней его имя, его телефон и его слова. Поэтому у них свой
 * маршрут отдачи со своей проверкой прав, и ключ сам по себе ничего не
 * открывает.
 *
 * Правило видимости — то же, что у точного адреса и телефона
 * собственника: тот, кто ведёт запись, его коллеги по ПОДТВЕРЖДЁННОМУ
 * агентству и админ. Одно правило на три вида рабочего знания: иначе
 * агентство объясняет новичку три разных.
 */

const MAX_BYTES = 10 * 1024 * 1024;

/** Сколько снимков на одну запись. Переписка — не фотоальбом. */
export const MAX_PER_ENTITY = 12;

export type ProofEntity = 'object' | 'requirement' | 'activity';

export const isProofEntity = (v: unknown): v is ProofEntity =>
  v === 'object' || v === 'requirement' || v === 'activity';

export type ProofRow = {
  id: string;
  entity_type: ProofEntity;
  entity_id: string;
  storage_key: string;
  mime: string;
  size_bytes: number;
  note: string | null;
  uploaded_by_agent_id: string;
  created_at: string;
};

export type ProofView = ProofRow & { uploaded_by_name: string | null };

function bucket(): R2Bucket {
  const binding = (env as unknown as { PHOTOS?: R2Bucket }).PHOTOS;
  if (!binding) throw new Error('Нет привязки R2 «PHOTOS».');
  return binding;
}

/**
 * Кто ведёт запись.
 *
 * У объекта это listing-агент действующего договора, а пока договора нет
 * — тот, кто объект завёл: та же формула, что показывает строка «Ведёт» в
 * карточке. У заявки — её агент.
 */
async function keeperOf(
  entityType: ProofEntity,
  entityId: string,
): Promise<string | null> {
  if (entityType === 'activity') {
    const row = await one<{ agent_id: string | null }>(
      'select agent_id from activities where id = ?', entityId,
    );
    if (!row) throw new NotFound('Запись не найдена');
    return row.agent_id;
  }

  if (entityType === 'requirement') {
    const row = await one<{ agent_id: string | null }>(
      'select agent_id from requirements where id = ?', entityId,
    );
    if (!row) throw new NotFound('Заявка не найдена');
    return row.agent_id;
  }

  const row = await one<{ keeper: string | null }>(
    `select coalesce(
              (select m.listing_agent_id from mandates m
                where m.object_id = o.id and m.status = 'active' limit 1),
              o.created_by_agent_id) as keeper
       from objects o where o.id = ?`,
    entityId,
  );
  if (!row) throw new NotFound('Объект не найден');
  return row.keeper;
}

/** Видит ли смотрящий доказательства этой записи. */
export async function canSeeProofs(
  entityType: ProofEntity,
  entityId: string,
): Promise<boolean> {
  const me = await requireAgent();
  if (me.role === 'admin') return true;

  // Вложение видно ровно тому, кому видна сама запись: личная заметка не
  // должна выдавать свой файл коллеге, которому не видна и строка.
  if (entityType === 'activity') {
    const row = await one<{ agent_id: string | null; is_shared: number }>(
      'select agent_id, is_shared from activities where id = ?', entityId,
    );
    if (!row) throw new NotFound('Запись не найдена');
    if (row.agent_id === me.id) return true;
    if (row.is_shared !== 1) return false;
  }

  const keeper = await keeperOf(entityType, entityId);
  if (!keeper) return false;
  if (keeper === me.id) return true;

  // Агентство — только подтверждённое и у ОБОИХ: заявить его агент может
  // сам, и без подтверждения админом оно не открывает ничего.
  if (me.organization_id === null || me.org_confirmed !== 1) return false;

  const colleague = await one<{ ok: number }>(
    `select 1 as ok from agents
      where id = ? and organization_id = ? and org_confirmed = 1`,
    keeper, me.organization_id,
  );
  return colleague !== null;
}

async function requireSight(entityType: ProofEntity, entityId: string): Promise<void> {
  if (!(await canSeeProofs(entityType, entityId))) {
    throw new Forbidden(
      'Переписки видит тот, кто ведёт запись, его коллеги по агентству и админ',
    );
  }
}

/** Доказательства записи — для её карточки. */
export async function proofsOf(
  entityType: ProofEntity,
  entityId: string,
): Promise<ProofView[]> {
  await requireSight(entityType, entityId);

  return all<ProofView>(
    `select p.*, a.full_name as uploaded_by_name
       from proofs p
       left join agents a on a.id = p.uploaded_by_agent_id
      where p.entity_type = ? and p.entity_id = ?
      order by p.created_at desc`,
    entityType, entityId,
  );
}

/**
 * Загрузить снимок переписки.
 *
 * Загружает тот же, кто видит: коллега по агентству подхватывает чужого
 * клиента и приносит свою переписку с ним. Удалять при этом может только
 * админ — доказательство не должен стирать тот, кому оно невыгодно.
 *
 * Тип определяется по СОДЕРЖИМОМУ, как у снимков объектов: заголовок от
 * браузера подделывается, а маршрут отдачи ставит наш тип в ответ.
 */
export async function putProof(
  entityType: ProofEntity,
  entityId: string,
  file: Blob,
  note?: string | null,
): Promise<ProofRow> {
  const me = await requireAgent();
  await requireSight(entityType, entityId);

  if (file.size === 0) throw new Invalid('Пустой файл');
  if (file.size > MAX_BYTES) {
    throw new Invalid(`Снимок больше ${Math.round(MAX_BYTES / 1024 / 1024)} МБ`);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniff(bytes);
  if (!kind) {
    throw new Invalid('Это не похоже на снимок: принимаются JPEG, PNG, WebP и AVIF');
  }

  const existing = await proofsOf(entityType, entityId);
  if (existing.length >= MAX_PER_ENTITY) {
    throw new Invalid(`Больше ${MAX_PER_ENTITY} переписок на одну запись не нужно`);
  }

  const id = newId();
  const key = `proofs/${entityType}/${entityId}/${id}.${kind.ext}`;

  await bucket().put(key, bytes, {
    httpMetadata: {
      contentType: kind.type,
      // Закрытое: ни браузеру, ни посреднику кешировать нечего.
      cacheControl: 'private, no-store',
    },
  });

  const at = now();
  await batch([
    stmt(
      `insert into proofs (id, entity_type, entity_id, storage_key, mime,
                           size_bytes, note, uploaded_by_agent_id, created_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, entityType, entityId, key, kind.type, file.size,
      (note ?? '').trim() || null, me.id, at,
    ),
    auditStmt('proofs', id, 'insert', me.id, {
      entity_type: entityType, entity_id: entityId, size: file.size,
    }),
  ]);

  const row = await one<ProofRow>('select * from proofs where id = ?', id);
  if (!row) throw new NotFound('Снимок не сохранился');
  return row;
}

/**
 * Отдать снимок — для маршрута /proofs/<id>.
 *
 * По идентификатору записи, а не по ключу в ведре: ключ не должен быть
 * пропуском. Права проверяются здесь, на каждом обращении, потому что
 * ссылку на снимок перешлют так же легко, как любую другую.
 */
export async function readProof(id: string): Promise<{
  body: ReadableStream; type: string; size: number;
} | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;

  const row = await one<ProofRow>('select * from proofs where id = ?', id);
  if (!row) return null;

  if (!isProofEntity(row.entity_type)) return null;
  if (!(await canSeeProofs(row.entity_type, row.entity_id))) {
    throw new Forbidden('Эта переписка не для вас');
  }

  const object = await bucket().get(row.storage_key);
  if (!object) return null;

  return { body: object.body, type: row.mime, size: object.size };
}

/**
 * Удалить вложение — тот, кто его загрузил, или админ.
 *
 * Решение владельца, 08.12.2026: вложения стали частью записи ленты, а
 * свою запись человек правит сам. Накануне правило было строже — удалял
 * только админ, чтобы доказательство не стёр тот, кому оно невыгодно, —
 * и эта забота никуда не делась: в журнале остаётся, кто и что удалил,
 * вместе с подписью файла.
 */
export async function deleteProof(id: string): Promise<void> {
  const me = await requireAgent();

  const row = await one<ProofRow>('select * from proofs where id = ?', id);
  if (!row) throw new NotFound('Снимок не найден');

  if (row.uploaded_by_agent_id !== me.id && !(await isAdmin())) {
    throw new Forbidden('Удалить вложение может тот, кто его загрузил, или админ');
  }

  await bucket().delete(row.storage_key);
  await batch([
    stmt('delete from proofs where id = ?', id),
    auditStmt('proofs', id, 'delete', me.id, {
      entity_type: row.entity_type, entity_id: row.entity_id, note: row.note,
    }),
  ]);
}

/** Сколько доказательств у записи — для подписи на карточке. */
export async function proofCount(
  entityType: ProofEntity,
  entityId: string,
): Promise<number> {
  if (!(await isAdmin()) && !(await canSeeProofs(entityType, entityId))) return 0;
  const row = await one<{ n: number }>(
    'select count(*) as n from proofs where entity_type = ? and entity_id = ?',
    entityType, entityId,
  );
  return row?.n ?? 0;
}
