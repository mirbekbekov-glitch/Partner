import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  activityFeed, contactCard, contactObjects, contactPhoneList, duplicatesOf,
  linkableObjects, requirementList,
} from '@/lib/db/cabinet';
import { approvedColleagues } from '@/lib/db/agents';
import { money } from '@/lib/list-params';
import { Activities, type ActivityRow } from '../../Activities';
import { TransferForm, type Colleague } from '../../TransferForm';
import { transferContact } from '../../transfer-actions';
import { ContactForm, type ContactDraft } from '../ContactForm';
import { ROLE_RU } from '@/lib/contact-roles';
import { Phones } from '../Phones';
import { Calls } from '../../Calls';
import { CALLS_SHOWN, contactCalls } from '@/lib/db/calls';
import { MergeForm } from '../MergeForm';
import { Ownerships, type OwnershipRow, type LinkableObject } from '../Ownerships';
import { offersOfContact } from '@/lib/db/owner-offers';
import { offerOutcomeTitle, offerOutcomeTone, offerReason } from '@/lib/offer-labels';
import { whenDate } from '@/lib/when';
import { updateContact } from '../actions';

export const metadata = { title: 'Контакт' };

const REQ_STATUS_RU: Record<string, string> = {
  new: 'новая', qualified: 'квалифицирована', in_showings: 'в показах',
  in_deal: 'в сделке', closed: 'закрыта', lost: 'отвал',
};

export default async function ContactCard({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const contact = await contactCard(id);
  if (!contact) notFound();

  const [phones, objects, requirements, activities, colleagues, duplicates, linkable, calls,
         offers] =
    await Promise.all([
      contactPhoneList(id),
      contactObjects(id),
      // Все потребности этого клиента, а не одна страница: карточка
      // показывает их целиком.
      // По самому клиенту: отбор по имени из двухсот последних смешивал
      // тёзок и терял старые потребности.
      requirementList({ contactId: id, perPage: 200 }).then((p) => p.rows),
      activityFeed('contact', id),
      approvedColleagues(),
      // Кандидаты в дубликаты — только среди своих записей: объединять
      // можно лишь обе свои, иначе объединение становится способом забрать
      // чужого клиента.
      duplicatesOf(id),
      linkableObjects(),
      // Звонки ищутся по номерам контакта, поэтому идут тем же запросом
      // параллельно: от phones они не зависят.
      contactCalls(id, CALLS_SHOWN + 1),
      // Что нам предлагал этот собственник и чем кончилось. Запрос свой,
      // а не внутри contactObjects: предложение — не объект, объекта у
      // него может не быть вовсе.
      offersOfContact(id),
    ]);



  const c = contact;

  // Править контакт может тот, кто его привёл, и админ. Признак mine сюда
  // приходит из представления; админ правит и чужие, поэтому форму
  // показываем, если правка вообще прошла бы — ошибку покажет база.
  const canEdit = c.mine;

  return (
    <>
      <h1>{c.name}</h1>
      <p className="sub">
        {c.kind === 'company' ? 'Компания' : 'Человек'}
        {(c.roles ?? []).length > 0
          ? ` · ${(c.roles ?? []).map((r) => ROLE_RU[r] ?? r).join(', ')}`
          : ' · роль не указана'}
        {!c.mine ? ` · привёл ${c.owner_name}` : ''}
      </p>

      {c.note ? <div className="card"><p style={{ margin: 0 }}>{c.note}</p></div> : null}

      <Phones
        contactId={c.id}
        phones={phones}
        canEdit={canEdit}
      />

      <Ownerships
        contactId={c.id}
        rows={(objects ?? []) as OwnershipRow[]}
        linkable={(linkable ?? []) as LinkableObject[]}
        canEdit={canEdit}
      />

      {/* ЧТО УЖЕ БЫЛО ПО ОБЪЕКТАМ ЭТОГО СОБСТВЕННИКА.
          Главное, ради чего история переносилась: агент берётся за
          объект и видит, что по нему два года назад уже работали и чем
          это кончилось. Раньше этого не было видно нигде, и на второй
          круг заходили вслепую. */}
      {offers.length > 0 ? (
        <>
          <h2>Предложения собственника ({offers.length})</h2>
          <div className="card stack">
            {offers.map((o) => (
              <div className="row" key={o.id}>
                <span className="tbl-main">{o.title}</span>
                <span className="tag" data-tone={offerOutcomeTone(o.outcome)}>
                  {offerOutcomeTitle(o.outcome, o.deal_type)}
                </span>
                {/* Причина названа своими словами Битрикса: «СЛИШКОМ
                    ДОРОГО» и «ВЫБРАЛИ ДРУГИХ» — разные разговоры, и
                    агенту перед звонком важны именно они. У остальных
                    исходов она лишь пересказывает метку рядом. */}
                {offerReason(o.outcome, o.closed_reason)
                  ? <span className="key">{o.closed_reason}</span> : null}
                <span className="key">
                  {o.agent_name ?? '—'}
                  {o.origin_at ? ` · ${whenDate(o.origin_at)}` : ''}
                </span>
              </div>
            ))}
          </div>
        </>
      ) : null}

      <h2>Потребности ({(requirements ?? []).length})</h2>
      {(requirements ?? []).length === 0 ? (
        <p className="empty">
          Потребностей нет.{' '}
          <Link href={`/cabinet/requirements/new?contact=${id}`}>завести потребность →</Link>
        </p>
      ) : (
        <>
          {(requirements ?? []).map((r) => (
            <div className="card" key={r.id}>
              <div className="row">
                <Link href={`/cabinet/requirements/${r.id}`}>
                  <strong>
                    {money(r.budget_min, r.budget_currency)} – {money(r.budget_max, r.budget_currency)}
                  </strong>
                </Link>
                <span className="tag">{REQ_STATUS_RU[r.status] ?? r.status}</span>
                <span className="key">{r.deal_type === 'sale' ? 'покупка' : 'аренда'}</span>
                <span className="key">подборов {r.matches_count}</span>
              </div>
            </div>
          ))}
          {/* У одного человека их может быть несколько одновременно —
              это прямо в модели, поэтому ссылка стоит и когда они уже есть. */}
          <p className="key">
            <Link href={`/cabinet/requirements/new?contact=${id}`}>добавить ещё потребность →</Link>
          </p>
        </>
      )}

      <Activities
        entityType="contact"
        entityId={c.id}
        rows={(activities ?? []) as ActivityRow[]}
        colleagues={(colleagues ?? []) as Colleague[]}
      />

      <Calls rows={(calls ?? []).slice(0, CALLS_SHOWN)}
             more={(calls ?? []).length > CALLS_SHOWN} />

      {canEdit ? (
        <>
          <h2>Редактирование</h2>
          <div className="card">
            <ContactForm action={updateContact} draft={c as ContactDraft} mode="edit" />
          </div>

          <h2>Объединить дубликат</h2>
          <MergeForm
            keepId={c.id}
            keepName={c.name}
            candidates={duplicates}
          />

          <h2>Передача</h2>
          <TransferForm
            action={transferContact}
            idField="contact_id"
            idValue={c.id}
            colleagues={(colleagues ?? []) as Colleague[]}
            what="клиента"
            warning="Клиент перейдёт коллеге целиком: контакт, все его открытые потребности и подборы по ним — вместе с долей closing-агента в комиссии. Телефон вы больше видеть не будете."
          />
        </>
      ) : (
        <p className="key">
          Редактировать и передать может тот, кто привёл контакт, и администратор.
        </p>
      )}
    </>
  );
}
