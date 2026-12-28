import { RequirementForm } from '../RequirementForm';
import { createRequirement } from '../form-actions';
import { objectCard } from '@/lib/db/cabinet';
import { knownClient } from '@/lib/db/contacts';

export const metadata = { title: 'Новая потребность' };

/**
 * Потребность заводится и прямо из карточки объекта — ?object=<id>.
 *
 * Так и бывает в жизни: агент смотрит объявление, по которому позвонили,
 * и записывает, что человеку нужно на самом деле. Проставлять объект
 * руками в этот момент — лишний поиск того, что уже открыто.
 *
 * И из карточки клиента — ?contact=<id>: человек уже в базе, и второй раз
 * с тем же номером его не завести.
 */
export default async function NewRequirementPage(
  { searchParams }: { searchParams: Promise<{ object?: string; contact?: string }> },
) {
  const { object, contact } = await searchParams;
  // Чужой или удалённый id просто не подставляется: форма открывается
  // пустой, а не ошибкой.
  const from = object ? await objectCard(object).catch(() => null) : null;

  const client = contact ? await knownClient(contact).catch(() => null) : null;

  return (
    <div className="crm-form-page">
      <h1>Новая потребность</h1>
      <p className="sub">
        У одного клиента может быть несколько потребностей одновременно — второй
        раз заводить его не нужно.
      </p>
      <RequirementForm action={createRequirement} mode="create" client={client}
        draft={from ? {
          source_object_id: from.id,
          source_object_label: from.address,
        } : undefined} />
    </div>
  );
}
