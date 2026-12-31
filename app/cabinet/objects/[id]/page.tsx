import { whenDate, whenOrDash } from '@/lib/when';
import Link from 'next/link';
import { stateLabel } from '@/lib/object-state';
import { StageBar, type Stage } from '../../StageBar';
import { AddPerson } from '../AddPerson';
import { addObjectPerson, saveObjectNote } from '../people-actions';
import { CardRail } from '../../CardRail';
import { PrivateNote } from '../PrivateNote';
import { moveObjectStage } from '../../funnels/supply-actions';
import { KIND_LABEL, PUBLICATION_TONE, areaText } from '@/lib/request-labels';
import { notFound } from 'next/navigation';
import {
  activeMandateOf, activityFeed, demandFor, objectCard, objectMatches, objectPeople,
  openRequirements,
} from '@/lib/db/cabinet';
import { objectViews, viewDay, viewsTotal } from '@/lib/db/views';
import { priceAdvice } from '@/lib/price-advice';
import { statusParts } from '@/lib/object-status';
import { proposalsOf } from '@/lib/db/price-proposals';
import { ProposePrice } from '../ProposePrice';
import { daysSince } from '@/lib/catalog-params';
import { approvedColleagues } from '@/lib/db/agents';
import { canEditObject } from '@/lib/db/access';
import { currentAgent } from '@/lib/db/session';
import { inFeed } from '@/lib/feed';
import { marketView } from '@/lib/db/market-cache';
import { recountMarket } from '../form-actions';
import { activityWhen } from '@/lib/activity-format';
import { exportState } from '@/lib/db/feed-log';
import { awayFromMarket } from '@/lib/market/valuation';
import { missingFields } from '@/lib/mhouse-feed';
import { fromHouse } from '@/lib/db/house-import';
import { addressDoubt } from '@/lib/address-doubt';
import { Activities, type ActivityRow } from '../../Activities';
import { CreateMatchForm } from '../../CreateMatchForm';
import { ContactCell } from '../../HiddenContact';
import { ObjectActions } from '../ObjectActions';
import { partnerWords } from '@/lib/partner-label';
import { CURRENCY } from '@/lib/list-params';
import { MandateForm } from '../MandateForm';
import { TourEditor } from '../TourEditor';
import { PhotoEditor } from '../PhotoEditor';
import { Gallery } from '../Gallery';
import { StartDealButton } from '../../deals/StartDealButton';
import { MatchStatus } from '../../MatchStatus';
import { TransferForm, type Colleague } from '../../TransferForm';
import { FlashToast } from '../../FlashToast';
import { DeleteObject } from '../DeleteObject';
import { transferObject } from '../../transfer-actions';
import { telHref, phoneText } from '@/lib/contact-links';
import { CALLS_SHOWN, contactsCalls } from '@/lib/db/calls';

/**
 * Этапы объекта — те же, что колонки доски предложения.
 *
 * Что ставится щелчком, зависит от договора, и считается здесь, а не в
 * полосе: пока договора нет, двигают ранние этапы, а договорные ставить
 * нечем; появился — ранние больше не значат ничего (щелчок по «Обзвону»
 * отменял бы подписанный договор), зато два последних ставятся сами
 * собой, потому что это и есть подтверждение договора.
 *
 * До этой правки договорные этапы не ставились никогда и ничем: галочка
 * «договор подтверждён документом» жила только в форме создания объекта,
 * и всё, что заведено кнопкой с карточки, стояло на «не подтверждён».
 */
function objectStages(hasMandate: boolean): Stage[] {
  const early = hasMandate ? 'Пока договор действует, ранние этапы не ставятся' : undefined;
  return [
    { key: 'new', title: 'Новый объект', movable: !hasMandate, hint: early },
    { key: 'calling', title: 'Обзвон', movable: !hasMandate, hint: early },
    { key: 'inspection', title: 'Осмотр и оценка', movable: !hasMandate, hint: early },
    {
      key: 'no_contract',
      title: 'Устная договорённость',
      movable: hasMandate,
      hint: 'Этот этап ставит договор: сначала заключите его',
      confirm: 'Вернуть объект к устной договорённости? Объект останется на '
        + 'витрине, но будет считаться работающим без бумаги.',
    },
    {
      key: 'contract',
      title: 'Договор подписан',
      movable: hasMandate,
      hint: 'Этот этап ставит договор: сначала заключите его',
      confirm: 'Подтвердить договор? Это значит, что подписанный договор '
        + 'с собственником есть на руках.',
    },
  ];
}

/** Кем контакт приходится объекту. */
const ROLE_RU: Record<string, string> = {
  owner: 'собственник',
  co_owner: 'совладелец',
  proxy: 'по доверенности',
  contact_person: 'контактное лицо',
};

const money = (v: number | null, c = 'USD') =>
  v == null ? '—' : `${new Intl.NumberFormat('ru-RU').format(v)} ${CURRENCY[c] ?? c}`;

/** Зоны потребности лежат JSON-строкой: в базе нет типа массива. */
const zonesOf = (v: string | null): string[] => {
  try {
    const parsed: unknown = JSON.parse(v ?? '[]');
    return Array.isArray(parsed) ? parsed as string[] : [];
  } catch {
    return [];
  }
};

/**
 * Чем назвался забравший фид — в скобках после даты.
 *
 * Имя обрезается: строка User-Agent бывает длиной в полэкрана, а узнаётся
 * забравший по её началу. Обрезаем по знакам, а не по словам: версия
 * браузера рубится в любом месте без потери смысла.
 *
 * Имени нет — и скобок нет: пустые скобки читались бы как поломка.
 *
 * «Mozilla/5.0 AppleWebKit…» — это обычный браузер, и так и сказано:
 * строка с движком и версией агенту не сообщала ничего.
 * Робот пишет имя в середине («…compatible; Claude-User/1.0; …»), и
 * обрезка по началу прятала именно его.
 */
