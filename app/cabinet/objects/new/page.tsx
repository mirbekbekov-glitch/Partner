import { ObjectForm } from '../ObjectForm';
import { createObject } from '../form-actions';
import { currentAgent } from '@/lib/db/session';
import { getContact, contactPhones } from '@/lib/db/contacts';

export const metadata = { title: 'Новый объект' };

export default async function NewObjectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Свой номер подставляется в форму: агент вписывает его один раз, а
  // дальше видит в каждой карточке уже заполненным.
  const me = await currentAgent();

  /* СОБСТВЕННИК ИЗ РАЗБОРА ЗВОНКА. Агент нажал «Сдать» или «Продать» на
     новом звонке — человек уже заведён, и просить вписать его имя и
     номер заново значит предлагать завести того же человека дважды. */
  const sp = await searchParams;
  const ownerId = typeof sp.owner === 'string' ? sp.owner : null;

  let owner: { name: string; phone: string | null } | null = null;
  if (ownerId) {
    const c = await getContact(ownerId).catch(() => null);
    if (c) {
      const phones = await contactPhones(ownerId).catch(() => []);
      owner = { name: c.name, phone: phones[0]?.phone ?? null };
    }
  }
  return (
    <div className="crm-form-page">
      <h1>Новый объект</h1>
      <p className="sub">
        Объект, собственник и договор заводятся одной операцией: если что-то не
        пройдёт проверку, не создастся ничего.
      </p>
      <div className="card">
        <ObjectForm action={createObject} mode="create" agentPhone={me?.phone ?? null}
                    owner={owner} />
      </div>
    </div>
  );
}
