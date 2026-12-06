import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  activityFeed, matchableObjects, pickForRequirement, requirementCard,
  requirementMatches,
} from '@/lib/db/cabinet';
import { approvedColleagues } from '@/lib/db/agents';
import { currentAgent } from '@/lib/db/session';
import { Activities, type ActivityRow } from '../../Activities';
import { CreateMatchForm } from '../../CreateMatchForm';
import { PickList, type PickCard } from '../PickList';
import { ContactCell } from '../../HiddenContact';
import { StartDealButton } from '../../deals/StartDealButton';
import { MatchStatus } from '../../MatchStatus';
import { TransferForm, type Colleague } from '../../TransferForm';
import { transferContact } from '../../transfer-actions';
import { toggleTracked } from '../form-actions';
import { KIND_LABEL, PURPOSE_LABEL, areaText } from '@/lib/request-labels';

const money = (v: number | null, c = 'USD') =>
  v == null ? '—' : `${new Intl.NumberFormat('ru-RU').format(v)} ${c}`;

const when = (v: string | null) =>
  v == null ? '—' : new Date(v).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });

export default async function RequirementCard({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const requirement = await requirementCard(id);
  if (!requirement) notFound();

  // Отслеживанием распоряжается тот, кто ведёт заявку, либо админ — то же
  // право, что на правку. Остальным кнопку не показываем: чужую заявку
  // отслеживать нельзя, и предлагать это было бы обманом.
  const me = await currentAgent();
  const canTrack = me?.id === requirement.agent_id || me?.role === 'admin';

  const [matches, objects, colleagues, activities, pick] = await Promise.all([
    requirementMatches(id),
    // Объекты того же направления: подбор аренды к покупке бессмыслен, и
    // слой доступа такой подбор всё равно отклонит.
    matchableObjects(requirement.deal_type),
    approvedColleagues(),
    activityFeed('requirement', id),
    pickForRequirement(id),
  ]);



  const rows = matches;
  const alreadyMatched = new Set(rows.map((r) => r.object_id));

  const options = objects
    .filter((o) => !alreadyMatched.has(o.id))
    .map((o) => ({
      id: o.id,
      label: `${o.address} · ${money(o.price, o.currency)}${o.rooms ? ` · ${o.rooms} комн.` : ''}`,
    }));

  // Имя клиента отдаёт сам запрос карточки: null означает, что инвариант 4
  // его не открывает, и страница обязана показать это как «контакт скрыт»,
  // а не как пустое место.
  const clientName = requirement.client_name;

  return (
    <>
      <h1>
        Потребность: {requirement.deal_type === 'sale' ? 'покупка' : 'аренда'}
      </h1>
      {/* Условия одной строкой, в том же порядке, в каком их называет
          клиент: сколько денег, где, что именно, какого размера. */}
      <p className="sub">
        {[
          `${money(requirement.budget_min, requirement.budget_currency)}`
            + ` – ${money(requirement.budget_max, requirement.budget_currency)}`,
          requirement.zones?.length ? requirement.zones.join(', ') : '',
          requirement.kinds?.length
            ? requirement.kinds.map((k) => KIND_LABEL[k] ?? k).join(', ')
            : '',
          requirement.rooms?.length ? `${requirement.rooms.join(', ')} комн.` : '',
          areaText(requirement.area_min, requirement.area_max),
        ].filter(Boolean).join(' · ')}
      </p>

      <div className="card">
        <div className="row">
          <span className="key">Клиент</span>
          <ContactCell name={clientName} />
          {/* Кто ведёт клиента. Имя загрузчик отдавал, карточка его не
              показывала: «чей это клиент» приходилось выяснять через
              фильтр списка. */}
          <span className="key">Ведёт</span>
          <span>{requirement.agent_name ?? '—'}</span>
          <span className="key">Статус</span>
          <span className="tag">{requirement.status}</span>
          {requirement.purpose ? (
            <>
              <span className="key">Для чего</span>
              <span>{PURPOSE_LABEL[requirement.purpose] ?? requirement.purpose}</span>
            </>
          ) : null}
          {requirement.deadline ? (
            <>
              <span className="key">Срок</span>
              <span>{new Date(requirement.deadline).toLocaleDateString('ru-RU')}</span>
            </>
          ) : null}
        </div>
        {requirement.requirements_text ? (
          <div className="row" style={{ marginTop: 8 }}>
            <span className="key">Требования</span>
            <span>{requirement.requirements_text}</span>
          </div>
        ) : null}
      </div>

      {/* Отслеживание заявки.
          Заявка — «живой запрос»: включённое отслеживание заводит агенту
          задачу, как только в каталог приходит новый подходящий объект.
          Задача — в обычном списке дел, оттуда же уходит в бот. Отдельной
          ленты нет сознательно: новый объект по клиенту — повод позвонить
          сегодня, а не «к сведению» в отдельной вкладке. */}
      <div className="card">
        <div className="row">
          <span className="key">Отслеживание</span>
          {requirement.tracked === 1 ? (
            <>
              <span className="ok">включено</span>
              <span className="tbl-note">
                проверено {when(requirement.tracked_checked_at)} · новые
                подходящие объекты придут задачей
              </span>
            </>
          ) : (
            <span className="tbl-note">
              выключено · включите, и новый подходящий объект станет задачей
            </span>
          )}
        </div>
        {canTrack ? (
          <form action={toggleTracked} style={{ marginTop: 8 }}>
            <input type="hidden" name="id" value={requirement.id} />
            <input type="hidden" name="on" value={requirement.tracked === 1 ? '0' : '1'} />
            <button type="submit" className="btn">
              {requirement.tracked === 1 ? 'Не отслеживать' : 'Отслеживать'}
            </button>
          </form>
        ) : null}
      </div>

      {/* Кнопкой и первой, как на карточке объекта: редактирование — самое
          частое действие, и строчной ссылкой под остальными оно терялось. */}
      <div className="actions">
        <Link className="btn" href={`/cabinet/requirements/${requirement.id}/edit`}>
          Редактировать
        </Link>
      </div>

      {/* Передаётся КЛИЕНТ целиком, а не одна потребность: иначе контакт
          остался бы у одного агента, а работа с ним — у другого. */}
      {clientName ? (
        <div style={{ marginTop: 12 }}>
          <TransferForm
            action={transferContact}
            idField="contact_id"
            idValue={requirement.contact_id}
            colleagues={(colleagues ?? []) as Colleague[]}
            what="клиента"
            warning="Клиент перейдёт коллеге целиком: контакт, все его открытые потребности и подборы по ним — вместе с долей closing-агента в комиссии. Телефон вы больше видеть не будете."
          />
        </div>
      ) : null}

      <h2>Подборы ({rows.length})</h2>

      {rows.length === 0 ? (
        <p className="empty">По этой потребности подборов пока нет.</p>
      ) : (
        rows.map((m) => (
          <div className="card" key={m.match_id}>
            <div className="row">
              <MatchStatus
                matchId={m.match_id}
                status={m.match_status}
                showingAt={m.showing_at}
                rejectionReason={m.rejection_reason}
                canLead={m.can_lead}
                hasDeal={Boolean(m.deal_id)}
              />
              <strong>{m.address}</strong>
              <span>{money(m.price, m.currency)}</span>
              {m.rooms ? <span>{m.rooms} комн.</span> : null}
              {m.zone ? <span className="key">{m.zone}</span> : null}
            </div>
            <div className="row" style={{ marginTop: 6 }}>
              <span className="key">собственник</span>
              <ContactCell name={m.owner_name} />
              <span className="key">listing-агент</span>
              <span>{m.listing_agent_name ?? '—'}</span>
              {m.contract_confirmed === false ? (
                <span className="warn">договор требует подтверждения</span>
              ) : null}
            </div>
            <div className="row" style={{ marginTop: 6 }}>
              <span className="key">показ</span>
              <span>{when(m.showing_at)}</span>
              <span className="key">комиссия</span>
              <span>
                {money(m.commission_total)}
                {m.deal_status !== 'closed' ? ' (индикативно)' : ''}
              </span>
              <span className="key">актуально на</span>
              <span>{when(m.actual_at)}</span>
              {m.deal_id ? <span className="tag">сделка: {m.deal_status}</span> : null}
            </div>
            {m.rejection_reason ? (
              <div className="row" style={{ marginTop: 6 }}>
                <span className="key">причина отказа</span>
                <span>{m.rejection_reason}</span>
              </div>
            ) : null}
            <div className="row" style={{ marginTop: 6 }}>
              <Link href={`/cabinet/objects/${m.object_id}`}>к объекту →</Link>
              {m.deal_id ? (
                <Link href={`/cabinet/deals/${m.deal_id}`}>к сделке →</Link>
              ) : m.match_status !== 'rejected' ? (
                <StartDealButton
                  matchId={m.match_id}
                  objectId={m.object_id}
                  requirementId={requirement.id}
                />
              ) : null}
            </div>
          </div>
        ))
      )}

      <Activities
        entityType="requirement"
        entityId={requirement.id}
        rows={(activities ?? []) as ActivityRow[]}
        colleagues={(colleagues ?? []) as Colleague[]}
      />

      {/* Что предлагает платформа — ПЕРЕД ручным выбором: это и есть
          работа, ради которой заводились условия потребности. Ручной
          список оставлен ниже: подбор знает только то, что записано, а
          агент помнит разговор. */}
      <h2>Что подходит</h2>
      {pick ? (
        <PickList
          requirementId={requirement.id}
          exact={pick.exact as unknown as PickCard[]}
          close={pick.close as unknown as PickCard[]}
          criteria={pick.criteria}
          rateMissing={pick.rateMissing}
          looked={pick.looked}
          back={`/cabinet/requirements/${requirement.id}`}
        />
      ) : null}

      <h2>Подобрать вручную</h2>
      <CreateMatchForm
        fixed="requirement"
        fixedValue={requirement.id}
        options={options}
        back={`/cabinet/requirements/${requirement.id}`}
        emptyHint="Нет опубликованных объектов с подходящим типом сделки, которые ещё не подобраны под эту потребность."
      />
    </>
  );
}
