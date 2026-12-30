import { when, whenDate, whenOrDash } from '@/lib/when';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  activityFeed, matchableObjects, pickForRequirement, requirementCard,
  requirementMatches,
} from '@/lib/db/cabinet';
import { approvedColleagues } from '@/lib/db/agents';
import { currentAgent } from '@/lib/db/session';
import { Activities, type ActivityRow } from '../../Activities';
import { PickObjects } from './PickObjects';
import { CardRail } from '../../CardRail';
import { FeeForm } from './FeeForm';
import { PickList, type PickCard } from '../PickList';
import { ContactCell } from '../../HiddenContact';
import { isStubName } from '@/lib/call-name';
import { clashesOf } from '@/lib/db/clashes';
import { ClientAbout } from '../../contacts/ClientAbout';
import { StartDealButton } from '../../deals/StartDealButton';
import { MatchStatus } from '../../MatchStatus';
import { TransferForm, type Colleague } from '../../TransferForm';
import { transferContact } from '../../transfer-actions';
import { toggleTracked } from '../form-actions';
import { TermsForm } from './TermsForm';
import { Offers } from './Offers';
import { CALLS_SHOWN, contactsCalls } from '@/lib/db/calls';
import { requirementPeople } from '@/lib/db/requirement-people';
import { People } from '../People';
import { offersOf } from '@/lib/db/offers';
import { SITE_URL } from '@/lib/site';
import {
  COMMERCIAL_LABEL, DEMAND_FINAL, DEMAND_STAGES, KIND_LABEL, NEED_LABEL,
  PURPOSE_LABEL,
  areaText, demandStageTitle, demandStageTone, splitRequirementText,
} from '@/lib/request-labels';
import { StageBar } from '../../StageBar';
import { moveRequirement } from '../../funnels/actions';
import { WriteLinks } from '../../WriteLinks';
import { clientWish, maskPhones, missingTerms, nameWithoutPhone } from '@/lib/requirement-title';
import { CURRENCY } from '@/lib/list-params';



const money = (v: number | null, c = 'USD') =>
  v == null ? '—' : `${new Intl.NumberFormat('ru-RU').format(v)} ${CURRENCY[c] ?? c}`;

/**
 * Заголовок вкладки — слова клиента. Пять открытых заявок назывались
 * одинаково, «Liberterra — недвижимость в Бишкеке», и нужную находили,
 * только заходя в каждую.
 */
export async function generateMetadata(
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const r = await requirementCard(id).catch(() => null);
  if (!r) return { title: 'Заявка' };
  const wish = clientWish(splitRequirementText(r.requirements_text).wish, r.client_name !== null);
  const head = wish || (r.client_name ? nameWithoutPhone(r.client_name) : 'Заявка');
  return { title: head.length > 50 ? `${head.slice(0, 47)}…` : head };
}

