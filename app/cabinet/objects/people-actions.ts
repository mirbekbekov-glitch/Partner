'use server';

import { revalidatePath } from 'next/cache';
import { addObjectContact, type ObjectContactRole } from '@/lib/db/contacts';
import { setObjectNote } from '@/lib/db/objects';
import { attempt } from '@/lib/db/report';

export type AddPersonResult = { error: string | null; done: string | null };

const ROLES: ObjectContactRole[] = ['owner', 'co_owner', 'proxy', 'contact_person'];

/**
 * Добавить человека к объекту с его карточки.
 *
 * Роль сверяется здесь, а не только в разметке: форму можно отправить
 * мимо страницы. Остальное — номер, дубли, инвариант 4, право на
 * объект — проверяет addObjectContact.
 */
export async function addObjectPerson(formData: FormData): Promise<AddPersonResult> {
  const objectId = String(formData.get('object_id') ?? '');
  const role = String(formData.get('role') ?? 'owner') as ObjectContactRole;
  if (!ROLES.includes(role)) return { error: 'Неизвестная роль', done: null };

  let created = false;
  const error = await attempt(async () => {
    const r = await addObjectContact(objectId, {
      name: String(formData.get('name') ?? ''),
      phone: String(formData.get('phone') ?? ''),
      role,
    });
    created = r.created;
  });

  revalidatePath(`/cabinet/objects/${objectId}`);
  revalidatePath('/cabinet/funnels');
  revalidatePath('/cabinet/objects');

  if (error) return { error, done: null };
  return {
    error: null,
    done: created
      ? 'Контакт заведён и привязан к объекту'
      : 'Такой номер уже был в базе — этот контакт привязан к объекту',
  };
}

/**
 * Записка для своих — сохранение с карточки.
 *
 * Лежит рядом с людьми объекта, а не в правке объекта: форма правки
 * перезагружает карточку целиком, а записку дописывают на ходу, между
 * звонками.
 */
export async function saveObjectNote(formData: FormData): Promise<AddPersonResult> {
  const objectId = String(formData.get('object_id') ?? '');

  const error = await attempt(async () => {
    await setObjectNote(objectId, String(formData.get('private_note') ?? ''));
  });

  revalidatePath(`/cabinet/objects/${objectId}`);

  if (error) return { error, done: null };
  return { error: null, done: 'Записка сохранена' };
}
