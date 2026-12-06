import 'server-only';
import { all, batch, newId, now, stmt, toJson } from './sql';
import { auditStmt } from './audit';
import { canonicalPhone, searchText } from './normalize';
import { ownerNote, type OwnerDraft } from '../owner-import';

export type ImportOutcome = {
  created: number;
  alreadyKnown: number;
  samples: { name: string; phone: string; objects: number }[];
};

/**
 * Запись справочника собственников.
 *
 * Владельцем ставится администратор: инвариант 4 отдаёт телефон тому,
 * кто ведёт контакт, а перенесённые записи не вёл никто. Админ видит их
 * все и может передать коллеге обычным переносом контакта — так право
 * появляется у того, кто начал работать, а не раздаётся заранее.
 *
 * Дедупликация по нормализованному телефону, и это не перестраховка:
 * на contact_phones стоит уникальный индекс, и без проверки первый же
 * повтор уронил бы всю пачку.
 *
 * Пишет пачками: D1 ограничивает размер одного batch, а 1 500 контактов
 * одним заходом в него не влезают.
 */
export async function importOwners(
  owners: OwnerDraft[],
  adminAgentId: string,
  source: string,
): Promise<ImportOutcome> {
  const known = new Set(
    (await all<{ phone_normalized: string }>(
      `select phone_normalized from contact_phones where phone_normalized <> ''`,
    )).map((r) => r.phone_normalized),
  );

  const fresh = owners.filter((o) => !o.phone || !known.has(o.phone));
  const alreadyKnown = owners.length - fresh.length;

  let created = 0;
  for (let i = 0; i < fresh.length; i += 40) {
    const slice = fresh.slice(i, i + 40);
    const writes = [];
    for (const owner of slice) {
      const id = newId();
      const at = now();
      writes.push(stmt(
        `insert into contacts (id, kind, name, telegram, source, owner_agent_id,
                               roles, note, search_text, created_at, updated_at)
         values (?, 'person', ?, null, ?, ?, ?, ?, ?, ?, ?)`,
        id, owner.name, source, adminAgentId,
        toJson(['owner']), ownerNote(owner.titles),
        searchText(owner.name), at, at,
      ));
      writes.push(auditStmt('contacts', id, 'insert', adminAgentId, {
        name: owner.name, source,
      }));
      if (owner.phone) {
        writes.push(stmt(
          `insert into contact_phones (id, contact_id, phone, phone_normalized,
                                       is_primary, created_at)
           values (?, ?, ?, ?, 1, ?)`,
          newId(), id, canonicalPhone(owner.phone), owner.phone, at,
        ));
      }
      created++;
    }
    await batch(writes);
  }

  return {
    created,
    alreadyKnown,
    samples: fresh.slice(0, 5).map((o) => ({
      name: o.name, phone: o.phone, objects: o.titles.length,
    })),
  };
}

/** Администратор, на которого записывается перенос. */
export async function adminAgentId(): Promise<string | null> {
  const rows = await all<{ id: string }>(
    `select id from agents where role = 'admin' and status = 'approved'
      order by created_at limit 1`,
  );
  return rows[0]?.id ?? null;
}