export default async function RequirementCard({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const requirement = await requirementCard(id);
  if (!requirement) notFound();

  // Отслеживанием распоряжается тот, кто ведёт заявку, либо админ — то же
  // право, что на правку. Остальным кнопку не показываем: чужую заявку
  // отслеживать нельзя, и предлагать это было бы обманом.
  const me = await currentAgent();
  const canTrack = me?.id === requirement.agent_id || me?.role === 'admin';

  const peopleSoon = requirementPeople(id);

  const [matches, objects, colleagues, activities, pick, offers, people, calls, others] = await Promise.all([
    requirementMatches(id),
    // Объекты того же направления: подбор аренды к покупке бессмыслен, и
    // слой доступа такой подбор всё равно отклонит.
    matchableObjects(requirement.deal_type),
    approvedColleagues(),
    activityFeed('requirement', id),
    pickForRequirement(id),
    // КП этой заявки. Сбой не должен ронять карточку: подборы и лента
    // важнее списка ссылок.
    offersOf(id).catch(() => []),
    // Звонки по номерам клиента. Они уже были в базе — их привозит
    // МоиЗвонки, — но карточка заявки их не показывала, и разговор,
    // который агент вёл по этой самой заявке, приходилось искать через
    // карточку контакта. Сбой не должен ронять карточку: заявка важнее
    // списка звонков.
    //
    // И по номерам остальных людей заявки — только открытых смотрящему:
    // у закрытых contact_id пуст (инвариант 4).
    peopleSoon,
    peopleSoon.then((list) => contactsCalls([
      ...(requirement.client_name ? [requirement.contact_id] : []),
      ...list.flatMap((p) => p.contact_id ?? []),
    ], CALLS_SHOWN + 1)).catch(() => []),
    // Только имена коллег и время: номера и имени клиента здесь нет.
    clashesOf(requirement.contact_id).catch(() => []),
  ]);



  const rows = matches;
  const alreadyMatched = new Set(rows.map((r) => r.object_id));

  /* Список для отбора в КП: все объекты того же направления, вместе с
     уже подобранными. Прятать подобранные, как делал выпадающий список,
     здесь нельзя — агент собирает КП из того, что видит, и объект,
     показанный клиенту вчера, обязан быть в списке сегодня. */
  const pickRows = objects.map((o) => ({
    id: o.id,
    address: o.address,
    zone: o.zone,
    kind: KIND_LABEL[o.kind] ?? o.kind,
    rooms: o.rooms,
    area: o.area,
    price: money(o.price, o.currency),
    // Отдельно от подписи: по подписи «87 600 KGS» отбирать нельзя.
    priceValue: o.price,
    currency: o.currency,
    kindCode: o.kind,
    matched: alreadyMatched.has(o.id),
    draft: o.publication_state !== 'published',
  }));

  /* Условия самой заявки — чтобы отбор начинался не с пустого фильтра.
     Нажал «по условиям заявки» — и видишь то, что ей подходит. Само
     собой это не подставляется: агент часто ищет шире записанного,
     потому что помнит разговор, а заявка помнит только поля. */
  const askCriteria = {
    kinds: requirement.kinds,
    budgetMin: requirement.budget_min,
    budgetMax: requirement.budget_max,
    currency: requirement.budget_currency,
    areaMin: requirement.area_min,
    areaMax: requirement.area_max,
    rooms: requirement.rooms,
    zones: requirement.zones,
  };

  // Имя клиента отдаёт сам запрос карточки: null означает, что инвариант 4
  // его не открывает, и страница обязана показать это как «контакт скрыт»,
  // а не как пустое место.
  const clientName = requirement.client_name;

  // Слова клиента — отдельно от справки о переносе из Битрикса.
  // Номер в тексте закрыт тем же правом, что сам контакт (инвариант 4).
  const split = splitRequirementText(requirement.requirements_text);
  const wish = clientWish(split.wish, clientName !== null);
  const source = clientName === null ? maskPhones(split.source) : split.source;

  // Только заполненное: пустая строка «Бюджет — – —» занимала место и
  // выглядела как данные.
  const hasBudget = requirement.budget_min != null || requirement.budget_max != null;
  const facts = [
    { label: 'Тип', value: requirement.kinds?.length
      ? requirement.kinds.map((k) => KIND_LABEL[k] ?? k).join(', ') : '' },
    // Под что ищут — сразу за типом и перед площадью: это то, с чего
    // начинается разговор, когда подходящее помещение наконец нашлось.
    { label: 'Под что', value: requirement.activity ?? '' },
    { label: 'Вид помещения', value: requirement.subkinds?.length
      ? requirement.subkinds.map((k) => COMMERCIAL_LABEL[k] ?? k).join(', ') : '' },
    { label: 'Площадь', value: areaText(requirement.area_min, requirement.area_max) ?? '' },
    { label: 'Бюджет', value: hasBudget
      ? [requirement.budget_min == null ? '' : `от ${money(requirement.budget_min, requirement.budget_currency)}`,
        requirement.budget_max == null ? '' : `до ${money(requirement.budget_max, requirement.budget_currency)}`]
        .filter(Boolean).join(' ')
      : '' },
    { label: 'Район', value: requirement.zones?.length ? requirement.zones.join(', ') : '' },
    { label: 'Комнат', value: requirement.rooms?.length ? requirement.rooms.join(', ') : '' },
    { label: 'Для чего', value: requirement.purpose
      ? (PURPOSE_LABEL[requirement.purpose] ?? requirement.purpose) : '' },
    { label: 'Срок', value: requirement.deadline
      ? whenDate(requirement.deadline) : '' },
    // Требования последними: их читают, уже решив показывать объект.
    { label: 'Требования', value: requirement.needs?.length
      ? requirement.needs.map((n) => NEED_LABEL[n] ?? n).join(', ') : '' },
  ].filter((f) => f.value);

  const missing = missingTerms(requirement);

  const title = wish || facts.map((f) => f.value).join(' · ')
    || (clientName && !isStubName(clientName) ? nameWithoutPhone(clientName) : 'Пожелания не записаны');

  return (
    <>
      <CardRail path={`/cabinet/requirements/${requirement.id}`}
        back={requirement.deal_type === 'sale' ? '/cabinet/funnels?f=buy' : '/cabinet/funnels'} />
      {/* ГЛАВНОЕ — НАВЕРХУ И КРУПНО. В карточку заходят за двумя вещами:
          что человек ищет и как с ним связаться. Раньше запрос стоял
          мелкой строкой «Требования» в общей плашке, слитый со справкой
          о переносе из Битрикса втрое длиннее его самого, а телефона не
          было вовсе. Теперь запрос — заголовок страницы, параметры —
          крупной сеткой, клиент — отдельным блоком с кнопкой звонка.
          Всё остальное (отслеживание, подборы, активности) ниже: оно
          отталкивается от этого блока, а не соперничает с ним. */}
      <header className="req-top">
      <div>
      <p className="req-eyebrow">
        {requirement.deal_type === 'sale' ? 'Покупка' : 'Аренда'}
        {' · '}
        <span className="tag" data-tone={demandStageTone(requirement.stage)}>{demandStageTitle(requirement.deal_type, requirement.stage)}</span>
        {' · заведена '}
        {whenDate(requirement.origin_at ?? requirement.created_at)}
      </p>
      <h1 className="req-wish">
        {title}
      </h1>
      </div>

      {/* РЕДАКТИРОВАНИЕ НАВЕРХУ, в одной строке с заголовком.
          Кнопка стояла внизу, за активностями, звонками и подборами — на
          заявке со звонком это полтора экрана прокрутки. Агент снял
          трубку, открыл карточку, прочитал «параметры не заполнены» — и
          не нашёл, чем их заполнить. Самое частое действие карточки
          должно быть там, где на неё смотрят.

          Контуром фирменного, а не заливкой: заливка красным у кнопки
          «Создать» в шапке, и второй красный прямоугольник на экране
          спорил бы с ней. Цвет при этом называет действие — прежняя
          заливка чернилами не говорила ничего. */}
      <div className="req-acts">
        <Link className="btn ink" href={`/cabinet/requirements/${requirement.id}/edit`}>
          Редактировать
        </Link>
      </div>
      </header>

      {requirement.status === 'in_deal' ? (
        <p className="key" style={{ margin: '0 0 8px' }}>
          По этой потребности идёт сделка — дальше этап ставит она.
        </p>
      ) : null}
      <StageBar
        stages={[
          ...DEMAND_STAGES[requirement.deal_type].map((s) => ({
            key: s.key, title: s.title, movable: true,
          })),
          // «В сделке» на полосе нет, как нет и на доске: щелчком он не
          // ставился, и агент видел ячейку, которую не нажать. Статус
          // остался — его ставит создание сделки (инвариант 2), и о нём
          // говорит подпись над полосой.
          // А исходы ставятся щелчком: причина у каждого своя и зашита в
          // название, спрашивать нечего. Подтверждения нет намеренно —
          // щелчок отменяется таким же щелчком обратно, а лишнее окно на
          // каждой из пяти тысяч заявок стоит дороже редкой промашки.
          ...DEMAND_FINAL.map((s) => ({ key: s.key, title: s.title, movable: true })),
        ]}
        current={requirement.stage}
        // Подпись нужна только там, где состояние НЕ видно на полосе:
        // отвал из Битрикса со своей причиной. У названных исходов
        // подписывать нечего — этап горит на полосе и говорит сам.
        // Состояние подписывать больше нечем: все исходы стоят на самой
        // полосе и горят там. Осталась ПРИЧИНА — её на полосе нет, а у
        // проигранной она и есть всё содержание: «ДОРОГО» и «СНЯЛИ В
        // ДРУГОМ МЕСТЕ» это разные разговоры. У остальных исходов
        // причина лишь пересказала бы название этапа рядом.
        // Состояние подписывать нечем: оба исхода стоят на полосе и
        // горят там. Осталась ПРИЧИНА — её на полосе нет с тех пор, как
        // «нашли сами» перестало быть отдельной кнопкой, а у
        // проигранной она и есть всё содержание: «ДОРОГО», «нашли
        // сами» и «НЕ ВЫШЛИ НА СВЯЗЬ» — это три разных разговора.
        offLabel={requirement.status === 'lost' && requirement.closed_reason
          ? `Причина: ${requirement.closed_reason}`
          : null}
        id={requirement.id}
        field="stage"
        action={moveRequirement}
        canMove={canTrack}
      />

      {/* ДВЕ КОЛОНКИ: слева что ищет клиент и как с ним связаться, справа
          лента дел с полем «что нужно сделать». Раньше лента стояла под
          подборами, в самом низу.
          Пропорция и панели — те же, что у карточки объекта: сведения
          узкой колонкой, работа широкой. Половина экрана под три строки
          сведений оставляла слева пустоту высотой в две ленты. */}
      <div className="card-split obj-split">
        <aside className="obj-side">
          {/* КОМИССИЯ — только у успешной сделки и сразу под статусом.
              Сделка отдельной сущностью не прижилась (их ноль при 274
              закрытых заявках), поэтому заработок записывают здесь. */}
          {requirement.status === 'closed' ? (
            <FeeForm id={requirement.id}
                     fee={requirement.fee_minor === null
                       ? null : requirement.fee_minor / 100}
                     currency={requirement.fee_currency} />
          ) : null}

          <section className="obj-panel">
            <h3>Что ищет</h3>
            {/* Объявление — единственный факт со ссылкой, поэтому своей
                строкой над остальными: с него начался разговор. */}
            {requirement.source_object_id ? (
              <p className="req-from">
                <span className="key">Звонили по объявлению</span>{' '}
                <Link href={`/cabinet/objects/${requirement.source_object_id}`}>
                  {requirement.source_object_label ?? 'объект удалён'}
                </Link>
              </p>
            ) : null}
            {facts.length > 0 ? (
              <dl className="obj-facts req-params">
                {facts.map((f) => (
                  <div key={f.label}>
                    <dt>{f.label}</dt>
                    <dd>{f.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {missing.length > 0 ? (
              <div className="req-gaps">
                <p>
                  <span className="key">Не указано:</span> {missing.join(', ')}.
                  {canTrack && facts.length === 0 ? ' Заполните — и заявка начнёт находиться подбором.' : ''}
                </p>
              </div>
            ) : null}
            {canTrack ? (
              <TermsForm gaps={missing.length > 0} terms={{
                id: requirement.id, deal_type: requirement.deal_type,
                kinds: requirement.kinds ?? [], zones: requirement.zones ?? [], rooms: requirement.rooms ?? [],
                budget_min: requirement.budget_min, budget_max: requirement.budget_max,
                budget_currency: requirement.budget_currency ?? 'USD',
                area_min: requirement.area_min, area_max: requirement.area_max,
              }} />
            ) : null}
          </section>

          <section className="obj-panel">
            <h3>Клиент</h3>
            <p className="req-client-name">
              {clientName ? (
                <Link className="people-name" href={`/cabinet/contacts/${requirement.contact_id}`}>
                  {/* Компания рядом с именем не нужна: она полем ниже. */}
                  <ContactCell name={isStubName(clientName)
                    ? requirement.client_company ?? clientName : nameWithoutPhone(clientName)} />
                </Link>
              ) : <ContactCell name={null} />}
            </p>
            {requirement.client_phone ? (
              <WriteLinks phone={requirement.client_phone}
                          telegram={requirement.client_telegram} />
            ) : clientName ? (
              <p className="tbl-note">телефон не записан</p>
            ) : null}
            {clientName ? (
              <ClientAbout id={requirement.contact_id} company={requirement.client_company}
                lead={requirement.client_lead_source} isCompany={requirement.client_kind === 'company'}
                canEdit={requirement.client_mine || me?.role === 'admin'} />
            ) : null}
            <People requirementId={requirement.id} people={people} canEdit={canTrack} />
            <p className="key" style={{ marginTop: 12 }}>
              Ведёт {requirement.agent_name ?? '—'}
            </p>
            {others.length > 0 ? (
              <p className="warn">
                Звонки с другими агентами: {others.map((o) => `${o.name}, ${when(o.called_at)}`).join('; ')}
              </p>
            ) : null}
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
                  warning="Клиент перейдёт коллеге целиком: контакт, все его открытые потребности, добавленные к ним люди и подборы — вместе с долей closing-агента в комиссии. Телефон вы больше видеть не будете."
                />
              </div>
            ) : null}
          </section>

          {/* Отслеживание заявки.
              Заявка — «живой запрос»: включённое отслеживание заводит агенту
              задачу, как только в каталог приходит новый подходящий объект.
              Задача — в обычном списке дел, оттуда же уходит в бот. Отдельной
              ленты нет сознательно: новый объект по клиенту — повод позвонить
              сегодня, а не «к сведению» в отдельной вкладке. */}
          <section className="obj-panel">
            <h3>Отслеживание</h3>
            <p className="req-track">
              {requirement.tracked === 1 && !hasBudget ? (
                // «Включено» здесь было бы неправдой: без бюджета робот
                // заявку пропускает, и агент ждал бы задачу, которой не будет.
                <span className="tbl-note">
                  Ждёт бюджета: без него робот объекты не подбирает.
                  {canTrack ? (
                    <> <Link href={`/cabinet/requirements/${requirement.id}/edit`}>Указать бюджет</Link></>
                  ) : null}
                </span>
              ) : requirement.tracked === 1 ? (
                <>
                  <span className="ok">включено</span>{' '}
                  <span className="tbl-note">
                    проверено {whenOrDash(requirement.tracked_checked_at)} · новые
                    подходящие объекты придут задачей
                  </span>
                </>
              ) : (
                <span className="tbl-note">
                  {canTrack
                    ? `Выключено. Включите — и новый подходящий объект станет задачей.${
                      hasBudget ? '' : ' Нужен бюджет: без него робот не подбирает.'}`
                    : 'Выключено.'}
                </span>
              )}
            </p>
            {canTrack ? (
              <form action={toggleTracked} style={{ marginTop: 8 }}>
                <input type="hidden" name="id" value={requirement.id} />
                <input type="hidden" name="on" value={requirement.tracked === 1 ? '0' : '1'} />
                {/* Контуром: залитая красным, она спорила с «Записать» и
                    «Создать», а нужна раз за всю жизнь заявки. */}
                <button type="submit" className="ghost">
                  {requirement.tracked === 1 ? 'Не отслеживать' : 'Отслеживать'}
                </button>
              </form>
            ) : null}
          </section>

          {source ? <p className="tbl-note req-source">{source}</p> : null}
        </aside>

        <div>
          <Activities
            entityType="requirement"
            entityId={requirement.id}
            rows={(activities ?? []) as ActivityRow[]}
            colleagues={(colleagues ?? []) as Colleague[]}
            calls={clientName ? (calls ?? []).slice(0, CALLS_SHOWN) : undefined}
            moreCalls={clientName !== null && (calls ?? []).length > CALLS_SHOWN}
          />
          {/* ЗВОНКИ — в одной ленте с записями, как у объекта: порядок
              событий виден сразу, а не склеивается глазами из двух
              списков.

              Показываем ровно тем, кому открыт сам контакт: имя клиента
              приходит пустым, когда инвариант 4 его не открывает, и
              запись разговора не менее чувствительна, чем телефон. */}
        </div>
      </div>

      {/* КП — рядом с подборами и только тому, кто ведёт заявку: ссылку
          отдают клиенту, и собирать её вправе тот, кто с ним говорит. */}
      {canTrack ? (
        <Offers requirementId={requirement.id} offers={offers} origin={SITE_URL} />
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
                <span className="warn">договор устный, без бумаги</span>
              ) : null}
            </div>
            <div className="row" style={{ marginTop: 6 }}>
              <span className="key">показ</span>
              <span>{whenOrDash(m.showing_at)}</span>
              <span className="key">комиссия</span>
              <span>
                {money(m.commission_total, m.currency)}
                {m.deal_status !== 'closed' ? ' (индикативно)' : ''}
              </span>
              <span className="key">актуально на</span>
              <span>{whenOrDash(m.actual_at)}</span>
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

      {/* ОТБОР В КП — там же, где сборка. Раньше здесь был выпадающий
          список на один объект, а кнопка «Собрать КП» жила выше и брала
          всё подряд: что именно уедет клиенту, по экрану понять было
          нельзя. */}
      <h2>Отобрать объекты</h2>
      <p className="key">
        Отметьте то, что покажете клиенту, — и соберите из отмеченного
        одну ссылку. Точный адрес в КП не показывается.
      </p>
      <div className="card">
        <PickObjects requirementId={requirement.id} rows={pickRows}
                     ask={askCriteria} />
      </div>
    </>
  );
}
