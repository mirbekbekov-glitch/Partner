import 'server-only';
import { all, batch, now, one, stmt } from './sql';
import { auditStmt } from './audit';
import { isAdmin, requireAgent } from './session';
import { contactVisible } from './visibility';
import { createContact, findContactByPhone, getContact } from './contacts';
import { Conflict, Forbidden, Invalid, NotFound } from './errors';

/**
 * Ещё люди заявки, кроме главного клиента.
 *
 * Связь ничего не открывает: имя и телефон каждого видит тот, кому его
 * открывает инвариант 4. Заявку видят все агенты, и привязка, дающая
 * доступ, раздала бы телефоны клиентов всей базе.
 */
export type RequirementPerson = {
  /** null — человек есть, но смотрящему он закрыт. */
  contact_id: string | null;
  name: string | null;
  role: string | null;
  phone: string | null;
  telegram: string | null;
  /** Кто ведёт контакт: к нему идти за закрытым номером. */
  owner_name: string | null;
};

export async function requirementPeople(requirementId: string): Promise<RequirementPerson[]> {
  const me = await requireAgent();
  const visible = contactVisible('c', me.id, me.role === 'admin');
  const rows = await all<Omit<RequirementPerson, 'contact_id'> & { id: string; ok: number }>(
    `select c.id, rc.role, ag.full_name as owner_name,
            case when ${visible.sql} then 1 else 0 end as ok,
            c.name, c.telegram,
            (select cp.phone from contact_phones cp where cp.contact_id = c.id
              order by cp.is_primary desc, cp.created_at limit 1) as phone
       from requirement_contacts rc
       join contacts c on c.id = rc.contact_id
       left join agents ag on ag.id = c.owner_agent_id
      where rc.requirement_id = ?2
      order by rc.created_at`,
    me.id, requirementId,
  );
  return rows.map(({ id, ok, ...r }) => (ok === 1
    ? { ...r, contact_id: id }
    : { ...r, contact_id: null, name: null, phone: null, telegram: null }));
}

type Lead = { id: string; contact_id: string; agent_id: string };

async function ownRequirement(id: string): Promise<{ me: string; req: Lead }> {
  const me = await requireAgent();
  const req = await one<Lead>('select id, contact_id, agent_id from requirements where id = ?', id);
  if (!req) throw new NotFound('Заявка не найдена');
  if (req.agent_id !== me.id && !(await isAdmin())) {
    throw new Forbidden('Менять контакты заявки может тот, кто её ведёт, или админ');
  }
  return { me: me.id, req };
}

/**
 * Добавить человека к заявке.
 *
 * Номер сначала ищется: «один человек — одна запись». Чужой закрытый не
 * привязывается, агент узнаёт, у кого он. Новый контакт записывается на
 * того, кто ведёт заявку, а не на добавившего: иначе номер, внесённый
 * админом, самому агенту был бы закрыт.
 */
export async function addRequirementContact(
  requirementId: string,
  input: { name: string; phone?: string | null; role?: string | null },
): Promise<{ contact_id: string; created: boolean; name: string; closed_to_agent: boolean }> {
  const { me, req } = await ownRequirement(requirementId);
  const name = input.name.trim().slice(0, 120);
  const phone = (input.phone ?? '').trim();
  const role = (input.role ?? '').trim().slice(0, 60) || null;

  if (phone && phone.replace(/\D/g, '').length < 6) {
    throw new Invalid('Проверьте телефон: в нём не хватает цифр');
  }

  const found = phone ? await findContactByPhone(phone) : null;
  if (found?.found) {
    if (!found.visible || !found.contact_id) {
      throw new Conflict(
        `Номер уже записан у коллеги${found.owner_name ? `: ${found.owner_name}` : ''}. `
        + 'Попросите его передать вам этот контакт.',
      );
    }
    if (found.contact_id === req.contact_id) {
      throw new Conflict('Это номер самого клиента, он в заявке уже есть');
    }
    await link(req.id, found.contact_id, role, me);
    const row = await one<{ owner: string }>(
      'select owner_agent_id as owner from contacts where id = ?', found.contact_id,
    );
    return {
      contact_id: found.contact_id, created: false, name: found.name ?? '',
      closed_to_agent: row?.owner !== req.agent_id,
    };
  }

  if (!name) throw new Invalid('Укажите имя');
  const client = await getContact(req.contact_id);
  const contact = await createContact({
    name,
    phone: phone || null,
    // Люди одной заявки почти всегда из одной фирмы.
    company: client?.kind === 'company' ? client.name : client?.company,
    source: 'добавлен в заявку',
  }, req.agent_id);
  await link(req.id, contact.id, role, me);
  return { contact_id: contact.id, created: true, name: contact.name, closed_to_agent: false };
}

async function link(requirementId: string, contactId: string, role: string | null, me: string) {
  await batch([
    // Повторное добавление — это правка роли, а не ошибка.
    stmt(
      `insert into requirement_contacts (requirement_id, contact_id, role, created_at, created_by_agent_id)
       values (?, ?, ?, ?, ?)
       on conflict (requirement_id, contact_id) do update set role = coalesce(excluded.role, role)`,
      requirementId, contactId, role, now(), me,
    ),
    auditStmt('requirements', requirementId, 'update', me,
      { contact: { from: null, to: contactId }, role }),
  ]);
}

/** Убрать человека из заявки. Сам контакт остаётся в базе. */
export async function removeRequirementContact(
  requirementId: string, contactId: string,
): Promise<void> {
  const { me, req } = await ownRequirement(requirementId);
  await batch([
    stmt('delete from requirement_contacts where requirement_id = ? and contact_id = ?',
      req.id, contactId),
    auditStmt('requirements', req.id, 'update', me, { contact: { from: contactId, to: null } }),
  ]);
}
