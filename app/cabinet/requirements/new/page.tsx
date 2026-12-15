import { RequirementForm } from '../RequirementForm';
import { createRequirement } from '../form-actions';
import { objectCard } from '@/lib/db/cabinet';

export const metadata = { title: 'Новая потребность' };

/**
 * Потребность заводится и прямо из карточки объекта — ?object=<id>.
 *
 * Так и бывает в жизни: агент смотрит объявление, по которому позвонили,
 * и записывает, что человеку нужно на самом деле. Проставлять объект
 * руками в этот момент — лишний поиск того, что уже открыто.
 */
export default async function NewRequirementPage(
  { searchParams }: { searchParams: Promise<{ object?: string }> },
) {
  const { object } = await searchParams;
  // Чужой или удалённый id просто не подставляется: форма открывается
  // пустой, а не ошибкой.
  const from = object ? await objectCard(object).catch(() => null) : null;

  return (
    <div className="crm-form-page">
      <h1>Новая потребность</h1>
      <p className="sub">
        У одного клиента может быть несколько потребностей одновременно — второй
        раз заводить его не нужно.
      </p>
      <div className="card">
        <RequirementForm action={createRequirement} mode="create"
          draft={from ? {
            source_object_id: from.id,
            source_object_label: from.address,
          } : undefined} />
      </div>
    </div>
  );
}
