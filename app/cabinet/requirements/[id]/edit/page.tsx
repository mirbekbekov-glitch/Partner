import { notFound } from 'next/navigation';
import { requirementCard } from '@/lib/db/cabinet';
import { currentAgent } from '@/lib/db/session';
import { maskPhones } from '@/lib/requirement-title';
import { RequirementForm } from '../../RequirementForm';
import { updateRequirement } from '../../form-actions';

export const metadata = { title: 'Редактирование потребности' };

export default async function EditRequirementPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const requirement = await requirementCard(id);
  if (!requirement) notFound();

  /* Форма открывается по ссылке и чужому агенту, хотя сохранить он не
     сможет. Номер в тексте скрываем только ему: тому, кто сохраняет,
     «номер скрыт» записался бы в базу вместо номера. */
  const me = await currentAgent();
  const canSave = me?.id === requirement.agent_id || me?.role === 'admin';
  const text = requirement.requirements_text;
  const draft = !canSave && requirement.client_name === null && text
    ? { ...requirement, requirements_text: maskPhones(text) } : requirement;

  return (
    <div className="crm-form-page">
      <h1>Редактирование потребности</h1>
      <RequirementForm
        action={updateRequirement}
        draft={draft}
        mode="edit"
      />
    </div>
  );
}
