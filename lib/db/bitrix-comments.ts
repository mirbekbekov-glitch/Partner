import 'server-only';
import { all, batch, newId, now, stmt } from './sql';
import { requireAdmin } from './session';
import type { AliasDecision, MatchRequirement, NamedAgent } from '../bitrix-match';

/**
 * Перенос комментариев из ленты Битрикса в ленту заявки.
 *
 * Сцепка сделки с заявкой живёт отдельно, в lib/bitrix-match.ts: это
 * правило, а не запись в базу. Здесь — только две стороны базы: отдать
 * заявки для сцепки и положить то, что сцеплено.
 *
 * Перенос admin-only. Комментарий из Битрикса — рабочее знание
 * агентства, и попадает в ленту общим (is_shared = 1): ровно так же эти
 * записи читались в Битриксе всеми, кто открывал сделку.
 */

/**
 * Сколько значений влезает в один запрос со списком.
 *
 * D1 не берёт больше сотни привязанных значений в одном запросе, и
 * узнаёшь об этом только на настоящем объёме: «too many SQL variables».
 * Сверка по воронке предложения спрашивает тысячи номеров разом — на
 * двух сотнях она и упала.
 */
const PER_QUERY = 50;

/** Заявки, пришедшие переносом: у остальных сцеплять нечего. */
export async function requirementsForMatch(): Promise<MatchRequirement[]> {
  await requireAdmin();
  return all<MatchRequirement>(
    `select id, requirements_text, origin_at
       from requirements
      where origin_at is not null
        and requirements_text is not null`,
  );
}

/** Автор и владелец заявки — чтобы запись ленты не осталась ничьей. */
export async function requirementOwners(): Promise<Map<string, string>> {
  await requireAdmin();
  const rows = await all<{ id: string; agent_id: string }>(
    'select id, agent_id from requirements',
  );
  return new Map(rows.map((r) => [r.id, r.agent_id]));
}

/** Наши агенты для сведения с сотрудниками портала. Правило — в bitrix-match. */
export async function agentsForMatch(): Promise<NamedAgent[]> {
  await requireAdmin();
  return all<NamedAgent>('select id, full_name from agents');
}

/**
 * Имена, про которые человек сказал, что это один и тот же агент.
 *
 * Правило сцепки имён сводит отчество и порядок слов, но не разное
 * написание. Здесь лежат решения, принятые руками, — они старше правила.
 */
export async function agentAliases(): Promise<Map<string, AliasDecision>> {
  await requireAdmin();
  const rows = await all<{ name_key: string; agent_id: string; kind: string; signed: number | null }>(
    'select name_key, agent_id, kind, signed from agent_aliases',
  );
  return new Map(rows.map((r) => [r.name_key, {
    agentId: r.agent_id,
    kind: r.kind === 'handover' ? 'handover' as const : 'same_person' as const,
    // Пустое значение — строка от прежней редакции: род решал за подпись.
    signed: r.signed === null ? r.kind === 'handover' : r.signed === 1,
  }]));
}

/**
 * Наши контакты по нормализованным номерам.
 *
 * Сторона предложения цепляется к собственнику по телефону: заявок её
 * сделкам не отвечает. Список номеров приходит из Битрикса, поэтому
 * спрашиваем ровно их, а не всю книгу.
 */
export async function contactsByPhone(phones: string[]): Promise<Map<string, string[]>> {
  await requireAdmin();
  const found = new Map<string, string[]>();

  for (let i = 0; i < phones.length; i += PER_QUERY) {
    const slice = phones.slice(i, i + PER_QUERY);
    const holes = slice.map(() => '?').join(',');
    const rows = await all<{ phone_normalized: string; contact_id: string }>(
      `select distinct phone_normalized, contact_id
         from contact_phones where phone_normalized in (${holes})`,
      ...slice,
    );
    for (const r of rows) {
      const list = found.get(r.phone_normalized);
      if (list) { if (!list.includes(r.contact_id)) list.push(r.contact_id); }
      else found.set(r.phone_normalized, [r.contact_id]);
    }
  }
  return found;
}

/** Кто ведёт контакт: запись ленты не может остаться ничьей. */
export async function contactOwners(ids: string[]): Promise<Map<string, string>> {
  await requireAdmin();
  const found = new Map<string, string>();

  for (let i = 0; i < ids.length; i += PER_QUERY) {
    const slice = ids.slice(i, i + PER_QUERY);
    const holes = slice.map(() => '?').join(',');
    const rows = await all<{ id: string; owner_agent_id: string }>(
      `select id, owner_agent_id from contacts where id in (${holes})`,
      ...slice,
    );
    for (const r of rows) found.set(r.id, r.owner_agent_id);
  }
  return found;
}

export type ImportedComment = {
  /** Идентификатор комментария в Битриксе: защита от повторного прогона. */
  externalId: string;
  /** Куда цепляем: заявка на стороне спроса, собственник на стороне предложения. */
  entityType: 'requirement' | 'contact';
  entityId: string;
  agentId: string;
  body: string;
  createdAt: string;
};

/**
 * Положить перенесённые комментарии.
 *
 * Защита от двойной записи — уникальный external_id, а не проверка
 * «есть ли уже»: прогон может идти частями и повторяться, и полагаться
 * на то, что никто не нажал кнопку дважды, здесь нельзя.
 *
 * Повторный прогон ПЕРЕПИСЫВАЕТ перенесённое, а не пропускает. Запись с
 * external_id — зеркало ленты Битрикса, и хозяин у неё там: если разбор
 * текста или сопоставление автора стали точнее, заявка должна получить
 * исправленное, а не остаться с первой попыткой навсегда. Своих записей
 * это не касается — у них external_id пуст, и под условие они не
 * подходят.
 *
 * Условие `where external_id is not null` в `on conflict` повторяет
 * условие указателя, и это обязательно: указатель частичный, а SQLite
 * сопоставляет цель с указателем целиком. Без него запрос не выполняется
 * вовсе — «ON CONFLICT clause does not match any PRIMARY KEY or UNIQUE
 * constraint». Проверено: набор роняет этот запрос без условия.
 */
export async function saveComments(rows: ImportedComment[]): Promise<number> {
  await requireAdmin();
  if (rows.length === 0) return 0;

  let written = 0;
  for (let i = 0; i < rows.length; i += PER_QUERY) {
    const slice = rows.slice(i, i + PER_QUERY);

    // Сколько записей НОВЫХ, батч не отвечает: он не возвращает, что
    // легло, а что переписалось. Спрашиваем заранее.
    const holes = slice.map(() => '?').join(',');
    const known = await all<{ external_id: string }>(
      `select external_id from activities where external_id in (${holes})`,
      ...slice.map((r) => r.externalId),
    );
    const seen = new Set(known.map((r) => r.external_id));
    written += slice.filter((r) => !seen.has(r.externalId)).length;

    await batch(slice.map((r) => stmt(
      `insert into activities (id, kind, entity_type, entity_id, agent_id, body,
                               due_at, done, is_shared, external_id, created_at, updated_at)
       values (?, 'note', ?, ?, ?, ?, null, 0, 1, ?, ?, ?)
       on conflict (external_id) where external_id is not null
         do update set body = excluded.body,
                       agent_id = excluded.agent_id,
                       updated_at = excluded.updated_at`,
      newId(), r.entityType, r.entityId, r.agentId, r.body, r.externalId, r.createdAt, now(),
    )));
  }
  return written;
}
