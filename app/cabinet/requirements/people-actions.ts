'use server';

import { revalidatePath } from 'next/cache';
import { addRequirementContact, removeRequirementContact } from '@/lib/db/requirement-people';
import { attempt } from '@/lib/db/report';

export type PeopleResult = { error: string | null; done: string | null };

export async function addPerson(formData: FormData): Promise<PeopleResult> {
  const id = String(formData.get('requirement_id') ?? '');
  let done = '';
  const error = await attempt(async () => {
    const r = await addRequirementContact(id, {
      name: String(formData.get('name') ?? ''),
      phone: String(formData.get('phone') ?? ''),
      role: String(formData.get('role') ?? ''),
    });
    done = r.created ? `Контакт добавлен: ${r.name}`
      : `Такой номер уже был в базе, в заявку добавлен «${r.name}»`;
    // Такое бывает, только когда добавляет админ: он видит всех.
    if (r.closed_to_agent) done += '. Ведёт его другой агент, поэтому тому, у кого заявка, телефон может быть закрыт';
  });
  if (!error) revalidatePath(`/cabinet/requirements/${id}`);
  return { error, done: error ? null : done };
}

export async function removePerson(requirementId: string, contactId: string): Promise<PeopleResult> {
  const error = await attempt(() => removeRequirementContact(String(requirementId), String(contactId)));
  if (!error) revalidatePath(`/cabinet/requirements/${requirementId}`);
  return { error, done: error ? null : 'Контакт убран из заявки' };
}
