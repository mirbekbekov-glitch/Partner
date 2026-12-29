import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  activityFeed, contactCard, contactObjects, contactPhoneList, duplicatesOf,
  linkableObjects, requirementList,
} from '@/lib/db/cabinet';
import { approvedColleagues } from '@/lib/db/agents';
import { money } from '@/lib/list-params';
import { Activities, type ActivityRow } from '../../Activities';
import { CardRail } from '../../CardRail';
import { TransferForm, type Colleague } from '../../TransferForm';
import { transferContact } from '../../transfer-actions';
import { ContactForm, type ContactDraft } from '../ContactForm';
import { ROLE_RU } from '@/lib/contact-roles';
import { Phones } from '../Phones';
import { WriteLinks } from '../../WriteLinks';
import { CALLS_SHOWN, contactCalls } from '@/lib/db/calls';
import { MergeForm } from '../MergeForm';
import { Ownerships, type LinkableObject } from '../Ownerships';
import { offersOfContact } from '@/lib/db/owner-offers';
import { offerOutcomeTitle, offerOutcomeTone, offerReason } from '@/lib/offer-labels';
import { whenDate } from '@/lib/when';
import { updateContact } from '../actions';
import { clientTitle } from '@/lib/client-title';
import { currentAgent } from '@/lib/db/session';
import { ClientAbout } from '../ClientAbout';
import { clientWish } from '@/lib/requirement-title';
import {
  KIND_LABEL, areaText, demandStageTitle, demandStageTone, splitRequirementText,
} from '@/lib/request-labels';

export const metadata = { title: 'Контакт' };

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
  const admin = (await currentAgent())?.role === 'admin';

  const name = clientTitle(c.name, c.company) ?? 'Без имени';
  const roles = (c.roles ?? []).map((r) => ROLE_RU[r] ?? r).join(', ');

  /* СТРОКА ПОТРЕБНОСТИ. Подписью был один бюджет, а он у большинства
     пуст: четыре потребности подряд читались «— – —», и открывать их
     приходилось по очереди. */
  const needs = requirements.map((r) => {
    const facts = [
      r.kinds.map((k) => KIND_LABEL[k] ?? k).join(', '),
      areaText(r.area_min, r.area_max),
      r.zones.join(', '),
    ].filter(Boolean).join(' · ');
    const wish = clientWish(splitRequirementText(r.requirements_text).wish, r.client_name !== null);
    const budget = r.budget_min != null || r.budget_max != null
      ? [
        r.budget_min != null ? `от ${money(r.budget_min, r.budget_currency)}` : '',
        r.budget_max != null ? `до ${money(r.budget_max, r.budget_currency)}` : '',
      ].filter(Boolean).join(' ') : '';
    return {
      id: r.id,
      title: wish || facts || 'Условия не записаны',
      about: [
        r.deal_type === 'sale' ? 'покупка' : 'аренда',
        wish ? facts : '',
        budget,
        r.matches_count > 0 ? `подборов ${r.matches_count}` : '',
        whenDate(r.origin_at ?? r.created_at),
      ].filter(Boolean).join(' · '),
      stage: demandStageTitle(r.deal_type, r.stage),
      // «Новая» здесь синяя, а не янтарная: это список, а не тревога.
      tone: r.stage === 'new' ? 'info' : demandStageTone(r.stage),
    };
  });

  return (
    <div className="obj-page">
      <CardRail path={`/cabinet/contacts/${id}`} back="/cabinet/contacts" board={false} />
      <header className="req-top">
        <div>
          <p className="req-eyebrow">
            {c.kind === 'company' ? 'Компания' : 'Человек'}{roles ? ` · ${roles}` : ''}
          </p>
          <h1 className="req-wish">{name}</h1>
        </div>
        <Link className="btn ink" href={`/cabinet/requirements/new?contact=${id}`}>
          Добавить потребность
        </Link>
      </header>

      {/* Пропорция и панели — те же, что у потребности и объекта: кто это
          и как связаться слева, работа с ним справа. */}
      <div className="card-split obj-split">
        <aside className="obj-side">
          <section className="obj-panel">
            <h3>Связь</h3>
            {phones.length === 0 ? (
              <p className="req-client-name"><span className="warn">телефон не записан</span></p>
            ) : phones.map((p) => (
              <div key={p.id} className="client-phone">
                {phones.length > 1 && (p.label || p.is_primary) ? (
                  <p className="key">{p.label || 'основной'}</p>
                ) : null}
                <WriteLinks phone={p.phone} telegram={p.is_primary ? c.telegram : null} />
              </div>
            ))}
            {c.note ? <p className="client-note">{c.note}</p> : null}
            <p className="key">
              {c.mine ? 'Ваш клиент' : `Ведёт ${c.owner_name ?? '—'}`}
              {c.source ? ` · ${c.source}` : ''}
            </p>
            <ClientAbout id={c.id} company={c.company} lead={c.lead_source}
              canEdit={canEdit || admin} isCompany={c.kind === 'company'} />

            {canEdit ? (
              <>
                <TransferForm
                  action={transferContact}
                  idField="contact_id"
                  idValue={c.id}
                  colleagues={(colleagues ?? []) as Colleague[]}
                  what="клиента"
                  warning="Клиент перейдёт коллеге целиком: контакт, все его открытые потребности, добавленные к ним люди и подборы — вместе с долей closing-агента в комиссии. Телефон вы больше видеть не будете."
                />
                <details className="obj-more">
                  <summary>Изменить имя, роли, заметку</summary>
                  <div className="client-edit">
                    <ContactForm action={updateContact} draft={c as ContactDraft} mode="edit" />
                  </div>
                </details>
              </>
            ) : (
              <p className="key">
                Редактировать и передать может тот, кто привёл контакт, и администратор.
              </p>
            )}
            {canEdit ? (
              <details className="obj-more" open={phones.length === 0 || undefined}>
                <summary>Добавить или удалить номер</summary>
                <Phones contactId={c.id} phones={phones} canEdit={canEdit} />
              </details>
            ) : null}
            {/* Дубликат — только когда он есть: «не найдено» отдельным
                разделом стояло у каждого клиента. */}
            {canEdit && duplicates.length > 0 ? (
              <details className="obj-more">
                <summary>Записи с таким же именем ({duplicates.length})</summary>
                <MergeForm keepId={c.id} keepName={c.name} candidates={duplicates} />
              </details>
            ) : null}
          </section>

          <section className="obj-panel">
            <Ownerships
              contactId={c.id}
              rows={objects}
              linkable={(linkable ?? []) as LinkableObject[]}
              canEdit={canEdit}
            />
          </section>
        </aside>

        <div>
          <h2 className="client-first">Потребности ({needs.length})</h2>
          {needs.length === 0 ? (
            <p className="empty">Потребностей нет.</p>
          ) : (
            <ul className="need-list">
              {needs.map((n) => (
                <li key={n.id}>
                  <Link href={`/cabinet/requirements/${n.id}`}>
                    <span>
                      <strong>{n.title}</strong>
                      <span className="key">{n.about}</span>
                    </span>
                    <span className="tag" data-tone={n.tone}>{n.stage}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}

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

          {/* Записи и звонки одной лентой, как у объекта и потребности. */}
          <Activities
            entityType="contact"
            entityId={c.id}
            rows={(activities ?? []) as ActivityRow[]}
            colleagues={(colleagues ?? []) as Colleague[]}
            calls={(calls ?? []).slice(0, CALLS_SHOWN)}
            moreCalls={(calls ?? []).length > CALLS_SHOWN}
          />
        </div>
      </div>
    </div>
  );
}