const puller = (agent: string | null) => {
  const name = agent?.trim();
  if (!name) return '';
  const robot = /compatible;\s*([^;/)]+)/i.exec(name)?.[1]?.trim();
  if (robot) return ` (${robot})`;
  if (/^Mozilla\/5\.0/.test(name) && !/bot|crawler|spider/i.test(name)) {
    return ' (через браузер)';
  }
  return ` (${name.length > 40 ? `${name.slice(0, 39)}…` : name})`;
};

/**
 * Заголовок вкладки — адрес объекта.
 *
 * Открытых карточек в работе бывает пять-шесть, и все вкладки
 * назывались одинаково: «Liberterra — недвижимость в Бишкеке». Узнать
 * нужную можно было только зайдя в неё.
 */
export async function generateMetadata(
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const object = await objectCard(id).catch(() => null);
  // Только адрес: «— Liberterra» дописывает шаблон в корневом макете,
  // и дописанное своими руками давало «Токомбаева — Liberterra — Liberterra».
  return { title: object ? object.address : 'Объект' };
}

export default async function ObjectCard({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Право на удаление — у админа. Кнопку прячем от остальных, но решает
  // не это, а проверка в слое доступа.
  const me = await currentAgent();
  const isAdmin = me?.role === 'admin';

  // Каждый ждёт только СВОЕГО: звонкам нужны люди объекта, рынку — сам
  // объект, и самого медленного из общего списка им ждать незачем.
  const objectSoon = objectCard(id);
  const peopleSoon = objectPeople(id);

  const [object, matches, requirements, mandate, canEdit, colleagues, activities, people,
    views, demand, proposals, callRows, exported, market] =
    await Promise.all([
      objectSoon,
      objectMatches(id),
      // Открытые потребности для кнопки «создать подбор». Направление
      // сверяет слой доступа, но незачем показывать заведомо негодные.
      openRequirements(),
      activeMandateOf(id),
      // Право на правку считает предикат: про listing-агента активного
      // мандата и про админа в коде страницы судить нечем.
      canEditObject(id),
      approvedColleagues(),
      activityFeed('object', id),
      peopleSoon,
      // Просмотры объявления: отличают «не смотрят» от «смотрят, но не
      // звонят» — выводы из этих двух случаев противоположные.
      objectViews(id, 7),
      // Спрос по заявкам: кому объект подходит и кому дорог. Довод «за
      // эти деньги вас ждут трое» собственнику понятнее любого
      // сравнения с рынком.
      demandFor(id),
      // Предложения цены: отправленное ждёт ответа собственника, и пока
      // оно открыто, второе отправлять некуда.
      proposalsOf(id),
      // Звонки по номерам людей объекта — собственника, совладельца,
      // контактного лица. Скрытые контакты (инвариант 4) в выборку не идут:
      // запись разговора не менее чувствительна, чем телефон, и открывать её
      // шире, чем имя, значило бы обойти то же правило с другой стороны.
      //
      // Следом за списком людей: он нужен, чтобы знать, чьи номера
      // спрашивать. Сбой не роняет карточку.
      //
      // Спрашиваем на один больше, чем покажем: лишний нужен только чтобы
      // узнать, что разговоров больше, и сказать об этом. Без него счётчик
      // «звонки (50)» у объекта, где их сто двадцать четыре, читался бы как
      // полное число — и это было бы неправдой, а не сокращением.
      peopleSoon
        .then((list) => contactsCalls(
          list.map((m) => m.contact_id).filter(Boolean) as string[],
          CALLS_SHOWN + 1,
        ))
        .catch(() => []),
      exportState(id).catch(() => null),
      // Считанное по рынку берётся сохранённым: пересчёт читает 13 600
      // живых объявлений и занимает секунды, а на каждой отрисовке он не
      // нужен — рынок обновляется обходом раз в сутки. Пересчёт случится
      // сам, если сменилась цена или площадь, и по кнопке «пересчитать».
      objectSoon.then((o) => (o ? marketView(o) : null)),
    ]);

  const calls = callRows.slice(0, CALLS_SHOWN);
  const moreCalls = callRows.length > CALLS_SHOWN;

  if (!object || !market) notFound();

  /* КТО ДЕРЖИТ ЭТОТ ОБЪЕКТ — для того, кому правка закрыта. Правило
     («завёл, listing-агент договора, админ») само по себе не говорит,
     к кому идти: человек читает его и остаётся там же, где был. Имена
     берём из уже загруженного списка коллег, без лишнего запроса; себя
     он не содержит, но свой объект и не бывает закрыт. */
  const nameOf = new Map(colleagues.map((c) => [c.id, c.full_name]));
  const holders = canEdit === true ? [] : [...new Set(
    [object.created_by_agent_id, mandate?.listing_agent_id ?? null]
      .map((agentId) => (agentId ? nameOf.get(agentId) : undefined))
      .filter((name): name is string => Boolean(name)),
  )];

  const rows = matches;
  const alreadyMatched = new Set(rows.map((r) => r.requirement_id));

  const options = requirements
    .filter((r) => r.deal_type === object.deal_type && !alreadyMatched.has(r.id))
    /* ПОДПИСЬ ВАРИАНТА. Собиралась из одного бюджета — а он пуст у
       подавляющего большинства потребностей, и список превращался в две
       сотни строк «— – —», одинаковых и потому бесполезных.
       Теперь первым идёт имя клиента: по нему потребность и узнают.
       Пустые части выпадают, чтобы не плодить разделители вокруг
       пустоты. */
    .map((r) => {
      const budget = r.budget_min != null || r.budget_max != null
        ? `${money(r.budget_min, r.budget_currency)} – ${money(r.budget_max, r.budget_currency)}`
        : null;
      const kinds = zonesOf(r.kinds)
        .map((k) => KIND_LABEL[k] ?? k).join(', ');
      const label = [
        r.client_name ?? 'клиент скрыт',
        [kinds || null, areaText(r.area_min, r.area_max)].filter(Boolean).join(', ') || null,
        zonesOf(r.zones).join(', ') || null,
        budget,
      ].filter(Boolean).join(' · ');
      return { id: r.id, label };
    });

  // У привезённого с house.kg пробелов для площадки не спрашиваем: назад
  // оно не уходит, и заполнять агенту было бы нечего.
  const feedGaps = fromHouse(object.source) ? [] : missingFields(object);

  /* Описание называет не тот адрес, что в карточке. Приезжает с переносом
     из чужих площадок: там адрес условный, а настоящий — в тексте. Это
     СОМНЕНИЕ, а не ошибка: описание законно упоминает соседние улицы, и
     правило нарочно молчит, пока хоть одна названная улица совпадает с
     адресом. */
  const doubt = addressDoubt(object.address, object.description);

  // Проверка по площадкам. Два разных вопроса, и оба про один объект:
  // не висит ли он уже где-то ещё, и не выбивается ли цена из рынка.
  //
  // Считается ПОСЛЕ загрузки объекта, а не вместе с ней: обоим нужен сам
  // объект. Отказ индекса не должен ронять карточку — объект существует
  // независимо от того, успел ли обход собрать рынок.
  // Что известно о выгрузке на площадку. Три разных утверждения, и
  // путать их нельзя: «попал в выгрузку» и «площадка забрала фид» —
  // наши факты, а «объявление опубликовано» знает только площадка.
  const { priced, lookalikes, computed_at: marketAt } = market;

  // Предложение по цене: всё то же, что агент и так видит на карточке,
  // но сложенное в один вывод и в слова, которые можно произнести
  // собственнику. Считается здесь, а не в компоненте: страница уже
  // держит все числа, а второй источник правды разошёлся бы с первым.
  const advice = priceAdvice({
    dealType: object.deal_type as 'rent' | 'sale',
    priceMinor: Math.round(object.price * 100),
    days: object.published_at ? daysSince(object.published_at) : null,
    views: viewsTotal(views),
    showings: activities.filter((a) => a.kind === 'showing').length,
    fits: demand?.fits ?? 0,
    fitsWithBudget: demand?.fitsWithBudget ?? 0,
    tooDear: demand?.tooDear ?? null,
    market: priced?.valuation
      ? {
        awayPercent: awayFromMarket(Math.round(object.price * 100), priced.valuation),
        midMinor: priced.valuation.midMinor,
        count: priced.valuation.basis.count,
      }
      : null,
  });

  // Открытое предложение — одно; решённое показываем последнее, и
  // только свежее: отказ полугодовой давности о сегодняшней цене не
  // говорит ничего.
  const pending = proposals.find((p) => p.status === 'pending') ?? null;
  const decided = proposals.find(
    (p) => p.status === 'approved' || p.status === 'declined',
  ) ?? null;

  const away = priced?.valuation
    ? awayFromMarket(Math.round(object.price * 100), priced.valuation)
    : null;

  // Этап объекта: пока договора нет — этап работы с собственником, а
  // появился — состояние договора. Та же формула, что у доски.
  const objectStage = mandate
    ? (mandate.contract_confirmed ? 'contract' : 'no_contract')
    : object.intake_stage;
  const objectOff = object.publication_state === 'withdrawn'
    ? `Объект завершён: ${stateLabel(object.publication_state, object.withdrawn_reason, object.deal_type as 'rent' | 'sale')}`
    : object.intake_stage === 'lost' && !mandate
      ? `Объект потерян${object.intake_lost_reason ? `: ${object.intake_lost_reason}` : ''}`
      : null;

  const state = stateLabel(object.publication_state, object.withdrawn_reason,
    object.deal_type as 'rent' | 'sale');

  // Пустые строки между фразами схлопываются: с ними описание с house.kg
  // занимало вдвое больше места, чем текста в нём.
  const desc = (object.description ?? '').replace(/\n\s*\n+/g, '\n').trim();

  // ГЛАВНЫЕ ЧЕТЫРЕ-ПЯТЬ, а не всё подряд. Прежде на первом экране
  // стояли семь характеристик одинакового размера, и «год постройки»
  // весил ровно столько же, сколько площадь. Остальное не убрано — оно
  // под «Все параметры», и ни одно поле не потеряно.
  //
  // Только заполненное: прочерк на месте этажа выглядел бы как данные.
  const objectFacts = [
    { label: 'Площадь', value: object.area ? `${String(object.area).replace('.', ',')} м²` : '' },
    { label: 'Комнат', value: object.rooms ? String(object.rooms) : '' },
    { label: 'Этаж', value: object.floor
      ? `${object.floor}${object.floors_total ? ` из ${object.floors_total}` : ''}` : '' },
    { label: 'Район', value: object.zone ?? '' },
    { label: 'Цена за м²', value: object.area
      ? money(Math.round(object.price / object.area), object.currency) : '' },
  ].filter((f) => f.value);

  // Редкое — под раскрытием. Номер дома сюда НЕ попадает намеренно:
  // точный адрес закрыт инвариантом 4 и уже заменён ориентиром в самом
  // адресе, а отдельная строка «дом 113» вернула бы его обратно тому,
  // кому он не положен.
  const extraFacts = [
    { label: 'Вид', value: object.subkind ?? '' },
    { label: 'Участок', value: object.land_area ? `${String(object.land_area).replace('.', ',')} сот.` : '' },
    { label: 'Год постройки', value: object.build_year ? String(object.build_year) : '' },
    { label: 'Тип дома', value: object.building_type ?? '' },
    { label: 'Серия', value: object.serie ?? '' },
    { label: 'Вид коммерции', value: object.commercial_type ?? '' },
    { label: 'Где комната', value: object.room_location ?? '' },
    { label: 'Паркинг', value: object.parking_type ?? '' },
    { label: 'Срок аренды', value: object.rental_term ?? '' },
    { label: 'Город', value: object.city ?? '' },
    { label: 'Область', value: object.region ?? '' },
    { label: 'Микрорайон', value: object.micro_district ?? '' },
  ].filter((f) => f.value);

  return (
    <div className="obj-page">
      <CardRail path={`/cabinet/objects/${object.id}`} back="/cabinet/objects" />
      <FlashToast />
      {/* ШАПКА. Что за объект, сколько стоит и в каком он состоянии —
          тремя строками, а не третью экрана. Цена стоит рядом с
          названием: она важна, но это не второй заголовок. */}
      <header className="obj-head req-top">
        <div>
        <p className="req-eyebrow">
          {object.deal_type === 'sale' ? 'Продажа' : 'Аренда'}
          {' · '}
          {KIND_LABEL[object.kind] ?? object.kind}
          {' · '}
          <span className="tag" data-tone={PUBLICATION_TONE[object.publication_state]}>{stateLabel(object.publication_state, object.withdrawn_reason, object.deal_type as 'rent' | 'sale')}</span>
        </p>
        <div className="obj-title-row">
          <h1 className="req-wish">{object.address}</h1>
          <p className="obj-price">
            {money(object.price, object.currency)}
            {object.deal_type === 'rent' ? <span className="obj-per"> в месяц</span> : null}
          </p>
        </div>
        </div>
        {/* Самое частое действие — в шапке, как у потребности: ниже
            публикации и договора его искали на третьем экране. */}
        {canEdit === true ? (
          <Link className="btn ink" href={`/cabinet/objects/${object.id}/edit`}>
            Редактировать
          </Link>
        ) : null}
      </header>

      <StageBar
        stages={objectStages(!!mandate)}
        current={objectStage}
        offLabel={objectOff}
        id={object.id}
        field="stage"
        action={moveObjectStage}
        canMove={canEdit === true}
      />

      {/* СОСТОЯНИЕ ОДНОЙ СТРОКОЙ, сразу под этапами. Карточку открывают
          чаще не чтобы править, а чтобы решить, можно ли предлагать этот
          объект прямо сейчас. Публикация не повторяется: она стоит меткой
          над названием. */}
      <p className="statusline">
        {statusParts({
          published: object.publication_state === 'published',
          stateLabel: stateLabel(object.publication_state, object.withdrawn_reason,
            object.deal_type as 'rent' | 'sale'),
          publishedAt: object.published_at,
          actualAt: object.actual_at,
          feedGaps,
          mandate: mandate ? {
            kind: mandate.kind === 'exclusive' ? 'exclusive' : 'non_exclusive',
            confirmed: Boolean(mandate.contract_confirmed),
            partner: partnerWords(mandate, object.currency),
          } : null,
          views: viewsTotal(views),
        }).filter((part) => part.text !== state).map((part) => (
          <span key={part.text} className={part.tone === 'plain' ? undefined : part.tone}>
            {part.text}
          </span>
        ))}
      </p>

      {/* ДВЕ КОЛОНКИ, как в карточке Битрикса: слева то, что за объект и
          кто за ним стоит, справа — что с ним делали и что сделать
          дальше. Лента дел раньше лежала в самом низу, под подборами, и
          до неё не доходили: «что нужно сделать» должно стоять рядом с
          объектом, а не после всего остального. */}
      {/* ДВЕ КОЛОНКИ. Слева — что это за объект и кто за ним стоит;
          справа — что с ним делали и что сделать дальше. Узкая колонка
          сведений и широкая рабочая, а не наоборот: сведения читают
          глазами сверху вниз, а в ленте пишут. */}
      <div className="card-split obj-split">
        <aside className="obj-side">
          <section className="obj-panel">
            <h3>Объект</h3>

            {/* СНИМКИ. Были картинкой без ссылки и рядом миниатюр под
                раскрытием: щёлкнуть некуда, а разглядеть планировку
                можно было только уйдя в редактирование. И в карточке, и
                там грузился полный файл — по полтора мегабайта на
                снимок ради двухсот пикселей на экране. */}
            <Gallery photos={object.photos} alt={object.address} />

            <dl className="obj-facts" style={{ marginTop: object.photos.length ? 14 : 0 }}>
              {objectFacts.map((f) => (
                <div key={f.label}>
                  <dt>{f.label}</dt>
                  <dd>{f.value}</dd>
                </div>
              ))}
            </dl>

            {extraFacts.length > 0 ? (
              <details className="obj-more">
                <summary>Все параметры</summary>
                <dl className="obj-rows">
                  {extraFacts.map((f) => (
                    <div key={f.label}>
                      <dt>{f.label}</dt>
                      <dd>{f.value}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            ) : null}

            {/* ОПИСАНИЕ — целиком под раскрытием, а не началом в
                полтораста знаков. Тексты с house.kg идут с пустой
                строкой после каждой фразы; пустые строки схлопываются,
                но и без них полторы тысячи знаков отодвигали контакты
                на второй экран. */}
            {desc ? (
              <details className="obj-more">
                <summary>Показать описание</summary>
                <p className="obj-desc">{desc}</p>
              </details>
            ) : (
              <p className="tbl-note" style={{ marginTop: 12 }}>
                Описания нет. Добавьте его в редактировании — без описания
                объявление не примет площадка и не поймёт коллега.
              </p>
            )}
          </section>

          {/* ВСЕ ЛЮДИ ОБЪЕКТА, каждый со своим телефоном. Чужой контакт
              виден строкой «скрыт»: он есть, но вам не положен
              (инвариант 4), и заводить его второй раз не нужно. */}
          <section className="obj-panel">
            <h3>Контакты</h3>
            <div className="req-client">
              {people.length === 0 ? (
                <p className="req-client-name">
                  <span className="warn">номер собственника не записан</span>
                </p>
              ) : (
                <ul className="people">
                  {people.map((m, i) => (
                    <li key={m.contact_id ?? `hidden-${i}`}>
                      <div>
                        <span className="people-role">{ROLE_RU[m.role] ?? m.role}</span>
                        {m.contact_id ? (
                          <Link className="people-name" href={`/cabinet/contacts/${m.contact_id}`}>
                            {m.name}
                          </Link>
                        ) : (
                          <ContactCell name={null} />
                        )}
                      </div>
                      {m.phone ? (
                        <a className="btn" href={telHref(m.phone)}>{phoneText(m.phone) ?? m.phone}</a>
                      ) : m.contact_id ? (
                        <span className="tbl-note">нет телефона</span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              {canEdit === true ? (
                <AddPerson objectId={object.id} action={addObjectPerson} open={people.length === 0} />
              ) : null}
              <p className="key" style={{ marginTop: 12 }}>
                Ведёт {object.responsible_name ?? '—'}
                {object.created_by_name
                  && object.created_by_name !== object.responsible_name
                  ? ` · завёл ${object.created_by_name}` : ''}
              </p>
              {/* Передать — рядом с тем, кто ведёт, как у потребности.
                  Ниже удаления его не находили, а объекты с house.kg
                  падают на того, кто их завёл, и передают такие чаще
                  всего. */}
              {canEdit === true ? (
                <TransferForm
                  action={transferObject}
                  idField="object_id"
                  idValue={object.id}
                  colleagues={(colleagues ?? []) as Colleague[]}
                  what="объект"
                  warning="Объект и договор перейдут коллеге — вместе с долей listing-агента в комиссии. Редактировать его вы больше не сможете."
                />
              ) : null}
            </div>
          </section>

          {/* ЗАПИСКА ДЛЯ СВОИХ. Показывается ровно тем, кто и так видит
              точный адрес: ведущему агенту, его подтверждённому агентству
              и админу. Это одна тайна и одно право — заводить под неё
              второе правило значит однажды разойтись с первым молча.

              Агент чужого агентства не видит блок вовсе, а не видит его
              пустым: пустая рамка с замком сообщает, что тайна есть, и
              этого уже достаточно, чтобы начать выяснять. */}
          {object.address_exact ? (
            <PrivateNote
              objectId={object.id}
              note={object.private_note}
              canEdit={canEdit === true}
              action={saveObjectNote}
            />
          ) : null}
        </aside>

        <div>
          {/* ОДНА ЛЕНТА вместо двух списков. Записи агентов и звонки
              лежали порознь — «Активности», ниже «Звонки», — и порядок
              событий приходилось восстанавливать глазами по времени.
              Данные при этом остались разными: запись заводит агент,
              звонок происходит сам.

              Звонки показываем только там, где есть открытые контакты:
              «звонков нет» у чужого объекта читалось бы как факт, а это
              незнание (инвариант 4). */}
          <Activities
            entityType="object"
            entityId={object.id}
            rows={(activities ?? []) as ActivityRow[]}
            colleagues={(colleagues ?? []) as Colleague[]}
            calls={calls ?? []}
            callsNote={people.some((m) => m.contact_id) ? undefined
              : people.length === 0
                ? 'Звонки появятся здесь сами, когда к объекту добавят собственника.'
                : 'Звонки видит тот, кто ведёт собственника этого объекта.'}
            moreCalls={moreCalls}
          />
        </div>
      </div>

      {/* Заголовок — ВНУТРИ карточки и с подзаголовком, как на дашборде.
          Половина разделов этой страницы держала заголовок снаружи,
          половина внутри: одинаковые по сути куски выглядели разными
          сущностями. */}
      <div className="card">
        <div className="obj-duo">
        <section>
        <h2>Публикация</h2>

        <div className="factrow">
          <span className="key">На сайте</span>
          <span>{state}{object.published_at ? ` с ${whenDate(object.published_at)}` : ''}</span>
        </div>
        <div className="factrow">
          <span className="key">Актуально на</span>
          <span>{whenOrDash(object.actual_at)}</span>
        </div>
        {object.home_at ? (
          <div className="factrow">
            <span className="key">Главная</span>
            <span>стоит на первом экране сайта с {whenDate(object.home_at)}</span>
          </div>
        ) : null}
        {/* Просмотры считаются с 9 декабря и задним числом не
            добираются: у давних объявлений здесь ноль, и это не
            поломка. */}
        <div className="factrow">
          <span className="key">Просмотры</span>
          <span>{viewsTotal(views)} за неделю</span>
        </div>
        {/* Выгрузка на площадки. Две разные причины не доехать, и обе
            должны быть видны тому, кто может их закрыть: вид объекта,
            который яндексовский фид не берёт, и незаполненные поля, без
            которых объявление не примет MHouse.

            Вид спрашивается у самой выгрузки, а состав незаполненного — у
            того же missingFields, которым пользуется фид MHouse.
            Повторять их списки здесь значило бы однажды написать «не
            попадает» о том, что уже попадает. */}
        {doubt.length > 0 ? (
          <div className="factrow">
            <span className="key">Адрес</span>
            <span className="warn">
              в описании названы другие улицы: {doubt.join(', ')} — проверьте,
              тот ли адрес в карточке
            </span>
          </div>
        ) : null}
        <div className="factrow">
          <span className="key">Площадки</span>
          {/* Привезённое с house.kg назад не уходит, и перечень пробелов
              здесь был бы вредным советом: заполни агент их все, объявление
              на площадку всё равно не поедет — оно там уже стоит. */}
          {fromHouse(object.source) ? (
            <span>привезён с house.kg — второй раз туда не уходит</span>
          ) : feedGaps.length === 0 ? (
            <span>всё заполнено</span>
          ) : (
            <span className="warn">
              не хватает: {feedGaps.join(', ')}
              {canEdit === true ? (
                <>
                  {' · '}
                  <Link href={`/cabinet/objects/${object.id}/edit`}>заполнить</Link>
                </>
              ) : null}
            </span>
          )}
        </div>
        {/* Сверка со своим объявлением на площадке, раз в сутки. */}
        {object.house_checked_at ? (
          <div className="factrow">
            <span className="key">house.kg</span>
            <span className={object.house_gap ? 'warn' : undefined}>
              {object.house_gap === 'off'
                ? 'объявление там уже снято. Если объект в силе, нажмите «Подтвердить актуальность», если нет — снимите его'
                : object.house_gap === 'up'
                  ? object.withdrawn_reason === 'unconfirmed'
                    ? 'там ещё висит, а у нас снят без подтверждения. Если в силе, опубликуйте снова, если нет — снимите и там'
                    : 'у нас объект снят, а там ещё висит: снимите и там'
                  : object.house_gap === 'price'
                    ? `другая цена: ${money(object.house_price, object.currency)}, у нас ${money(object.price, object.currency)}`
                    : 'расхождений нет'}
              {' · '}
              <a href={`https://www.house.kg/details/${object.id.slice(3)}`}
                 target="_blank" rel="noopener noreferrer">открыть</a>
              <span className="tbl-note"> сверено {whenOrDash(object.house_checked_at)}</span>
            </span>
          </div>
        ) : null}
        {/* Что произошло с выгрузкой на самом деле. Строка выше говорит,
            ГОДИТСЯ ли объект; эта — УХОДИЛ ли он и забирал ли кто-нибудь
            файл. До этого кабинет не знал ни того ни другого, и ответить
            «наше объявление уже на house.kg?» можно было только сходив
            туда руками.

            «ЗАБИРАЛИ», А НЕ «ПЛОЩАДКА ЗАБИРАЛА». Фид открыт всем, и
            приходят по нему не только площадки: 3 декабря 2026 владелец
            отправил ссылку в WhatsApp, мессенджер пошёл строить превью —
            и эта строка объявила, что фид забрала площадка, которая не
            приходила ни разу. Теперь рядом стоит имя забравшего, и
            решает человек, а не наша догадка. */}
        {exported ? (
          <div className="factrow">
            <span className="key">MHouse</span>
            {exported.exportedAt && exported.status === 'exported' ? (
              <span>
                в выгрузке с{' '}
                {whenDate(exported.exportedAt)}
                {exported.lastPullAt
                  ? ` · фид забирали ${whenOrDash(exported.lastPullAt)}${puller(exported.lastPullAgent)}`
                  : ' · но фид ещё ни разу никто не забирал'}
              </span>
            ) : exported.lastPullAt ? (
              <span className="tbl-note">
                в выгрузку не уходил; фид забирали {whenOrDash(exported.lastPullAt)}
                {puller(exported.lastPullAgent)}
              </span>
            ) : (
              <span className="tbl-note">
                файл ещё никто не забирал: возможно, ссылку не передавали
              </span>
            )}
          </div>
        ) : null}
        {exported?.exportedAt && exported.status === 'exported' ? (
          <p className="tbl-note" style={{ marginTop: 4 }}>
            Файл забрали, но вышло ли объявление, знает только площадка.
          </p>
        ) : null}
        {object.publication_state === 'published' && !inFeed(object.kind) ? (
          <div className="factrow">
            <span className="key">Яндекс</span>
            <span className="tbl-note">коммерческую недвижимость пока не выгружаем</span>
          </div>
        ) : null}
        {canEdit === true ? (
          <ObjectActions
            part="publication"
            objectId={object.id}
            dealType={object.deal_type as 'rent' | 'sale'}
            publicationState={object.publication_state}
            activeMandateId={mandate?.id ?? null}
            canEdit={canEdit === true}
            holders={holders}
            feedGaps={feedGaps}
            onHome={isAdmin ? Boolean(object.home_at) : null}
          />
        ) : null}
        </section>

        <section>
        <h2>Договор</h2>
        <div className="factrow">
          <span className="key">Условия</span>
          {mandate ? (
            <>
              <span>{mandate.kind === 'exclusive' ? 'эксклюзив' : 'неэксклюзив'}
                {mandate.valid_to ? ` до ${whenDate(mandate.valid_to)}` : ''}</span>
              {!mandate.contract_confirmed ? (
                <span className="warn">устно, без бумаги</span>
              ) : null}
            </>
          ) : (
            <span className="warn">не заключён</span>
          )}
        </div>
        {/* Комиссия и доля партнёра — условие, ради которого коллега и
            открывает чужую карточку. Суммы индикативны: считаются от
            текущей цены, а не от цены сделки. */}
        {mandate ? (
          <>
            <div className="factrow">
              <span className="key">Комиссия</span>
              <span>{money(mandate.commission_total, object.currency)}</span>
            </div>
            <div className="factrow">
              <span className="key">Партнёру</span>
              {partnerWords(mandate, object.currency)
                ? <span>{partnerWords(mandate, object.currency)}</span>
                : <span className="warn">не указано</span>}
            </div>
          </>
        ) : null}
        {/* Договор — формой прямо здесь, под строкой о нём: заключение,
            условия и подтверждение. Их называют один раз и иногда
            уточняют, а ради уточнения незачем расторгать договор и
            заключать заново. */}
        {canEdit === true ? (
          <>
            <MandateForm
              objectId={object.id}
              dealType={object.deal_type as 'rent' | 'sale'}
              price={object.price}
              currency={object.currency}
              mandate={mandate ? {
                id: mandate.id,
                kind: mandate.kind,
                valid_to: mandate.valid_to,
                document_url: mandate.document_url,
                contract_confirmed: mandate.contract_confirmed === 1,
                commission_percent: mandate.commission_percent,
                partner_rate: mandate.partner_rate,
                partner_fee: mandate.partner_fee_minor === null
                  ? null : mandate.partner_fee_minor / 100,
              } : null}
            />
            <ObjectActions
              part="mandate"
              objectId={object.id}
              dealType={object.deal_type as 'rent' | 'sale'}
              publicationState={object.publication_state}
              activeMandateId={mandate?.id ?? null}
              canEdit={canEdit === true}
              holders={holders}
              feedGaps={feedGaps}
            />
          </>
        ) : null}
        </section>
        </div>
        {/* Кому правка закрыта — один раз на оба раздела: к кому идти. */}
        {canEdit === true ? null : (
          <ObjectActions
            part="publication"
            objectId={object.id}
            dealType={object.deal_type as 'rent' | 'sale'}
            publicationState={object.publication_state}
            activeMandateId={mandate?.id ?? null}
            canEdit={false}
            holders={holders}
            feedGaps={feedGaps}
          />
        )}
      </div>

      {/* ПРОВЕРКА ПО ПЛОЩАДКАМ.
          Ради неё и собирался индекс рынка. «Проверен» — обещание, и
          проверяемо оно ровно здесь: объект, который уже висит на
          площадке под другой ценой или от другого продавца, виден
          агенту до того, как карточка уйдёт в работу.

          Утверждения «это тот же объект» тут нет и не будет: доказать
          его нечем, а ошибка обвиняет агента в перепосте чужого. Поэтому
          «похоже» и список совпавших признаков — решает человек. */}
      <div className="card">
        <div className="head">
          <h2>Проверка по площадкам</h2>
          <p className="key">Цена против рынка и похожие объявления</p>
        </div>

        {/* Когда считали — рядом с самим ответом: «на 76% выше рынка»
            без даты не отличить от сегодняшнего, а рынок за неделю
            уходит. Кнопка рядом, потому что первое желание при
            несогласии с числом — пересчитать. */}
        {marketAt ? (
          <div className="key market-at">
            <span>Посчитано {activityWhen(marketAt)}</span>
            <form action={recountMarket}>
              <input type="hidden" name="id" value={object.id} />
              <button type="submit" className="ghost">пересчитать</button>
            </form>
          </div>
        ) : (
          /* Рынок ещё не считали. Раньше он считался прямо здесь, и
             агент ждал секунд десять, глядя на пустую страницу. Теперь
             считает расписание, а пока — прямая речь: видно, что это
             не поломка, и видно, что делать, если нужно сейчас. */
          <div className="key market-at">
            <span>
              Рынок по этому объекту ещё не считали — расписание досчитает
              в течение часа.
            </span>
            <form action={recountMarket}>
              <input type="hidden" name="id" value={object.id} />
              <button type="submit" className="ghost">посчитать сейчас</button>
            </form>
          </div>
        )}

        {/* ПРЕДЛОЖЕНИЕ ПО ЦЕНЕ — первым, причины под ним.
            Агент открывает карточку перед разговором с собственником, и
            ему нужен вывод, а не чтение. Причины тут же, строкой ниже:
            вывод без них — то же «надо снижать», от которого уходим. */}
        <div className="advice">
          {advice.verdict === 'cut' && advice.priceMinor ? (
            <p className="warn">
              <strong>Предложение: снизить до {money(advice.priceMinor / 100, object.currency)}</strong>
            </p>
          ) : advice.verdict === 'hold' ? (
            <p className="ok"><strong>Цена держится</strong></p>
          ) : null}

          {/* Отправленное предложение — вместо кнопки: двух открытых
              вопросов об одной цене быть не может, иначе собственник
              согласится на ту ссылку, которую откроет первой. */}
          {pending ? (
            <p className="key">
              Отправлено собственнику{' '}
              {pending.opened_at ? '· ссылку открыли' : '· ссылку ещё не открывали'}
              {' · '}
              <a href={`/ru/cena/${pending.token}`} target="_blank" rel="noreferrer">
                посмотреть ссылку
              </a>
            </p>
          ) : decided ? (
            <p className="key">
              {decided.status === 'approved'
                ? `Собственник согласился ${whenOrDash(decided.decided_at ?? '')}`
                : `Собственник отказался ${whenOrDash(decided.decided_at ?? '')}`}
            </p>
          ) : advice.verdict === 'cut' && advice.priceMinor && canEdit ? (
            <ProposePrice objectId={object.id} priceMinor={advice.priceMinor}
                          reasons={advice.reasons} />
          ) : null}

          {/* КОМУ ЗВОНИТЬ. Число «подходит 7 заявок» без имён остаётся
              похвальбой: агент кивнул и ничего не сделал, потому что
              непонятно, кому. Имена — за общим предикатом видимости;
              где имя скрыто, остаётся сама заявка со своими условиями. */}
          {demand && demand.top.length > 0 ? (
            <details className="fits">
              <summary>Кому подходит сейчас — {demand.fits}</summary>
              <ul className="fits-list">
                {demand.top.map((r) => (
                  <li key={r.id}>
                    <Link href={`/cabinet/requirements/${r.id}`}>
                      {r.client_name ?? 'заявка'}
                    </Link>
                    {r.budget_max ? (
                      <span className="mono"> · до {money(r.budget_max, r.budget_currency)}</span>
                    ) : <span className="hint"> · бюджет не назван</span>}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          {advice.reasons.length > 0 ? (
            <ul className="advice-why">
              {advice.reasons.map((r) => <li key={r}>{r}</li>)}
            </ul>
          ) : null}
        </div>

        {away !== null && priced?.valuation ? (
          <p>
            Цена{' '}
            {away === 0 ? <strong>в рынке</strong>
              : <strong>{away > 0 ? `на ${away}% выше рынка` : `на ${-away}% ниже рынка`}</strong>}
            {' '}— по {priced.valuation.basis.count} похожим объявлениям house.kg,
            середина {money(priced.valuation.midMinor / 100, object.currency)} —{' '}
            <Link href={`/cabinet/assistant?deal=${object.deal_type}&kind=${object.kind}&city=${encodeURIComponent(object.city)}&rooms=${object.rooms ?? ''}&area=${object.area ?? ''}&cur=${object.currency}${object.zone ? `&zone=${encodeURIComponent(object.zone)}` : ''}`}>
              смотреть весь расчёт
            </Link>.
          </p>
        ) : priced && priced.valuation === null ? (
          <p className="tbl-note">
            Цену сравнить не с чем:{' '}
            {priced.reason === 'мало похожих'
              ? `похожих объявлений нашлось ${priced.pool}, а считать можно от пяти`
              : 'в индексе нет объявлений этого вида в этом городе'}.
          </p>
        ) : null}

        {lookalikes === null ? (
          <p className="tbl-note">Индекс рынка сейчас недоступен — проверка не выполнялась.</p>
        ) : !lookalikes.comparable ? (
          <p className="tbl-note">
            Объекты этого вида обход площадки не собирает — сравнивать не с чем.
          </p>
        ) : lookalikes.found.length === 0 ? (
          <p className="ok">Похожих объявлений на house.kg не нашлось.</p>
        ) : (
          <>
            {lookalikes.found.some((r) => r.ours) ? (
              <p className="ok">
                Это объявление на house.kg подано нами же. Расхождения ниже —
                наша собственная несогласованность: в кабинете одно, в нашем
                объявлении другое.
              </p>
            ) : null}
            {lookalikes.found.some((r) => !r.ours) ? (
              <p className="warn">
                Похоже, этот объект висит на house.kg и у кого-то ещё —{' '}
                {lookalikes.found.filter((r) => !r.ours).length === 1
                  ? 'одно объявление'
                  : `объявлений: ${lookalikes.found.filter((r) => !r.ours).length}`}.
                Это не доказательство: совпасть могут и две разные квартиры в
                одном доме. Смотрите признаки и решайте сами.
              </p>
            ) : null}
            {lookalikes.found.slice(0, 3).map((r) => (
              <div key={r.candidate.id} className="row" style={{ marginTop: 8, display: 'block' }}>
                <p>
                  {r.ours ? <span className="tag">наше</span> : null}{' '}
                  <Link className="crm-link-out" href={r.candidate.url} target="_blank"
                    rel="noopener noreferrer nofollow">
                    {r.candidate.address ?? 'объявление на house.kg'}
                  </Link>
                </p>
                <p className="tbl-note">Совпало: {r.signals.join(' · ')}</p>
                <p className="tbl-note">
                  Расходится:{' '}
                  {r.differences.map((d) => `${d.what} — у нас ${d.ours}, там ${d.theirs}`).join('; ')}
                </p>
              </div>
            ))}
          </>
        )}
      </div>

      {/* Обработка снимков: свет и стирание лишнего. Блок для того, кто
          отвечает за объект, — он же и отвечает за то, что стёр. */}
      {canEdit === true && object.photos.length > 0 ? (
        <details className="card obj-fold">
          <summary>Обработка снимков — свет и стирание лишнего</summary>
          <PhotoEditor
              objectId={object.id}
              photos={object.photos.map((url) => ({
                url,
                edit: object.edits.find((e) => e.url === url),
              }))}
            />
        </details>
      ) : null}

      {/* Переходы между комнатами: расставляет их агент, и только он
          знает, где в этой квартире дверь. Блок появляется, когда
          панорам стало две — ходить до этого некуда. */}
      {canEdit === true && object.panoramas.length > 1 ? (
        <>
          <div className="card">
            <div className="head">
              <h2>Переходы в туре</h2>
              <p className="key">Из какой панорамы куда можно перейти</p>
            </div>
            <TourEditor objectId={object.id} panoramas={object.panoramas} />
          </div>
        </>
      ) : null}

      <h2>Подборы ({rows.length})</h2>

      {rows.length === 0 ? (
        <p className="empty">По этому объекту подборов пока нет.</p>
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
              <ContactCell name={m.client_name} />
              <span className="key">бюджет</span>
              <span>
                {/* Бюджет — в валюте клиента, комиссия ниже — в валюте объекта. */}
                {money(m.budget_min, m.budget_currency)} – {money(m.budget_max, m.budget_currency)}
              </span>
              {m.rooms_wanted?.length ? (
                <>
                  <span className="key">комнат</span>
                  <span>{m.rooms_wanted.join(', ')}</span>
                </>
              ) : null}
            </div>
            <div className="row" style={{ marginTop: 6 }}>
              <span className="key">ведёт</span>
              <span>{m.closing_agent_name ?? '—'}</span>
              <span className="key">показ</span>
              <span>{whenOrDash(m.showing_at)}</span>
              <span className="key">комиссия</span>
              <span>
                {money(m.commission_total, object.currency)}
                {m.deal_status !== 'closed' ? ' (индикативно)' : ''}
              </span>
              {m.deal_id ? (
                <span className="tag">сделка: {m.deal_status}</span>
              ) : null}
            </div>
            {m.rejection_reason ? (
              <div className="row" style={{ marginTop: 6 }}>
                <span className="key">причина отказа</span>
                <span>{m.rejection_reason}</span>
              </div>
            ) : null}
            <div className="row" style={{ marginTop: 6 }}>
              <Link href={`/cabinet/requirements/${m.requirement_id}`}>к потребности →</Link>
              {m.deal_id ? (
                <Link href={`/cabinet/deals/${m.deal_id}`}>к сделке →</Link>
              ) : m.match_status !== 'rejected' ? (
                <StartDealButton
                  matchId={m.match_id}
                  objectId={object.id}
                  requirementId={m.requirement_id}
                />
              ) : null}
            </div>
          </div>
        ))
      )}

      <h2>Создать подбор</h2>
      <CreateMatchForm
        fixed="object"
        fixedValue={object.id}
        options={options}
        back={`/cabinet/objects/${object.id}`}
        emptyHint="Нет открытых потребностей с подходящим типом сделки, под которые этот объект ещё не подобран."
      />

      {/* Подбор — для тех, кто уже в базе. А позвонивший по этому
          объявлению в ней ещё не числится: ссылка заводит потребность
          с уже проставленным объектом, чтобы не искать руками то, что
          открыто на экране. */}
      <p className="statusline" style={{ marginTop: 12 }}>
        <Link href={`/cabinet/requirements/new?object=${object.id}`}>
          Завести потребность по звонку с этого объявления →
        </Link>
      </p>

      {/* Удаление — отдельной строкой в самом низу страницы и
          только админу: это не продолжение действий, а выход из них. */}
      {isAdmin ? (
        <div className="actions danger-row">
          <DeleteObject objectId={object.id} address={object.address} />
          <span className="key">
            Удаляет объект насовсем. Ушедший с рынка объект лучше завершить —
            он останется в завершённых.
          </span>
        </div>
      ) : null}
    </div>
  );
}
