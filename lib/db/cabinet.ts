import 'server-only';
import { cache } from 'react';
import { isStubName } from '@/lib/call-name';
import { all, holders, jsonArray, one } from './sql';
import { requireAgent } from './session';
import { fromMinor } from './money';
import { commissionShares, partnerNamed, commissionTotal, parseRule, partnerAmount } from './commission';
import { panoramasFrom } from './panoramas';
import { editsFrom } from './photo-edits';
import {
  addressColumn, addressExact, contactVisible, dealParty, objectEditable,
} from './visibility';
import { publicPlace } from '../address';
import { streetPatterns } from '../street-renames';
import { normalizePhone, searchText } from './normalize';
import { captionsFrom } from '../photo-captions';
import { EXPORT_LIMIT, PAGE_SIZE } from '../list-params';
import { looksLikeSameName, nameKey } from '../contact-match';
import { missingFields, type FeedCandidate } from '../mhouse-feed';
import { fromHouse } from './house-import';
import { HOUSE_GAP, HOUSE_PRICE, type HouseGap } from '../house-gap';
import {
  judge, nearNote, type Criterion, type MatchObject,
  type Requirement as MatchRequirement,
} from '../match/requirement';
import { usdRate } from './fx';
import { maskPhones, nameWithoutPhone } from '../requirement-title';
import { TASK_KINDS } from '../activity-kinds';
import { HAS_MANY_FINDS, MANY_FINDS, type Find } from '../track-finds';

/**
 * Запросы кабинета: списки и карточки.
 *
 * В Postgres это были пятнадцать представлений поверх RLS. Представление
 * описывало СОСТАВ, а видимость обеспечивала политика, поэтому в самом
 * тексте представления условий доступа почти не было.
 *
 * Здесь политик нет, и видимость живёт в запросе — предикатами из
 * visibility.ts. Соглашение оттуда действует и тут: ?1 это всегда текущий
 * агент, остальное с ?2.
 *
 * Скрытый контакт отдаётся как null, а не пропадает вместе со строкой. Это
 * прямое требование инварианта 4 в UI: агент должен видеть, что объект
 * ведёт коллега, и не видеть, кто собственник, — а не получать пустой
 * список, из которого непонятно, есть объект или нет.
 */

type Params = (string | number)[];



/**
 * Окно страницы.
 *
 * Числа подставляются в текст запроса, а не параметрами: индексы ?n в этих
 * запросах считаются вручную, и ещё два сдвинули бы всю нумерацию. Оба
 * значения целые и обрезаны по границам, подставить через них нечего.
 *
 * Верхняя граница размера страницы — EXPORT_LIMIT, выгрузка в CSV:
 * файл должен содержать весь список, а не его первую страницу. Страницы
 * кабинета просят двадцать, и граница защищает не от злого умысла, а от
 * случайного большого числа в адресе: размер приходит из кода, а не из
 * строки запроса.
 */
function limitOffset(page?: number | null, perPage?: number | null) {
  const size = Math.min(Math.max(Math.trunc(perPage ?? PAGE_SIZE) || PAGE_SIZE, 1), EXPORT_LIMIT);
  const p = Math.min(Math.max(Math.trunc(page ?? 1) || 1, 1), 100_000);
  return `limit ${size} offset ${(p - 1) * size}`;
}

/** Страница списка: сами строки и сколько их всего под фильтром. */
export type Page<T> = { rows: T[]; total: number };

/**
 * Порядок строк списка.
 *
 * Белый список колонок — единственное место, где имя из адреса
 * превращается в SQL. Неизвестное имя молча заменяется порядком по
 * умолчанию: подставить в запрос то, что пришло из браузера, нельзя.
 *
 * Колонки, закрытые инвариантом 4 (имя собственника, имя клиента), в
 * списки не входят намеренно: порядок строк выдал бы то, что скрыто в
 * самой ячейке.
 *
 * ТЕКСТОВЫЕ колонки сортируются по нормализованному виду, а не по самому
 * тексту. Причина та же, что у поиска: SQLite сравнивает строки побайтно,
 * и для кириллицы это значит, что ВСЕ заглавные идут перед всеми
 * строчными. Проверено запросом к боевой базе: «Абрамов, Орозов, Яковлев,
 * абрамов, яковлев» — то есть контакт, записанный строчными, уезжает в
 * конец списка после «Яковлева». `collate nocase` не помогает: он тоже
 * знает только латиницу.
 */
function orderBy(
  columns: Record<string, string>,
  fallback: string,
  sort?: string | null,
  dir?: 'asc' | 'desc',
) {
  const col = sort && Object.prototype.hasOwnProperty.call(columns, sort)
    ? columns[sort]
    : null;
  if (!col) return `order by ${fallback}`;
  return `order by ${col} ${dir === 'asc' ? 'asc' : 'desc'}`;
}


/**
 * ЦЕНА, СВЕДЁННАЯ К СОМУ — чтобы порядок не врал.
 *
 * Цена лежит числом, валюта — отдельной колонкой, и сортировка по числу
 * складывала доллары с сомами в одну кучу: объект за 800 USD оказывался
 * «дешевле», чем за 200 823 KGS, хотя дороже втрое.
 *
 * Курс берётся из своей таблицы, которую суточная задача забирает у
 * Нацбанка. Вписать его в код было нельзя: тогда однажды сортировали бы
 * по позапрошлогоднему курсу и не узнали бы об этом.
 *
 * ТОЛЬКО ДЛЯ ПОРЯДКА И СРАВНЕНИЯ. Деньги, которые кому-то причитаются,
 * этим не считаются: комиссия по инварианту 3 фиксируется при закрытии
 * сделки в валюте сделки, и пересчёт её курсом дня означал бы, что
 * причитающаяся сумма меняется сама собой каждую ночь.
 *
 * Курса на валюту нет — остаётся само число, то есть прежний,
 * перемешанный порядок. Это хуже верного, но лучше NULL: тот собрал бы
 * все валютные строки с одного края, и список стал бы бессмысленным
 * вместо неточного. Курс и его дату страница показывает рядом, так что
 * молчащая суточная задача видна глазом, а не только по странному
 * порядку.
 */
const inSom = (amount: string, currency: string) => `(${amount} * coalesce(
    case ${currency}
      when 'KGS' then 1
      else (select som_per_unit from fx_rates where code = ${currency})
    end, 1))`;

/** Кто спрашивает. Один вызов на запрос, а не на строку. */
async function asker() {
  const agent = await requireAgent();
  return {
    id: agent.id,
    admin: agent.role === 'admin',
    // Агентство — только ПОДТВЕРЖДЁННОЕ: заявить его агент может сам, и
    // без подтверждения админом оно не открывает ничего (та же тройка
    // условий, что у инварианта 4).
    orgId: agent.org_confirmed === 1 ? agent.organization_id : null,
  };
}

/** Кто смотрит — для решения, показывать точный адрес или ориентир. */
type Asker = { id: string; admin: boolean; orgId: string | null };

/** Объект глазами запроса: кто его ведёт и в каком он агентстве. */
type Kept = {
  address: string;
  landmark?: string | null;
  zone?: string | null;
  city?: string | null;
  keeper_id?: string | null;
  keeper_org?: string | null;
  keeper_org_ok?: number | null;
};

/**
 * Адрес объекта для этого агента: точный или ориентир.
 *
 * Тем же правилом, что в lib/db/visibility.ts (addressExact), но в коде:
 * доска и подбор собирают запрос из кусков с позиционными «?», а
 * предикат доступа написан на нумерованных ?1 — смешивать их в одном
 * запросе значит однажды подставить чужое значение в условие.
 */
function shownAddress(me: Asker, row: Kept): string {
  const own = me.admin
    || row.keeper_id === me.id
    || (me.orgId !== null && row.keeper_org === me.orgId && row.keeper_org_ok === 1);

  return own ? row.address : publicPlace(row);
}

// ---------------------------------------------------------------------------
// Контакты
// ---------------------------------------------------------------------------

export type ContactListItem = {
  id: string;
  kind: string;
  name: string;
  telegram: string | null;
  source: string | null;
  company: string | null;
  lead_source: string | null;
  roles: string[];
  note: string | null;
  created_at: string;
  owner_agent_id: string;
  owner_name: string | null;
  mine: boolean;
  phones: string | null;
  objects_count: number;
  requirements_count: number;
  open_requirements: number;
};

export async function contactList(
  search?: string | null,
  sort?: string | null,
  dir?: 'asc' | 'desc',
  page?: number | null,
  role?: string | null,
  perPage?: number | null,
  /** mine — кого привёл я; open — у кого есть потребность в работе. */
  /** lead — откуда пришёл: код источника, 'none' — не записано. */
  only: { mine?: boolean; open?: boolean; lead?: string | null } = {},
): Promise<Page<ContactListItem>> {
  const me = await asker();
  const visible = contactVisible('c', me.id, me.admin);

  const params: Params = [me.id, ...visible.params.slice(1)];
  let filter = '';

  if (search?.trim()) {
    // По нормализованной колонке, а не по lower(c.name): lower() в SQLite
    // не приводит кириллицу, и поиск «орозов» не находил «Орозов».
    const text = search.trim();
    // Тем же приведением, что и колонка: в базе девять цифр без кода
    // страны, а набирают «0555 10 20 35». По сырым цифрам такой номер
    // не находился.
    const digits = normalizePhone(text);

    // Условие по телефону добавляется ТОЛЬКО когда в запросе есть цифры.
    // Иначе `digits` пусто, шаблон превращается в `%%`, и он совпадает с
    // любым номером — поиск по имени отдавал всех, у кого есть телефон.
    filter = digits.length >= 3
      ? 'and (c.search_text like ?2 or exists (select 1 from contact_phones cp'
        + ' where cp.contact_id = c.id and cp.phone_normalized like ?3))'
      : 'and c.search_text like ?2';

    params.push(`%${searchText(text)}%`);
    if (digits.length >= 3) params.push(`%${digits}%`);
  }

  // Роль — внутри JSON-массива ролей. Отбор здесь, а не на странице: иначе
  // фильтровалась бы только текущая страница, и счётчик врал бы.
  if (role?.trim()) {
    filter += ` and c.roles like ?${params.length + 1}`;
    params.push(`%"${role.trim()}"%`);
  }

  if (only.lead === 'none') filter += ' and c.lead_source is null';
  else if (only.lead) {
    filter += ` and c.lead_source = ?${params.length + 1}`;
    params.push(only.lead);
  }

  if (only.mine) filter += ' and c.owner_agent_id = ?1';
  // То же условие, что у числа «в работе» в строке списка.
  if (only.open) {
    filter += ` and exists (select 1 from requirements r where r.contact_id = c.id
                 and r.status not in ('closed', 'lost'))`;
  }

  const rows = await all<Omit<ContactListItem, 'roles' | 'mine'> & {
    roles: string; mine: number; total_count: number;
  }>(
    `select c.id, c.kind, c.name, c.telegram, c.source, c.company, c.lead_source,
            c.roles, c.note,
            c.created_at, c.owner_agent_id,
            ag.full_name as owner_name,
            count(*) over () as total_count,
            (c.owner_agent_id = ?1) as mine,
            (select group_concat(cp.phone, ', ') from contact_phones cp
              where cp.contact_id = c.id) as phones,
            (select count(*) from object_ownerships oo where oo.contact_id = c.id)
              as objects_count,
            (select count(*) from requirements r where r.contact_id = c.id)
              as requirements_count,
            (select count(*) from requirements r where r.contact_id = c.id
               and r.status not in ('closed', 'lost')) as open_requirements
       from contacts c
       left join agents ag on ag.id = c.owner_agent_id
      where ${visible.sql} ${filter}
      ${orderBy({
        // По нормализованной колонке: см. пояснение к orderBy.
        name: 'c.search_text',
        objects: 'objects_count',
        requirements: 'requirements_count',
        source: 'coalesce(c.lead_source, c.source)',
      }, 'c.created_at desc', sort, dir)} ${limitOffset(page, perPage)}`,
    ...params,
  );

  return {
    total: rows[0]?.total_count ?? 0,
    rows: rows.map((r) => ({
      ...r,
      roles: jsonArray<string>(r.roles),
      mine: r.mine === 1,
    })),
  };
}

/** Объекты контакта: что он продаёт или сдаёт. */
export async function contactObjects(contactId: string) {
  const me = await asker();
  const visible = contactVisible('c', me.id, me.admin);

  // Сделка и договор — из самой базы. Их здесь не было, страница приводила
  // тип силой, и у каждого собственника любой объект был подписан
  // «аренда, нет договора».
  const rows = await all<{
    object_id: string; ownership_role: string; share: number | null;
    address: string; deal_type: string; price: number; currency: string;
    publication_state: string; withdrawn_reason: string | null;
    active_mandate_id: string | null; confirmed: number | null;
  }>(
    `select oo.object_id, oo.role as ownership_role, oo.share,
            o.address, o.deal_type, o.price_minor / 100.0 as price, o.currency,
            o.publication_state, o.withdrawn_reason,
            m.id as active_mandate_id, m.contract_confirmed as confirmed
       from object_ownerships oo
       join objects o on o.id = oo.object_id
       join contacts c on c.id = oo.contact_id
       left join mandates m on m.object_id = o.id and m.status = 'active'
      where oo.contact_id = ?2 and ${visible.sql}
      order by o.created_at desc`,
    me.id, contactId,
  );

  return rows.map(({ confirmed, ...r }) => ({
    ...r, contract_confirmed: confirmed === null ? null : confirmed === 1,
  }));
}

/**
 * Возможные дубликаты: записи с похожим именем у того же агента.
 *
 * По номеру дубликатов быть не может — номер уникален глобально, — поэтому
 * ищем по имени. Это подсказка, а не утверждение: решает агент.
 */
export async function contactDuplicates(): Promise<Array<{
  a_id: string; a_name: string; b_id: string; b_name: string;
}>> {
  const me = await asker();

  // Сравнение общее с duplicatesOf — `looksLikeSameName`. Отдельное
  // правило здесь означало бы, что список пар и подсказка на карточке
  // расходятся: в одном месте дубликат есть, в другом нет.
  const mine = await all<{ id: string; name: string }>(
    `select id, name from contacts where owner_agent_id = ?1
      order by name limit ${DUPLICATE_SCAN_LIMIT}`,
    me.id,
  );

  // Перебор только внутри групп по фамилии: без этого на тысяче контактов
  // вышло бы полмиллиона сравнений ради пятидесяти строк.
  const bySurname = new Map<string, Array<{ id: string; name: string }>>();
  for (const c of mine) {
    /* ЗАГЛУШКИ В СРАВНЕНИИ НЕ УЧАСТВУЮТ. «Без имени» стоит у 3816
       контактов, и для этого перебора они все — однофамильцы: группа по
       ключу «без» набирала полсотни пар из одних заглушек и выбирала
       квоту целиком, так что настоящие дубликаты до списка не доходили.
       Хуже того, окно в тысячу имён отсортировано по имени и упиралось в
       ту же «Б»: у агента с 5213 контактами в него попадало 375 заглушек,
       а всё, что по алфавиту дальше, не проверялось вовсе. */
    if (isStubName(c.name)) continue;
    const key = nameKey(c.name).split(' ')[0] ?? '';
    if (!key) continue;
    const group = bySurname.get(key);
    if (group) group.push(c); else bySurname.set(key, [c]);
  }

  const pairs: Array<{ a_id: string; a_name: string; b_id: string; b_name: string }> = [];
  for (const group of bySurname.values()) {
    for (let i = 0; i < group.length && pairs.length < 50; i++) {
      for (let j = i + 1; j < group.length && pairs.length < 50; j++) {
        const a = group[i]!;
        const b = group[j]!;
        if (looksLikeSameName(a.name, b.name)) {
          pairs.push({ a_id: a.id, a_name: a.name, b_id: b.id, b_name: b.name });
        }
      }
    }
  }
  return pairs;
}

// ---------------------------------------------------------------------------
// Объекты
// ---------------------------------------------------------------------------

export type ObjectListItem = {
  id: string;
  kind: string;
  deal_type: 'rent' | 'sale';
  address: string;
  zone: string | null;
  rooms: number | null;
  area: number | null;
  floor: number | null;
  price: number;
  currency: string;
  publication_state: string;
  withdrawn_reason: string | null;
  published_at: string | null;
  actual_at: string;
  created_at: string;
  mandate_id: string | null;
  contract_confirmed: boolean;
  listing_agent_id: string | null;
  listing_agent_name: string | null;
  owner_name: string | null;
  /** Телефон собственника — по тому же правилу видимости, что и имя. */
  owner_phone: string | null;
  /** Снимки объекта: в списке нужен только первый. */
  photos: string[];
  organization_name: string | null;
  /** Кто ведёт объект: listing-агент активного мандата, иначе — автор. */
  responsible_name: string | null;
  responsible_org_name: string | null;
  /** Подборов по объекту. */
  matches_count: number;
  /** Комиссия по правилу мандата от текущей цены. Всегда индикативна. */
  commission_total: number | null;
  can_edit: boolean;
  leads_new: number;
  /** Сколько получит агент, который приведёт покупателя. Пусто — условие не названо. */
  partner_amount: number | null;
  /** Названный процент от сделки. */
  partner_rate: number | null;
  /** Или названная сумма. Пусты оба — условие не названо. */
  partner_fee_minor: number | null;
  /**
   * Чего не хватает объявлению для house.kg. Пусто — уйдёт.
   *
   * Готовым списком, а не полутора десятками колонок, из которых он
   * считается: списку они нужны только ради этой строки, и вынеси их
   * наружу — счёт пробелов разошёлся бы со счётом карточки и фида.
   * Считает тот же missingFields, которым строится сам фид.
   */
  feed_gaps: string[];
  /**
   * Объявление привезено с house.kg и назад туда не уходит.
   *
   * Отдельно от feed_gaps, потому что это другое утверждение: пробелов в
   * карточке может не быть вовсе, а на площадку объявление всё равно не
   * поедет — оно там уже стоит. Заполнять агенту нечего, и говорить ему
   * «не хватает» было бы неправдой.
   */
  on_house: boolean;
  /** Чем расходится со своим объявлением на house.kg. */
  house_gap: HouseGap | null;
};

export type ObjectSource = 'mine' | 'org' | 'others' | 'all';

/**
 * Какую часть списка показывать.
 *
 * 'active' — то, с чем идёт работа: архив скрыт. Архивных со временем
 * становится больше живых, и список превращается в кладбище, по которому
 * приходится искать глазами.
 *
 * 'closed' — завершённые сделки, и только они. Пауза и расторгнутый мандат
 * сюда НЕ попадают, хотя тоже лежат в архиве: по паузе работа продолжится,
 * а мандат можно перезаключить. Завершение — единственное, что кончилось.
 *
 * 'all' — всё подряд: нужно, когда состояние выбрано фильтром явно.
 */
export type ObjectView = 'active' | 'closed' | 'all';

/** Исходы сделки — то, что считается завершённым. */
const CLOSED_REASONS = ['closed_by_us', 'closed_by_owner', 'closed_by_partner'];

/** Что спрашивает список объектов — вид запроса одного описания. */
export type ObjectQuery = {
  state?: string | null;
  view?: ObjectView;
  deal?: string | null;
  zone?: string | null;
  q?: string | null;
  kinds?: string[] | null;
  priceFrom?: number | null;
  priceTo?: number | null;
  cur?: 'KGS' | 'USD';
  areaFrom?: number | null;
  areaTo?: number | null;
  rooms?: number | null;
  source?: ObjectSource;
  agentId?: string | null;
  /**
   * Только те, которым давно не подтверждали актуальность.
   *
   * Подтверждение — обещание покупателю: объявление, которое неделю
   * никто не трогал, обещает то, чего, может быть, уже нет. Проверить
   * это может только агент, а чтобы он проверил, он должен увидеть, что
   * проверять. Отсюда и срез.
   */
  stale?: boolean;
  house?: boolean;
};

/** Сколько дней объявление живёт на доверии, прежде чем его перепроверить. */
export const STALE_DAYS = 7;

/**
 * Условие отбора объектов — ОДНО на список и на сводку над ним.
 *
 * Вынесено не ради опрятности. Сводка отвечает на вопрос «что сейчас
 * отобрано и сколько это», и единственный способ соврать в ней — отобрать
 * не то же самое, что в списке. Две копии условия расходятся при первой
 * же правке фильтра, и расходятся молча: число над таблицей выглядит
 * настоящим, пока его не пересчитаешь руками.
 *
 * Нумерация плейсхолдеров начинается со второго: первым всегда идёт
 * идентификатор спрашивающего, на него опираются предикаты видимости.
 */
export function objectFilter(
  query: ObjectQuery,
  me: { id: string; admin: boolean },
): { sql: string; params: Params; responsible: string } {
  const params: Params = [me.id];
  const where: string[] = ['1 = 1'];
  let n = 1;
  const next = () => `?${++n}`;

  if (query.state) { where.push(`o.publication_state = ${next()}`); params.push(query.state); }

  // Несвежие — только среди опубликованных: у снятого объявления
  // актуальность никому ничего не обещает.
  if (query.stale) {
    where.push(`o.publication_state = 'published'
                and o.actual_at < datetime('now', '-${STALE_DAYS} days')`);
  }

  if (query.house) where.push(`${HOUSE_GAP} is not null`);

  // Срез идёт ПОСЛЕ состояния и не спорит с ним: страница, выбравшая
  // состояние руками, присылает view 'all'.
  if (query.view === 'active') {
    where.push(`o.publication_state <> 'withdrawn'`);
  } else if (query.view === 'closed') {
    const marks = CLOSED_REASONS.map(() => next()).join(', ');
    where.push(`o.publication_state = 'withdrawn' and o.withdrawn_reason in (${marks})`);
    params.push(...CLOSED_REASONS);
  }

  if (query.deal)  { where.push(`o.deal_type = ${next()}`); params.push(query.deal); }
  if (query.zone)  { where.push(`o.zone = ${next()}`); params.push(query.zone); }

  // Поиск по адресу — по той же нормализованной колонке, что и в каталоге:
  // lower() в SQLite не трогает кириллицу вовсе. Рядом с адресом —
  // собственник: по имени и номеру объект тоже ищут.
  if (query.q?.trim()) {
    const pv = contactVisible('pc', me.id, me.admin);
    const found = personSearch(
      query.q.trim(),
      'o.search_text',
      `from object_ownerships oo
         join contacts pc on pc.id = oo.contact_id
        where oo.object_id = o.id and oo.role = 'owner'`,
      pv.sql,
      next,
    );
    where.push(found.sql);
    params.push(...found.params);
  }

  // Вид у объекта один, колонкой: in вместо json_each.
  if (query.kinds) {
    if (query.kinds.length === 0) {
      where.push('o.kind is null');
    } else {
      const marks = query.kinds.map(() => next()).join(', ');
      where.push(`o.kind in (${marks})`);
      params.push(...query.kinds);
    }
  }

  /* ЦЕНА, ПЛОЩАДЬ, КОМНАТЫ. У объекта это одно число, а не отрезок:
     сравнение прямое. Валюта в условии обязательна — в работе и сомы
     и доллары. */
  if (query.priceFrom != null || query.priceTo != null) {
    where.push(`o.currency = ${next()}`);
    params.push(query.cur ?? 'KGS');
    if (query.priceFrom != null) {
      where.push(`o.price_minor >= ${next()}`);
      params.push(Math.round(query.priceFrom * 100));
    }
    if (query.priceTo != null) {
      where.push(`o.price_minor <= ${next()}`);
      params.push(Math.round(query.priceTo * 100));
    }
  }

  if (query.areaFrom != null) { where.push(`o.area >= ${next()}`); params.push(query.areaFrom); }
  if (query.areaTo != null)   { where.push(`o.area <= ${next()}`); params.push(query.areaTo); }
  if (query.rooms != null)    { where.push(`o.rooms = ${next()}`); params.push(query.rooms); }

  // Ответственный за объект — listing-агент активного мандата, а у
  // черновика без мандата тот, кто его завёл: иначе такие объекты выпадали
  // бы из любого фильтра по источнику.
  const responsible = `coalesce(
    (select m.listing_agent_id from mandates m
      where m.object_id = o.id and m.status = 'active' limit 1),
    o.created_by_agent_id)`;

  if (query.source === 'mine') {
    where.push(`${responsible} = ?1`);
  } else if (query.source === 'org') {
    where.push(`exists (select 1 from agents a1 join agents a2
                         on a1.organization_id = a2.organization_id
                        where a1.id = ?1 and a2.id = ${responsible}
                          and a1.organization_id is not null)`);
  } else if (query.source === 'others') {
    where.push(`not exists (select 1 from agents a1 join agents a2
                             on a1.organization_id = a2.organization_id
                            where a1.id = ?1 and a2.id = ${responsible}
                              and a1.organization_id is not null)
                and ${responsible} <> ?1`);
  }
  return { sql: where.join(' and '), params, responsible };
}

/**
 * Сводка над отобранным: сколько, на сколько и чего не хватает.
 *
 * Счёт в заголовке отвечал только на «сколько строк». Этого мало: та же
 * сотня объектов — это либо годовой оборот, либо сто черновиков без
 * фотографий, и по числу строк одно от другого не отличить.
 *
 * Аренда и продажа считаются ПОРОЗНЬ и никогда не складываются. Месячная
 * плата и цена продажи — разные величины; сумма из них выглядит как
 * деньги, но не значит ничего.
 *
 * Суммы сведены в сомы курсом дня, то есть указательны: это оценка
 * отобранного, а не чьи-то деньги. Комиссия сюда не идёт намеренно —
 * она считается по правилу мандата и фиксируется в валюте сделки.
 *
 * Условие отбора берётся из objectFilter, тем же вызовом, что и список:
 * сводка, считающая по своему условию, — это число, которое выглядит
 * настоящим и не сходится ни с чем на экране.
 */
export async function objectTally(query: ObjectQuery = {}): Promise<{
  total: number;
  mine: number;
  rent: { count: number; som: number };
  sale: { count: number; som: number };
  noPhoto: number;
  noContract: number;
}> {
  const me = await asker();
  const { sql: filter, params, responsible } = objectFilter(query, me);

  const som = inSom('o.price_minor', 'o.currency');

  const row = await one<{
    total: number; mine_n: number; rent_n: number; rent_som: number;
    sale_n: number; sale_som: number; no_photo: number; no_contract: number;
  }>(
    `select count(*) as total,
            -- Сколько из отобранного ведёт сам спрашивающий. Нужно не
            -- только человеку: ?1 обязан встретиться в запросе. Условие
            -- отбора ссылается на него не всегда — без фильтра по
            -- источнику оно сводится к «1 = 1», — а привязка приходит
            -- всегда, и D1 отказывает на несовпадении числа подстановок.
            sum(case when ${responsible} = ?1 then 1 else 0 end) as mine_n,
            sum(case when o.deal_type = 'rent' then 1 else 0 end) as rent_n,
            sum(case when o.deal_type = 'rent' then ${som} else 0 end) / 100.0 as rent_som,
            sum(case when o.deal_type = 'sale' then 1 else 0 end) as sale_n,
            sum(case when o.deal_type = 'sale' then ${som} else 0 end) / 100.0 as sale_som,
            -- Снимки лежат строкой JSON. Пустой массив и NULL — одно и
            -- то же состояние: показывать нечего.
            sum(case when coalesce(json_array_length(o.photos), 0) = 0
                     then 1 else 0 end) as no_photo,
            -- Договор подтверждён — поле активного мандата. Нет мандата,
            -- нет подтверждения: объявление не уйдёт на площадку, и это
            -- та самая причина, по которой объекты стоят неопубликованными.
            sum(case when coalesce(m.contract_confirmed, 0) = 0
                     then 1 else 0 end) as no_contract
       from objects o
       left join mandates m on m.object_id = o.id and m.status = 'active'
       left join agents ra on ra.id = ${responsible}
      where ${filter}`,
    ...params,
  );

  return {
    total: row?.total ?? 0,
    mine: row?.mine_n ?? 0,
    rent: { count: row?.rent_n ?? 0, som: row?.rent_som ?? 0 },
    sale: { count: row?.sale_n ?? 0, som: row?.sale_som ?? 0 },
    noPhoto: row?.no_photo ?? 0,
    noContract: row?.no_contract ?? 0,
  };
}

/**
 * Объекты для окна «Записать показ». Пусто — свои на сайте, с буквами —
 * любые, кроме снятых: показывают и чужое.
 *
 * Своим запросом, а не objectList. Тот ищет по адресу, а у перенесённых с
 * house.kg в адресе один «Бишкек», и место названо только ориентиром. Слова
 * сверяются здесь, а не в SQL: like и lower() в SQLite не знают кириллицы.
 * Ищем только по тому, что агенту и показываем: точный адрес чужого
 * объекта нельзя ни увидеть, ни нащупать поиском.
 */
export async function showingChoices(q: string): Promise<Array<{
  id: string; place: string; deal_type: string; rooms: number | null; area: number | null;
  price: number; currency: string;
}>> {
  const me = await asker();
  const rows = await all<{
    id: string; address: string; landmark: string | null; zone: string | null; city: string | null;
    deal_type: string; rooms: number | null; area: number | null; price: number; currency: string;
    exact: number; mine: number; live: number;
  }>(
    `select o.id, o.address, o.landmark, o.zone, o.city, o.deal_type, o.rooms, o.area,
            o.price_minor / 100.0 as price, o.currency,
            (${addressExact('o', me.id, me.admin).sql}) as exact,
            coalesce((select m.listing_agent_id from mandates m
                       where m.object_id = o.id and m.status = 'active' limit 1),
                     o.created_by_agent_id) = ?1 as mine,
            o.publication_state = 'published' as live
       from objects o
      where o.publication_state <> 'withdrawn'
      order by mine desc, live desc, o.actual_at desc
      limit 3000`,
    me.id,
  );

  const words = searchText(q).split(' ').filter(Boolean);
  return rows
    // Ориентир вперёд: «Московская / Эркиндик» узнают, а «Бишкек» — нет.
    .map((o) => ({ ...o, place: o.exact ? o.landmark?.trim() || o.address : publicPlace(o) }))
    .filter((o) => {
      if (words.length === 0) return o.mine === 1 && o.live === 1;
      const text = searchText(o.place, o.exact ? o.address : null, o.zone, o.city);
      return words.every((w) => text.includes(w));
    })
    .slice(0, words.length === 0 ? 40 : 12)
    .map(({ id, place, deal_type, rooms, area, price, currency }) =>
      ({ id, place, deal_type, rooms, area, price, currency }));
}

export async function objectList(query: {
  state?: string | null;
  view?: ObjectView;
  deal?: string | null;
  zone?: string | null;
  q?: string | null;
  kinds?: string[] | null;
  priceFrom?: number | null;
  priceTo?: number | null;
  cur?: 'KGS' | 'USD';
  areaFrom?: number | null;
  areaTo?: number | null;
  rooms?: number | null;
  source?: ObjectSource;
  agentId?: string | null;
  stale?: boolean;
  house?: boolean;
  sort?: string | null;
  dir?: 'asc' | 'desc';
  page?: number | null;
  perPage?: number | null;
} = {}): Promise<Page<ObjectListItem>> {
  const me = await asker();
  const editable = objectEditable('o', me.id, me.admin);
  const visible = contactVisible('oc', me.id, me.admin);
  const exact = addressExact('o', me.id, me.admin);

  const { sql: filter, params, responsible } = objectFilter(query, me);

  const rows = await all<
    Omit<ObjectListItem,
      'can_edit' | 'contract_confirmed' | 'commission_total' | 'photos'
      | 'feed_gaps' | 'on_house'>
    // Поля площадки приходят из запроса ровно тем составом, который
    // спрашивает missingFields: ссылкой на FeedCandidate, а не копией
    // списка — копия разошлась бы с ним при первой же новой проверке.
    & Omit<FeedCandidate, 'photos'> & {
      can_edit: number; contract_confirmed: number | null;
      price_minor: number; commission_rule: string | null; partner_rate: number | null; partner_fee_minor: number | null;
      total_count: number;
      photos: string;
      /** Откуда карточка: по нему видно привезённое с площадки. */
      source: string | null;
    }
  >(
    `select o.id, o.kind, o.deal_type, ${addressColumn('o', exact)} as address,
            o.city, o.zone, o.rooms, o.area,
            o.floor, o.price_minor / 100.0 as price, o.currency,
            o.publication_state, o.withdrawn_reason, o.published_at, o.actual_at, o.created_at,
            m.id as mandate_id,
            coalesce(m.contract_confirmed, 0) as contract_confirmed,
            m.listing_agent_id, m.commission_rule, m.partner_rate, m.partner_fee_minor,
            la.full_name as listing_agent_name,
            org.name as organization_name,
            ra.full_name as responsible_name,
            -- Порядок по сопоставимому виду, а не по самому имени: см.
            -- пояснение к orderBy.
            ra.name_sort as responsible_sort,
            org.name as responsible_org_name,
            o.price_minor,
            (select count(*) from matches mt where mt.object_id = o.id)
              as matches_count,
            -- Имя собственника — только тому, кому инвариант 4 его открывает.
            (select case when ${visible.sql} then oc.name end
               from object_ownerships oo
               join contacts oc on oc.id = oo.contact_id
              where oo.object_id = o.id and oo.role = 'owner'
              limit 1) as owner_name,
            -- Телефон собственника — за тем же условием, что и имя:
            -- инвариант 4 не делает различий между ними, а звонить из
            -- списка нужно чаще, чем открывать карточку.
            (select case when ${visible.sql} then
                      (select cp.phone from contact_phones cp
                        where cp.contact_id = oc.id
                        order by cp.is_primary desc limit 1) end
               from object_ownerships oo
               join contacts oc on oc.id = oo.contact_id
              where oo.object_id = o.id and oo.role = 'owner'
              limit 1) as owner_phone,
            o.photos,
            -- Поля площадки: нужны не списку, а подсчёту пробелов в
            -- строке «не уйдёт на house.kg». Наружу из objectList они не
            -- выходят — только их итог, feed_gaps.
            o.subkind, o.term_days_min, o.term_days_max, o.description,
            o.floors_total, o.latitude, o.longitude, o.region,
            o.building_type, o.serie, o.land_area, o.rental_term,
            o.commercial_type, o.room_location, o.parking_type,
            -- Источник: по нему строка говорит «уже на house.kg» вместо
            -- перечня пробелов, которых агенту не закрыть.
            o.source,
            ${HOUSE_GAP} as house_gap,
            (${editable.sql}) as can_edit,
            (select count(*) from leads l
              where l.object_id = o.id and l.status = 'new') as leads_new,
            -- Сколько объектов под этим фильтром всего. Окно считается до
            -- limit, поэтому второй запрос за числом не нужен.
            count(*) over () as total_count
       from objects o
       left join mandates m on m.object_id = o.id and m.status = 'active'
       left join agents la on la.id = m.listing_agent_id
       left join agents ra on ra.id = ${responsible}
       left join organizations org on org.id = ra.organization_id
      where ${filter}
      ${orderBy({
        address: 'o.search_text',
        deal: 'o.deal_type',
        state: 'o.publication_state',
        price: inSom('o.price_minor', 'o.currency'),
        matches: 'matches_count',
        agent: 'responsible_sort',
        actual: 'o.actual_at',
        // Колонки для видимого поля порядка. created — когда объект
        // завели: у перенесённых с house.kg это день импорта, и внутри
        // той пачки порядок произвольный, но отличить её от заведённых
        // руками она позволяет. area просится рядом с фильтром площади.
        created: 'o.created_at',
        area: 'o.area',
      }, 'o.actual_at desc', query.sort, query.dir)}
      ${limitOffset(query.page, query.perPage)}`,
    ...params,
  );

  return {
    total: rows[0]?.total_count ?? 0,
    rows: rows.map((r) => ({
    ...r,
    can_edit: r.can_edit === 1,
    contract_confirmed: r.contract_confirmed === 1,
    // Снимки разбираются здесь, а не у вызывающего: в D1 это колонка с
    // текстом, и всякий, кто её читает, обязан разбор сделать.
    photos: jsonArray<string>(r.photos),
    // Комиссия объекта считается на лету от текущей цены по правилу
    // мандата: записывать её некуда и незачем — объект ещё не продан, и
    // записанная сумма означала бы, что деньги уже поделены. Без
    // активного мандата правила нет, и суммы тоже.
    commission_total: fromMinor(
      commissionTotal(r.deal_type, r.price_minor, parseRule(r.commission_rule)),
    ),
    // Комиссия партнёру — то, ради чего в список заглядывает чужой
    // агент: она решает, звонить ему по этому объекту или нет.
    partner_amount: !partnerNamed(r) ? null : fromMinor(commissionShares(
      commissionTotal(r.deal_type, r.price_minor, parseRule(r.commission_rule)),
      { priceMinor: r.price_minor, rate: r.partner_rate, fee: r.partner_fee_minor },
    ).closing),
    partner_rate: r.partner_rate,
    partner_fee_minor: r.partner_fee_minor,
    // Пробелы для house.kg — тем же missingFields, которым строится фид и
    // которым карточка объекта показывает строку «Выгрузка». Снимки ему
    // нужны разобранными, а не строкой из D1.
    feed_gaps: fromHouse(r.source)
      ? [] : missingFields({ ...r, photos: jsonArray<string>(r.photos) }),
    // Привезённое с house.kg назад не выгружается — тем же признаком,
    // которым его отсеивает сам фид.
    on_house: fromHouse(r.source),
    })),
  };
}

/** Одна карточка контакта — с той же видимостью, что и список. */
export async function contactCard(id: string): Promise<ContactListItem | null> {
  const me = await asker();
  const visible = contactVisible('c', me.id, me.admin);

  const row = await one<Omit<ContactListItem, 'roles' | 'mine'> & {
    roles: string; mine: number;
  }>(
    `select c.id, c.kind, c.name, c.telegram, c.source, c.company, c.lead_source,
            c.roles, c.note,
            c.created_at, c.owner_agent_id,
            ag.full_name as owner_name,
            (c.owner_agent_id = ?1) as mine,
            (select group_concat(cp.phone, ', ') from contact_phones cp
              where cp.contact_id = c.id) as phones,
            (select count(*) from object_ownerships oo where oo.contact_id = c.id)
              as objects_count,
            (select count(*) from requirements r where r.contact_id = c.id)
              as requirements_count,
            (select count(*) from requirements r where r.contact_id = c.id
               and r.status not in ('closed', 'lost')) as open_requirements
       from contacts c
       left join agents ag on ag.id = c.owner_agent_id
      where c.id = ?2 and ${visible.sql}`,
    me.id, id,
  );

  return row && {
    ...row,
    roles: jsonArray<string>(row.roles),
    mine: row.mine === 1,
  };
}

/**
 * Телефоны контакта.
 *
 * Отдаются только тому, кому инвариант 4 открывает сам контакт: условие
 * стоит в запросе, а не проверяется страницей.
 */
export async function contactPhoneList(contactId: string) {
  const me = await asker();
  const visible = contactVisible('c', me.id, me.admin);

  const rows = await all<{
    id: string; phone: string; label: string | null; is_primary: number;
  }>(
    `select cp.id, cp.phone, cp.label, cp.is_primary
       from contact_phones cp join contacts c on c.id = cp.contact_id
      where cp.contact_id = ?2 and ${visible.sql}
      order by cp.is_primary desc, cp.created_at`,
    me.id, contactId,
  );

  // 0 и 1 превращаются в признак здесь, как и в остальных запросах: в
  // браузер должно приходить то, что страница объявляет типом.
  return rows.map((r) => ({ ...r, is_primary: r.is_primary === 1 }));
}

/**
 * Кандидаты в дубликаты для конкретной записи.
 *
 * Сравнение живёт в `looksLikeSameName`, а не в запросе, и это не вопрос
 * удобства. `lower()` в SQLite не трогает кириллицу — проверено запросом
 * к боевой базе, `lower('ОРОЗОВ Нурлан')` возвращает строку как есть, —
 * поэтому прежнее `lower(a.name) = lower(b.name)` для русских имён
 * сравнивало С УЧЁТОМ регистра и одного человека, записанного капсом,
 * дубликатом не считало. Плюс «Орозов Н.» на SQL не выразить вовсе.
 *
 * Цена решения: имена своих контактов читаются целиком. Предел в тысячу
 * назван прямо, а не подразумевается: на масштабе агентства этого с
 * запасом хватает, а молчаливое усечение означало бы, что дубликат
 * иногда не находится и никто не знает почему.
 */
const DUPLICATE_SCAN_LIMIT = 1000;

export async function duplicatesOf(contactId: string) {
  const me = await asker();

  const self = await one<{ name: string }>(
    'select name from contacts where id = ? and owner_agent_id = ?',
    contactId, me.id,
  );
  if (!self) return [];

  const mine = await all<{ id: string; name: string }>(
    `select id, name from contacts
      where owner_agent_id = ?1 and id <> ?2
      order by created_at limit ${DUPLICATE_SCAN_LIMIT}`,
    me.id, contactId,
  );

  const hits = mine.filter((c) => looksLikeSameName(self.name, c.name)).slice(0, 20);
  if (hits.length === 0) return [];

  // Владелец проверяется и в выборке имён выше, и в запросе ниже. Это
  // намеренный дубль: снятие одной из двух проверок прогон не валит — и
  // это проверено мутацией, — но каждая из них стоит на пути к чужому
  // телефону, который подтягивается следующим запросом. Одна проверка
  // здесь была бы ровно одной опечаткой до утечки.
  const marks = hits.map(() => '?').join(', ');
  return all<{
    other_id: string; other_name: string;
    other_phones: string | null; other_requirements: number;
  }>(
    `select b.id as other_id, b.name as other_name,
            (select group_concat(cp.phone, ', ') from contact_phones cp
              where cp.contact_id = b.id) as other_phones,
            (select count(*) from requirements r where r.contact_id = b.id)
              as other_requirements
       from contacts b
      where b.id in (${marks}) and b.owner_agent_id = ?
      order by b.created_at`,
    ...hits.map((c) => c.id), me.id,
  );
}

/** Объекты, за которые агент отвечает: предлагать чужие бессмысленно. */
export async function linkableObjects() {
  const me = await asker();
  const editable = objectEditable('o', me.id, me.admin);

  return all<{
    id: string; address: string; deal_type: string; price: number; currency: string;
  }>(
    `select o.id, o.address, o.deal_type,
            o.price_minor / 100.0 as price, o.currency
       from objects o where ${editable.sql} order by o.address limit 200`,
    me.id,
  );
}

/**
 * Карточка объекта для кабинета: цена в основных единицах, снимки списком.
 *
 * Снимки РАЗБИРАЮТСЯ здесь, а не у вызывающего. В D1 колонка `photos` —
 * это текст с JSON, тогда как Postgres отдавал `jsonb` уже разобранным.
 * При переезде разница осталась незамеченной, потому что страница правки
 * приводила ответ к нужному типу через `as unknown as`: приведение
 * заглушило проверку типов, и страница падала на любом объекте уже в
 * браузере — «.map is not a function».
 *
 * Разбор именно здесь, рядом с запросом: то же самое делают objectView и
 * витрина, и всякий, кто читает `photos` из базы, обязан его сделать.
 * Отдавать наружу сырую строку значит ждать, что об этом вспомнит каждый
 * вызывающий — один уже не вспомнил.
 */
// Помнится на одну отрисовку: объект спрашивают и заголовок вкладки, и
// сама карточка.
export const objectCard = cache(async (id: string) => {
  const me = await asker();
  const exact = addressExact('o', me.id, me.admin);
  // Собственник — под инвариантом 4, как в списке объектов. Карточка
  // показывала имя всякому, кто её открыл: в списке оно было скрыто, а
  // щелчок по строке его открывал.
  const visible = contactVisible('c', me.id, me.admin);
  const row = await one<{
    id: string; kind: string; subkind: string | null;
    term_days_min: number | null; term_days_max: number | null;
    deal_type: 'rent' | 'sale'; address: string;
    city: string; zone: string | null; rooms: number | null; area: number | null;
    floor: number | null; floors_total: number | null; price: number;
    currency: string; photos: string; photo_captions: string | null;
    description: string | null;
    publication_state: string; withdrawn_reason: string | null;
    published_at: string | null; actual_at: string;
    created_by_agent_id: string;
    // Поля выгрузки: карточка их показывает и форма правит.
    latitude: number | null; longitude: number | null;
    region: string | null; district: string | null; micro_district: string | null;
    house_number: string | null; landmark: string | null; building_type: string | null; serie: string | null;
    land_area: number | null; rental_term: string | null;
    commercial_type: string | null; room_location: string | null;
    parking_type: string | null; build_year: number | null;
    panoramas: string | null; photo_edits: string | null;
    // Двое людей, без которых карточка не отвечает на вопрос «чей это
    // объект»: собственник и тот, кто его ведёт.
    owner_contact_id: string | null; owner_name: string | null;
    owner_phone: string | null; has_owner: number;
    intake_stage: string; intake_lost_reason: string | null;
    created_by_name: string | null; responsible_name: string | null;
    // Записка для своих и признак того, что адрес виден точным. Оба — под
    // ОДНИМ правилом addressExact: это одна и та же тайна агентства, и
    // двух правил к ней быть не должно.
    private_note: string | null; address_exact: number;
    /** Откуда карточка. По нему строка «Выгрузка» знает про дубль. */
    source: string | null;
    house_gap: HouseGap | null; house_price: number | null; house_checked_at: string | null;
  }>(
    `select o.id, o.kind, o.subkind, o.term_days_min, o.term_days_max,
            o.deal_type, ${addressColumn('o', exact)} as address, o.city, o.zone,
            case when ${exact.sql} then o.private_note end as private_note,
            (${exact.sql}) as address_exact,
            o.rooms, o.area,
            o.floor, o.floors_total, o.price_minor / 100.0 as price, o.currency,
            o.photos, o.photo_captions, o.description, o.publication_state,
            o.withdrawn_reason,
            o.published_at, o.actual_at, o.created_by_agent_id,
            o.latitude, o.longitude, o.region, o.district, o.micro_district,
            o.house_number, o.landmark, o.building_type, o.serie, o.land_area,
            o.rental_term, o.commercial_type, o.room_location, o.parking_type,
            o.build_year, o.panoramas, o.photo_edits,
            o.source,
            ${HOUSE_GAP} as house_gap, ${HOUSE_PRICE} as house_price,
            (select checked_at from house_checks h where h.object_id = o.id) as house_checked_at,
            o.intake_stage, o.intake_lost_reason,
            (select case when ${visible.sql} then c.id end
               from object_ownerships ow
               join contacts c on c.id = ow.contact_id
              where ow.object_id = o.id and ow.role = 'owner'
              limit 1) as owner_contact_id,
            (select case when ${visible.sql} then c.name end
               from object_ownerships ow
               join contacts c on c.id = ow.contact_id
              where ow.object_id = o.id and ow.role = 'owner'
              limit 1) as owner_name,
            (select case when ${visible.sql} then
                      (select cp.phone from contact_phones cp
                        where cp.contact_id = c.id
                        order by cp.is_primary desc limit 1) end
               from object_ownerships ow
               join contacts c on c.id = ow.contact_id
              where ow.object_id = o.id and ow.role = 'owner'
              limit 1) as owner_phone,
            -- Есть ли собственник вообще: «скрыт» и «не привязан» —
            -- разные вещи, и по одному пустому имени их не различить.
            exists (select 1 from object_ownerships ow
                     where ow.object_id = o.id and ow.role = 'owner') as has_owner,
            ag.full_name as created_by_name,
            -- Ведёт объект listing-агент действующего договора, а пока
            -- договора нет — тот, кто объект завёл. Та же формула, что в
            -- списке объектов: иначе один объект на двух экранах
            -- оказывался бы у разных людей.
            coalesce(
              (select a2.full_name from mandates m
                 join agents a2 on a2.id = m.listing_agent_id
                where m.object_id = o.id and m.status = 'active'
                limit 1),
              ag.full_name) as responsible_name
       from objects o
       left join agents ag on ag.id = o.created_by_agent_id
      where o.id = ?2`,
    me.id, id,
  );

  // Панорамы разбираются здесь, как и снимки: в колонке лежит текст, и
  // всякий, кто её читает, обязан разбор сделать.
  return row && {
    ...row,
    photos: jsonArray<string>(row.photos),
    photo_captions: captionsFrom(row.photo_captions),
    panoramas: panoramasFrom(row.panoramas),
    edits: editsFrom(row.photo_edits),
  };
});

/**
 * ВСЕ ЛЮДИ ОБЪЕКТА — не только собственник.
 *
 * У объекта бывает несколько контактов: собственник, совладелец, тот,
 * кто действует по доверенности, контактное лицо вроде председателя ТСЖ
 * или мамы собственника. Карточка показывала одного, и до остальных
 * надо было идти в контакты. Схема их хранила с самого начала.
 *
 * Имя и телефон — под инвариантом 4, у каждого контакта отдельно: чужой
 * контакт попадает в список строкой «скрыт», чтобы было видно, что он
 * есть, и никто не завёл его вторым.
 */
export async function objectPeople(objectId: string) {
  const me = await asker();
  const visible = contactVisible('c', me.id, me.admin);
  return all<{
    role: string; contact_id: string | null; name: string | null; phone: string | null;
  }>(
    `select ow.role,
            case when ${visible.sql} then c.id end as contact_id,
            case when ${visible.sql} then c.name end as name,
            case when ${visible.sql} then
              (select cp.phone from contact_phones cp
                where cp.contact_id = c.id
                order by cp.is_primary desc limit 1) end as phone
       from object_ownerships ow
       join contacts c on c.id = ow.contact_id
      where ow.object_id = ?2
      order by case ow.role when 'owner' then 0 when 'co_owner' then 1
                            when 'proxy' then 2 else 3 end, c.name`,
    me.id, objectId,
  );
}

/** Активный мандат объекта — для блока договора на карточке. */
export async function activeMandateOf(objectId: string) {
  await asker();
  const row = await one<{
    id: string; kind: string; contract_confirmed: number; valid_to: string | null;
    document_url: string | null;
    commission_rule: string | null; partner_rate: number | null; partner_fee_minor: number | null;
    listing_agent_id: string | null;
    price_minor: number; deal_type: 'rent' | 'sale'; currency: string;
  }>(
    `select m.id, m.kind, m.contract_confirmed, m.valid_to, m.document_url,
            m.commission_rule, m.partner_rate, m.partner_fee_minor, m.listing_agent_id,
            o.price_minor, o.deal_type, o.currency
       from mandates m
       join objects o on o.id = m.object_id
      where m.object_id = ? and m.status = 'active'`,
    objectId,
  );
  if (!row) return null;

  // Комиссия считается от ТЕКУЩЕЙ цены: записывать её некуда — объект
  // ещё не продан, и записанная сумма означала бы, что деньги поделены.
  const base = commissionTotal(row.deal_type, row.price_minor, parseRule(row.commission_rule));
  const shares = commissionShares(base, { priceMinor: row.price_minor, rate: row.partner_rate, fee: row.partner_fee_minor });

  // Процент комиссии для формы: в колонке лежит правило, а человек
  // вводит процент. При аренде правило хранит долю месяца (0.5), а
  // человек пишет проценты (50) — переводим здесь, в одном месте.
  const rule = parseRule(row.commission_rule);
  const commission_percent = rule === null ? null
    : rule.kind === 'percent' ? rule.value
    : rule.kind === 'months_share' ? Math.round(rule.value * 1000) / 10
    : null;

  return {
    ...row,
    // Итог — тот, что сходится с долями: обещано партнёру больше нашей
    // комиссии, и итогом становится обещанное.
    commission_total: fromMinor(shares.total),
    partner_amount: partnerNamed(row) ? fromMinor(shares.closing) : null,
    commission_percent,
  };
}

/**
 * Подборы по объекту.
 *
 * Имя клиента закрыто инвариантом 4, комиссия считается на лету до
 * закрытия сделки. can_lead отвечает на вопрос «показывать ли кнопки
 * ведения» — и считается здесь, а не на странице: правило одно, а страниц
 * с подборами две.
 */
export async function objectMatches(objectId: string) {
  const me = await asker();
  const visible = contactVisible('c', me.id, me.admin);

  const rows = await all<{
    match_id: string; object_id: string; requirement_id: string;
    match_status: string; showing_at: string | null;
    rejection_reason: string | null; closing_agent_name: string | null;
    deal_type: 'rent' | 'sale'; budget_min: number | null; budget_max: number | null;
    budget_currency: string;
    zones: string; rooms_wanted: string; requirement_status: string;
    client_name: string | null; price_minor: number; commission_rule: string | null;
    partner_rate: number | null; partner_fee_minor: number | null;
    deal_id: string | null; deal_status: string | null;
    deal_total: number | null; deal_listing: number | null; deal_closing: number | null;
    can_lead: number;
  }>(
    `select mt.id as match_id, mt.object_id, mt.requirement_id,
            mt.status as match_status, mt.showing_at, mt.rejection_reason,
            ca.full_name as closing_agent_name,
            r.deal_type,
            r.budget_min_minor / 100.0 as budget_min,
            r.budget_max_minor / 100.0 as budget_max, r.budget_currency,
            r.zones, r.rooms as rooms_wanted, r.status as requirement_status,
            (select case when ${visible.sql} then c.name end
               from contacts c where c.id = r.contact_id) as client_name,
            o.price_minor, m.commission_rule, m.partner_rate, m.partner_fee_minor,
            d.id as deal_id, d.status as deal_status,
            d.commission_total_minor as deal_total,
            d.listing_share_minor as deal_listing,
            d.closing_share_minor as deal_closing,
            (mt.closing_agent_id = ?1 or mt.created_by_agent_id = ?1
             or r.agent_id = ?1) as can_lead
       from matches mt
       join requirements r on r.id = mt.requirement_id
       join objects o on o.id = mt.object_id
       left join mandates m on m.object_id = o.id and m.status = 'active'
       left join agents ca on ca.id = mt.closing_agent_id
       left join deals d on d.match_id = mt.id
      where mt.object_id = ?2
      order by mt.created_at desc`,
    me.id, objectId,
  );

  return rows.map((r) => {
    const fixed = r.deal_total !== null;
    const total = fixed
      ? r.deal_total
      : commissionTotal(r.deal_type, r.price_minor, parseRule(r.commission_rule));
    const shares = fixed
      ? { listing: r.deal_listing, closing: r.deal_closing }
      : commissionShares(total, { priceMinor: r.price_minor, rate: r.partner_rate, fee: r.partner_fee_minor });

    return {
      ...r,
      zones: jsonArray<string>(r.zones),
      rooms_wanted: jsonArray<number>(r.rooms_wanted),
      commission_total: fromMinor(total),
      listing_share: fromMinor(shares.listing),
      closing_share: fromMinor(shares.closing),
      can_lead: r.can_lead === 1,
    };
  });
}

/** Открытые потребности — для кнопки «создать подбор». */
export async function openRequirements(dealType?: string | null) {
  const me = await asker();
  const visible = contactVisible('c', me.id, me.admin);
  const params: Params = [me.id];
  let filter = '';
  if (dealType) { filter = 'and r.deal_type = ?2'; params.push(dealType); }

  /* ЧЕМ ПОДПИСАН ВАРИАНТ В СПИСКЕ ПОДБОРА.
     Подпись собиралась из одного бюджета, а бюджет не заполнен у 1292
     потребностей из 1343: в списке было двести строк «— – —», и выбрать
     из них было нельзя. Поэтому отсюда уходят ещё имя клиента, вид и
     площадь — то, по чему потребность узнают.

     Имя — за тем же предикатом, что и везде: инвариант 4 не делает
     исключения для выпадающего списка. */
  return all<{
    id: string; deal_type: string; budget_min: number | null;
    budget_max: number | null; budget_currency: string; zones: string; kinds: string;
    area_min: number | null; area_max: number | null;
    client_name: string | null;
  }>(
    `select r.id, r.deal_type,
            r.budget_min_minor / 100.0 as budget_min,
            r.budget_max_minor / 100.0 as budget_max, r.budget_currency,
            r.zones, r.kinds, r.area_min, r.area_max,
            (select case when ${visible.sql} then c.name end
               from contacts c where c.id = r.contact_id) as client_name
       from requirements r
      where r.status not in ('closed', 'lost') ${filter}
      order by r.created_at desc limit 200`,
    ...params,
  );
}

// ---------------------------------------------------------------------------
// Потребности
// ---------------------------------------------------------------------------

export type RequirementListItem = {
  id: string;
  deal_type: 'rent' | 'sale';
  budget_min: number | null;
  budget_max: number | null;
  budget_currency: string;
  zones: string[];
  rooms: number[];
  kinds: string[];
  area_min: number | null;
  area_max: number | null;
  purpose: string | null;
  deadline: string | null;
  /** Комиссия по закрытой: в копейках, как лежит в базе. */
  fee_minor: number | null;
  fee_currency: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  requirements_text: string | null;
  agent_id: string;
  agent_name: string | null;
  client_name: string | null;
  client_company: string | null;
  client_phone: string | null;
  /** Когда заявка появилась: у перенесённых — дата из Битрикса, у своих — null. */
  origin_at: string | null;
  /** Колонка доски: этап, а без него — то, что следует из статуса. */
  stage: string;
  mine: boolean;
  matches_count: number;
  /** Состоявшиеся показы: подборы, доведённые до showing_done. */
  showings_count: number;
  /** Сделки, выросшие из этой потребности. */
  deals_count: number;
};

/**
 * ПОИСК ПО ЧЕЛОВЕКУ — имя и номер рядом с текстом самой записи.
 *
 * Лида искали по имени клиента и по телефону, а поиск смотрел только в
 * свободный текст заявки: клиент, заведённый контактом, по своему же
 * имени не находился. Объекты искались по адресу и не искались по
 * собственнику.
 *
 * ЧЕРЕЗ ТОТ ЖЕ ПРЕДИКАТ ВИДИМОСТИ, что открывает имя и телефон в самой
 * строке. Без него поиск стал бы обходным путём к инварианту 4: имя в
 * строке скрыто, но сам факт, что по номеру нашлась ровно одна запись,
 * связывает номер с клиентом не хуже подписи. Контакты к спискам не
 * присоединены — они живут в подзапросах, поэтому и условие поиска
 * коррелированное.
 *
 * Телефон попадает в условие, только когда цифр не меньше трёх. Без
 * цифр шаблон выродился бы в `%%` и совпал с любым номером; одной-двух
 * цифр нет почти ни в одном номере — и поиск по имени отдавал бы всех,
 * у кого телефон вообще есть.
 */
function personSearch(
  text: string,
  textCol: string,
  /** `from … where …`, дающее контакт под именем pc. */
  contactScope: string,
  /** contactVisible для алиаса pc. */
  visibleSql: string,
  mark: () => string,
): { sql: string; params: string[] } {
  /* Номер приводится ТОЙ ЖЕ функцией, что и колонка. В базе лежит
     девять цифр без кода страны, а набирают «0555 10 20 35» и
     «+996 555…»: по сырым цифрам «0555102035» не находилось ничего, и
     поиск молча отдавал пустоту вместо нужного лида. */
  const digits = normalizePhone(text);
  const like = mark();
  const params = [`%${searchText(text)}%`];

  /* Улицу могли переименовать. Агент ищет «Льва Толстого», а объект
     заведён как «Шабдан Баатыра»: постановление № 89 от 31 марта 2026.
     Расширяем ТОЛЬКО когда весь запрос — это название улицы: в «офис
     Льва Толстого 20» человек уже сузил поиск сам, и подмешивать ему
     соседние направления значит возвращать лишнее. */
  const alsoStreets = streetPatterns(text);
  const streetSql = alsoStreets
    .map((stem: string) => { const m = mark(); params.push(`%${stem}%`); return ` or ${textCol} like ${m}`; })
    .join('');

  let byPhone = '';
  if (digits.length >= 3) {
    const found = mark();
    byPhone = ` or exists (select 1 from contact_phones cp
                    where cp.contact_id = pc.id
                      and cp.phone_normalized like ${found})`;
    params.push(`%${digits}%`);
  }

  return {
    sql: `(${textCol} like ${like}${streetSql}
           or exists (select 1 ${contactScope}
                        and ${visibleSql}
                        and (pc.search_text like ${like}${byPhone})))`,
    params,
  };
}

/**
 * Колонка доски спроса — одним выражением, в запросе.
 *
 * Та же формула, что demandStageOf в lib/request-labels.ts: сделка и
 * её исход главнее этапа; без этапа колонка следует из статуса.
 */
const DEMAND_STAGE = (r: string) => `case
    -- Отчего проиграли — не колонка на доске: «нашли сами» это
    -- проигранная сделка, а не пятое состояние рядом с ней. Причина
    -- достаётся отбором, и отбор смотрит на саму колонку stage, а не
    -- на это выражение.
    -- Повторяет demandStageOf в lib/request-labels.ts: разъедутся —
    -- доска и карточка заявки скажут про неё разное.
    when ${r}.stage in ('refused', 'self_found') then 'lost'
    when ${r}.status in ('in_deal', 'closed', 'lost') then ${r}.status
    when ${r}.stage is not null then ${r}.stage
    when ${r}.status = 'in_showings' then 'showings'
    else ${r}.status
  end`;

export async function requirementList(query: {
  status?: string | null;
  stages?: string[] | null;
  deal?: string | null;
  zone?: string | null;
  q?: string | null;
  /** Колонка доски: только заявки этого этапа. */
  stage?: string | null;
  /** Виды недвижимости; пустой массив — «вид не указан». */
  kinds?: string[] | null;
  budgetFrom?: number | null;
  budgetTo?: number | null;
  cur?: 'KGS' | 'USD';
  areaFrom?: number | null;
  areaTo?: number | null;
  rooms?: number | null;
  /** Чего не записано: any, budget, zone, area, kind. */
  gap?: string | null;
  mine?: boolean;
  /** Кто ведёт заявку. */
  agentId?: string | null;
  /** Чьи потребности: клиент, а не его имя — тёзок в базе тысячи. */
  contactId?: string | null;
  sort?: string | null;
  dir?: 'asc' | 'desc';
  page?: number | null;
  perPage?: number | null;
} = {}): Promise<Page<RequirementListItem>> {
  const me = await asker();
  const visible = contactVisible('c', me.id, me.admin);

  const params: Params = [me.id];
  const where: string[] = ['1 = 1'];
  let n = 1;

  /* СТАТУС. «Нашли сами» и «отказ от сотрудничества» — не отдельные
     статусы в базе, а этапы при статусе lost, и в отборе ведут себя как
     статусы: иначе найти эти заявки нечем. Отвал отбирается БЕЗ них —
     он остаётся тем, что пришло из Битрикса со своей причиной. */
  if (query.status === 'refused' || query.status === 'self_found') {
    where.push(`r.stage = ?${++n}`); params.push(query.status);
  } else if (query.status === 'lost') {
    where.push(
      `r.status = 'lost' and coalesce(r.stage, '') not in ('refused', 'self_found')`,
    );
  } else if (query.status) {
    where.push(`r.status = ?${++n}`); params.push(query.status);
  }
  if (query.deal)   { where.push(`r.deal_type = ?${++n}`); params.push(query.deal); }

  // Район — внутри JSON-массива зон. like по тексту массива: зон у
  // потребности единицы, и отдельная таблица ради этого не окупается.
  if (query.zone)   { where.push(`r.zones like ?${++n}`); params.push(`%"${query.zone}"%`); }

  const mark = () => `?${++n}`;

  if (query.q?.trim()) {
    // По нормализованной колонке — та же причина, что и у контактов.
    const pv = contactVisible('pc', me.id, me.admin);
    const found = personSearch(
      query.q.trim(),
      'r.search_text',
      'from contacts pc where pc.id = r.contact_id',
      pv.sql,
      mark,
    );
    where.push(found.sql);
    params.push(...found.params);
  }

  if (query.stage) {
    where.push(`${DEMAND_STAGE('r')} = ${mark()}`);
    params.push(query.stage);
  }

  /* Несколько этапов одной колонкой. Нужно одним завершённым: провал
     записан тремя этапами — «нашли сами», «отказ от сотрудничества» и
     старые строки без названного исхода, — а в воронке это одна
     колонка. Три запроса по 60 дали бы не последние 60 проигранных, а
     по 60 каждого вида. */
  if (query.stages?.length) {
    where.push(`${DEMAND_STAGE('r')} in (${query.stages.map(() => mark()).join(', ')})`);
    params.push(...query.stages);
  }

  /* ВИД НЕДВИЖИМОСТИ. Пустой массив значит «вида нет» — это отдельное
     условие, а не отсутствие условия: без него пункт «не указан» был
     бы неотличим от «любой», а заявок без вида 612 из 1343. */
  if (query.kinds) {
    if (query.kinds.length === 0) {
      where.push(`(r.kinds is null or r.kinds = '[]')`);
    } else {
      const marks = query.kinds.map(() => mark()).join(', ');
      where.push(`exists (select 1 from json_each(r.kinds) je
                           where je.value in (${marks}))`);
      params.push(...query.kinds);
    }
  }

  /* БЮДЖЕТ И ПЛОЩАДЬ — пересечением отрезков, а не попаданием числа.
     У потребности это «от» и «до», и спрашивают не «чей бюджет равен
     600», а «кому подойдёт 600»: подходит всякий, чей отрезок с
     искомым пересекается. Открытый конец пересечению не мешает —
     отсутствие верхней границы значит «сколько угодно», а не ноль.

     Деньги лежат в сотых долях и сравниваются в них же; валюта в
     условии обязательна, иначе сомы сравнивались бы с долларами. */
  if (query.budgetFrom != null || query.budgetTo != null) {
    where.push(`r.budget_currency = ${mark()}`);
    params.push(query.cur ?? 'KGS');
    if (query.budgetFrom != null) {
      where.push(`(r.budget_max_minor is null or r.budget_max_minor >= ${mark()})`);
      params.push(Math.round(query.budgetFrom * 100));
    }
    if (query.budgetTo != null) {
      where.push(`(r.budget_min_minor is null or r.budget_min_minor <= ${mark()})`);
      params.push(Math.round(query.budgetTo * 100));
    }
  }

  if (query.areaFrom != null) {
    where.push(`(r.area_max is null or r.area_max >= ${mark()})`);
    params.push(query.areaFrom);
  }
  if (query.areaTo != null) {
    where.push(`(r.area_min is null or r.area_min <= ${mark()})`);
    params.push(query.areaTo);
  }

  // Комнаты лежат JSON-массивом: «[2]», «[2,3]». json_each сверяет
  // элемент целиком — like по тексту массива нашёл бы «2» внутри «12».
  if (query.rooms != null) {
    where.push(`exists (select 1 from json_each(r.rooms) je where je.value = ${mark()})`);
    params.push(query.rooms);
  }

  /* НЕ ЗАПОЛНЕНО. Правило то же, что пишет «не хватает» на карточке и
     доске (missingTerms). Закрытые и проигранные не показываем, пока их
     не назвали статусом: дозаполнять их никто не станет, а их четыре
     тысячи против тысячи живых. */
  if (query.gap) {
    const no: Record<string, string> = {
      budget: '(r.budget_min_minor is null and r.budget_max_minor is null)',
      zone: `coalesce(r.zones, '[]') = '[]'`,
      area: '(r.area_min is null and r.area_max is null)',
      kind: `coalesce(r.kinds, '[]') = '[]'`,
    };
    const one = no[query.gap];
    where.push(one ?? `(${Object.values(no).join(' or ')})`);
    if (!query.status && !query.stage) where.push(`r.status not in ('closed', 'lost')`);
  }

  if (query.mine) where.push('r.agent_id = ?1');
  if (query.agentId) { where.push(`r.agent_id = ${mark()}`); params.push(query.agentId); }
  if (query.contactId) { where.push(`r.contact_id = ${mark()}`); params.push(query.contactId); }

  const rows = await all<Omit<RequirementListItem, 'zones' | 'rooms' | 'kinds' | 'mine'> & {
    zones: string; rooms: string; kinds: string; mine: number; total_count: number;
  }>(
    `select r.id, r.deal_type,
            r.budget_min_minor / 100.0 as budget_min,
            r.fee_minor, r.fee_currency,
            r.budget_max_minor / 100.0 as budget_max, r.budget_currency,
            r.zones, r.rooms, r.kinds, r.area_min, r.area_max, r.purpose,
            r.deadline, r.status, r.created_at, r.updated_at,
            r.requirements_text,
            r.agent_id, ag.full_name as agent_name,
            r.origin_at, ${DEMAND_STAGE('r')} as stage,
            (r.agent_id = ?1) as mine,
            -- Имя клиента — только тому, кому инвариант 4 его открывает.
            (select case when ${visible.sql} then c.name end
               from contacts c where c.id = r.contact_id) as client_name,
            -- Компания называет клиента не хуже имени — и закрыта так же.
            (select case when ${visible.sql} then c.company end
               from contacts c where c.id = r.contact_id) as client_company,
            -- Телефон — за тем же условием, что и имя: инвариант 4 между
            -- ними не различает. В списке он нужнее, чем в карточке: по
            -- лиду звонят, а не читают его. Так же сделано у объектов.
            (select case when ${visible.sql} then
                      (select cp.phone from contact_phones cp
                        where cp.contact_id = c.id
                        order by cp.is_primary desc limit 1) end
               from contacts c where c.id = r.contact_id) as client_phone,
            (select count(*) from matches mt where mt.requirement_id = r.id)
              as matches_count,
            (select count(*) from matches mt where mt.requirement_id = r.id
               and mt.status = 'showing_done') as showings_count,
            (select count(*) from deals dl where dl.requirement_id = r.id)
              as deals_count,
            count(*) over () as total_count
       from requirements r
       left join agents ag on ag.id = r.agent_id
      where ${where.join(' and ')}
      ${orderBy({
        budget: inSom('r.budget_max_minor', 'r.budget_currency'),
        deal: 'r.deal_type',
        status: 'r.status',
        agent: 'ag.name_sort',
        matches: 'matches_count',
        showings: 'showings_count',
        deadline: 'r.deadline',
        // Сортируем по той же величине, что и показываем: у перенесённых
        // заявок created_at — день импорта, один на всех, и сортировка по
        // нему перемешала бы позапрошлогодние с сегодняшними.
        origin: 'coalesce(r.origin_at, r.created_at)',
        // «По изменению» — тоже колонка, а не запасной порядок. Иначе
        // выбор направления рядом с ней ничего бы не менял: orderBy
        // применяет dir только к колонке из белого списка, а на запасной
        // порядок не смотрит — и поле врало бы молча.
        updated: 'r.updated_at',
      }, 'r.updated_at desc', query.sort, query.dir)}
      ${limitOffset(query.page, query.perPage)}`,
    ...params,
  );

  return {
    total: rows[0]?.total_count ?? 0,
    rows: rows.map((r) => ({
      ...r,
      /* НОМЕР ВНУТРИ ТЕКСТА — за тем же условием, что имя и телефон
         (инвариант 4). Здесь, а не на экранах: отсюда берут доска,
         список и выгрузка, а доска ещё и уходит строками в браузер. */
      requirements_text: r.client_name === null && r.requirements_text
        ? maskPhones(r.requirements_text) : r.requirements_text,
      zones: jsonArray<string>(r.zones),
      rooms: jsonArray<number>(r.rooms),
      kinds: jsonArray<string>(r.kinds),
      mine: r.mine === 1,
    })),
  };
}

/** Карточка потребности: бюджет в основных единицах, клиент по инварианту 4. */
export async function requirementCard(id: string) {
  const me = await asker();
  const visible = contactVisible('c', me.id, me.admin);

  const row = await one<{
    id: string; contact_id: string; deal_type: 'rent' | 'sale';
    budget_min: number | null; budget_max: number | null; budget_currency: string;
    zones: string; rooms: string; kinds: string; deadline: string | null;
    area_min: number | null; area_max: number | null; purpose: string | null;
    requirements_text: string | null; agent_id: string; status: string;
    activity: string | null; subkinds: string; needs: string;
    source_object_id: string | null; source_object_label: string | null;
    fee_minor: number | null; fee_currency: string | null; closed_at: string | null;
    closed_reason: string | null; created_at: string; updated_at: string;
    client_name: string | null; client_phone: string | null;
    client_telegram: string | null; client_company: string | null;
    client_lead_source: string | null; client_kind: string | null; client_mine: number;
    agent_name: string | null; origin_at: string | null; stage: string;
    tracked: number; tracked_checked_at: string | null;
  }>(
    `select r.id, r.contact_id, r.deal_type,
            r.budget_min_minor / 100.0 as budget_min,
            r.budget_max_minor / 100.0 as budget_max, r.budget_currency,
            r.zones, r.rooms, r.kinds, r.deadline,
            r.area_min, r.area_max, r.purpose,
            r.requirements_text, r.activity, r.subkinds, r.needs,
            r.source_object_id, so.address as source_object_label,
            r.fee_minor, r.fee_currency, r.closed_at, r.agent_id,
            r.status, r.closed_reason, r.created_at, r.updated_at,
            r.tracked, r.tracked_checked_at, r.origin_at,
            ${DEMAND_STAGE('r')} as stage,
            ag.full_name as agent_name,
            (select case when ${visible.sql} then c.name end
               from contacts c where c.id = r.contact_id) as client_name,
            -- Телефон — за тем же условием, что и имя (инвариант 4):
            -- карточку открывают, чтобы позвонить.
            (select case when ${visible.sql} then
                      (select cp.phone from contact_phones cp
                        where cp.contact_id = c.id
                        order by cp.is_primary desc limit 1) end
               from contacts c where c.id = r.contact_id) as client_phone,
            -- Ник для Telegram за тем же условием, что имя и номер: это
            -- такой же способ связаться с человеком (инвариант 4).
            (select case when ${visible.sql} then c.telegram end
               from contacts c where c.id = r.contact_id) as client_telegram,
            (select case when ${visible.sql} then c.company end
               from contacts c where c.id = r.contact_id) as client_company,
            (select case when ${visible.sql} then c.lead_source end
               from contacts c where c.id = r.contact_id) as client_lead_source,
            (select case when ${visible.sql} then c.kind end
               from contacts c where c.id = r.contact_id) as client_kind,
            -- Кто вправе менять запись клиента: тот, кто его ведёт.
            (select c.owner_agent_id = ?1
               from contacts c where c.id = r.contact_id) as client_mine
       from requirements r
       left join agents ag on ag.id = r.agent_id
       -- Объявление, по которому позвонили; left join, потому что его
       -- могли удалить, а связь в строке осталась.
       left join objects so on so.id = r.source_object_id
      where r.id = ?2`,
    me.id, id,
  );

  return row && {
    ...row,
    zones: jsonArray<string>(row.zones),
    rooms: jsonArray<number>(row.rooms),
    kinds: jsonArray<string>(row.kinds),
    subkinds: jsonArray<string>(row.subkinds),
    needs: jsonArray<string>(row.needs),
    client_mine: row.client_mine === 1,
  };
}

/** Подборы по потребности. Зеркало objectMatches, с объектом вместо клиента. */
export async function requirementMatches(requirementId: string) {
  const me = await asker();
  const visible = contactVisible('c', me.id, me.admin);

  const rows = await all<{
    match_id: string; requirement_id: string; object_id: string;
    match_status: string; showing_at: string | null;
    rejection_reason: string | null; address: string; zone: string | null;
    rooms: number | null; area: number | null; floor: number | null;
    price: number; price_minor: number; currency: string;
    publication_state: string; actual_at: string; deal_type: 'rent' | 'sale';
    mandate_id: string | null; contract_confirmed: number | null;
    commission_rule: string | null; partner_rate: number | null; partner_fee_minor: number | null;
    listing_agent_name: string | null;
    owner_name: string | null; deal_id: string | null; deal_status: string | null;
    deal_total: number | null; deal_listing: number | null; deal_closing: number | null;
    can_lead: number;
  }>(
    `select mt.id as match_id, mt.requirement_id, mt.object_id,
            mt.status as match_status, mt.showing_at, mt.rejection_reason,
            o.address, o.zone, o.rooms, o.area, o.floor,
            o.price_minor / 100.0 as price, o.price_minor, o.currency,
            o.publication_state, o.actual_at, o.deal_type,
            m.id as mandate_id, m.contract_confirmed, m.commission_rule, m.partner_rate, m.partner_fee_minor,
            la.full_name as listing_agent_name,
            (select case when ${visible.sql} then c.name end
               from object_ownerships oo join contacts c on c.id = oo.contact_id
              where oo.object_id = o.id and oo.role = 'owner' limit 1) as owner_name,
            d.id as deal_id, d.status as deal_status,
            d.commission_total_minor as deal_total,
            d.listing_share_minor as deal_listing,
            d.closing_share_minor as deal_closing,
            (mt.closing_agent_id = ?1 or mt.created_by_agent_id = ?1
             or r.agent_id = ?1) as can_lead
       from matches mt
       join objects o on o.id = mt.object_id
       join requirements r on r.id = mt.requirement_id
       left join mandates m on m.object_id = o.id and m.status = 'active'
       left join agents la on la.id = m.listing_agent_id
       left join deals d on d.match_id = mt.id
      where mt.requirement_id = ?2
      order by mt.created_at desc`,
    me.id, requirementId,
  );

  return rows.map((r) => {
    const fixed = r.deal_total !== null;
    const total = fixed
      ? r.deal_total
      : commissionTotal(r.deal_type, r.price_minor, parseRule(r.commission_rule));
    const shares = fixed
      ? { listing: r.deal_listing, closing: r.deal_closing }
      : commissionShares(total, { priceMinor: r.price_minor, rate: r.partner_rate, fee: r.partner_fee_minor });

    return {
      ...r,
      contract_confirmed: r.contract_confirmed === 1,
      commission_total: fromMinor(total),
      listing_share: fromMinor(shares.listing),
      closing_share: fromMinor(shares.closing),
      can_lead: r.can_lead === 1,
    };
  });
}

/** Опубликованные объекты, подходящие потребности, — для кнопки подбора. */
export async function matchableObjects(dealType: string) {
  await asker();
  return all<{
    id: string; address: string; zone: string | null; kind: string;
    rooms: number | null; area: number | null;
    price: number; currency: string; publication_state: string;
  }>(
    `select o.id, o.address, o.zone, o.kind, o.rooms, o.area,
            o.price_minor / 100.0 as price, o.currency, o.publication_state
       from objects o
      where o.deal_type = ? and o.publication_state <> 'withdrawn'
      order by o.actual_at desc limit 200`,
    dealType,
  );
}

export type PickRow = {
  id: string;
  address: string;
  zone: string | null;
  kind: string;
  rooms: number | null;
  area: number | null;
  price: number;
  currency: string;
  actual_at: string;
  listing_agent_name: string | null;
  /** Что сошлось, что мимо и о чём судить нечем. */
  fits: Criterion[];
  misses: Criterion[];
  unknown: Criterion[];
  near: Criterion[];
  /** Чем именно промах, словами: «дороже на 8%». Пусто у полных совпадений. */
  near_note: string;
};

export type Pick = {
  /** Условия сошлись все до единого. */
  exact: PickRow[];
  /** Один промах, и тот рядом: дороже на десяток процентов, соседняя комнатность. */
  close: PickRow[];
  /** Сколько условий у потребности вообще задано. Ноль — подбирать не по чему. */
  criteria: number;
  /**
   * Курса нет, а сомовые объекты есть: часть бюджетов непроверяема, и
   * список неполон. Экран обязан это сказать, а не молчать.
   */
  rateMissing: boolean;
  /** Сколько объектов вообще просмотрели, прежде чем отобрать. */
  looked: number;
};

/** Сколько кандидатов разбираем. Весь каталог в память не поднимаем. */
const PICK_LOOK = 400;

/** Сколько показываем в каждом из двух списков. */
const PICK_SHOW = 8;

/**
 * Спрос на объект: кому он подходит и кому дорог.
 *
 * Обратная сторона подбора. Подбор отвечает «что предложить этому
 * клиенту», а здесь — «кому нужен этот объект», и считается тем же
 * разбором (judge), чтобы два экрана не разошлись в оценке одной пары.
 *
 * ВТОРАЯ ГРУППА — ГЛАВНАЯ. Это заявки, где сошлось всё, кроме бюджета,
 * и объект им дорог. Их наибольший бюджет — цена, по которой покупатель
 * есть уже сейчас, а не предположение о рынке. Такой довод собственнику
 * понятнее любого сравнения: «за эти деньги вас ждут трое».
 *
 * Заявки без бюджета в эту группу не попадают вовсе — не потому, что их
 * мало жаль, а потому что промах по незаполненному полю не промах.
 */
export async function demandFor(objectId: string): Promise<{
  fits: number;
  /**
   * Сколько из них назвали бюджет.
   *
   * Без этого числа «подходит 167 заявок» звучит как очередь из
   * покупателей, а на деле у большинства заполнено одно условие — вид
   * недвижимости, — и «подходит» значит лишь «не противоречит». Агент
   * должен видеть, какой доли этой сотни касается разговор о цене.
   */
  fitsWithBudget: number;
  /**
   * Кому именно подходит — первые восемь, чтобы было кому звонить.
   *
   * Без списка число «подходит 7 заявок» остаётся похвальбой: агент
   * прочитал его, кивнул и ничего не сделал, потому что непонятно,
   * кому звонить. Имя клиента — за тем же предикатом видимости, что и
   * везде: инвариант 4 не делает исключения для этого блока.
   */
  top: {
    id: string; client_name: string | null; deal_type: string;
    budget_max: number | null; budget_currency: string; zones: string;
  }[];
  tooDear: { count: number; topBudgetMinor: number } | null;
} | null> {
  const me = await asker();
  const visible = contactVisible('c', me.id, me.admin);

  // Три запроса разом: вид сделки заявкам подсказывает сама база, а не
  // ответ на первый запрос, и ждать его не нужно.
  const objectSoon = one<{
    deal_type: 'rent' | 'sale'; kind: string; subkind: string | null;
    address: string; zone: string | null;
    rooms: number | null; area: number | null; price: number; currency: string;
  }>(
    `select deal_type, kind, subkind, address, zone, rooms, area,
            price_minor / 100.0 as price, currency
       from objects where id = ?`,
    objectId,
  );

  const rowsSoon = all<{
    id: string; budget_min_minor: number | null; budget_max_minor: number | null;
    budget_currency: string; zones: string; rooms: string; kinds: string;
    subkinds: string; area_min: number | null; area_max: number | null;
    client_name: string | null;
  }>(
    `select r.id, r.budget_min_minor, r.budget_max_minor, r.budget_currency,
            r.zones, r.rooms, r.kinds, r.subkinds, r.area_min, r.area_max,
            (select case when ${visible.sql} then c.name end
               from contacts c where c.id = r.contact_id) as client_name
       from requirements r
      where r.deal_type = (select deal_type from objects where id = ?)
        and r.status not in ('closed', 'lost')`,
    ...visible.params, objectId,
  );

  const [o, rows, usd] = await Promise.all([objectSoon, rowsSoon, usdRate()]);
  if (!o) return null;

  const rate = usd?.som_per_unit ?? null;
  const obj: MatchObject = {
    deal_type: o.deal_type, kind: o.kind, subkind: o.subkind,
    address: o.address, zone: o.zone,
    rooms: o.rooms, area: o.area, price: o.price, currency: o.currency,
  };

  let fits = 0;
  let fitsWithBudget = 0;
  const top: NonNullable<Awaited<ReturnType<typeof demandFor>>>['top'] = [];
  const dear: number[] = [];

  for (const r of rows) {
    const req: MatchRequirement = {
      deal_type: o.deal_type,
      budgetMin: r.budget_min_minor === null ? null : r.budget_min_minor / 100,
      budgetMax: r.budget_max_minor === null ? null : r.budget_max_minor / 100,
      budgetCurrency: r.budget_currency,
      zones: jsonArray<string>(r.zones),
      rooms: jsonArray<number>(r.rooms),
      kinds: jsonArray<string>(r.kinds),
      subkinds: jsonArray<string>(r.subkinds),
      areaMin: r.area_min,
      areaMax: r.area_max,
    };

    // ЗАЯВКА БЕЗ УСЛОВИЙ ПОДХОДИТ ВСЕМУ, и это не совпадение, а пустая
    // строка в базе: ни бюджета, ни района, ни комнат. Разбор честно
    // отвечает «промахов нет» — промахнуться не обо что, — и без этой
    // проверки объекту «подходило» 325 заявок из 1343. Число, которое
    // агент не может повторить глазами, хуже отсутствующего: один раз
    // ему поверят, второй раз перестанут верить и остальным.
    const criteria =
      (req.budgetMin !== null || req.budgetMax !== null ? 1 : 0)
      + (req.zones.length ? 1 : 0)
      + (req.rooms.length ? 1 : 0)
      + (req.kinds.length ? 1 : 0)
      + (req.areaMin !== null || req.areaMax !== null ? 1 : 0);
    if (criteria === 0) continue;

    const v = judge(req, obj, rate);
    if (v.misses.length === 0 && v.unknown.length === 0) {
      fits++;
      if (req.budgetMin !== null || req.budgetMax !== null) fitsWithBudget++;
      // Сначала те, кто назвал бюджет: с ними разговор предметнее, а
      // восемь строк — всё, что помещается в блок, не превращая его в
      // ещё один список заявок.
      if (top.length < 8) {
        top.push({
          id: r.id, client_name: r.client_name, deal_type: o.deal_type,
          budget_max: r.budget_max_minor === null ? null : r.budget_max_minor / 100,
          budget_currency: r.budget_currency, zones: r.zones,
        });
      }
      continue;
    }

    // Дорог — значит промах РОВНО по бюджету и именно вверх: заявка с
    // бюджетом выше нашей цены тоже «мимо по бюджету», но снижение ей
    // ничем не поможет.
    if (v.misses.length === 1 && v.misses[0] === 'budget' && v.unknown.length === 0
        && r.budget_max_minor !== null
        && r.budget_max_minor < Math.round(o.price * 100)
        && r.budget_currency === o.currency) {
      dear.push(r.budget_max_minor);
    }
  }

  top.sort((a, b) => (b.budget_max ?? -1) - (a.budget_max ?? -1));

  return {
    fits,
    fitsWithBudget,
    top,
    tooDear: dear.length === 0 ? null
      : { count: dear.length, topBudgetMinor: Math.max(...dear) },
  };
}

/**
 * Автоподбор под потребность: что предложить и почему.
 *
 * Раньше кнопка подбора давала выпадающий список из двухсот объектов
 * того же типа сделки — без бюджета, района и комнат, — и выбирал
 * агент глазами. Это не подбор, это каталог в другой обёртке.
 *
 * Отбор идёт тем же разбором (judge), что и отслеживание, поэтому
 * подбор и трек не могут разойтись в оценке одного объекта. Отличие
 * одно: трек отвечает да/нет, а здесь показываются ещё и те, что мимо,
 * но рядом, — с явной подписью, чем именно мимо.
 *
 * Показываются только ПОЛНЫЕ совпадения и промахи «рядом». Объект,
 * мимо по двум условиям, не показывается вовсе: список, в котором надо
 * отсеивать глазами, ничем не лучше прежнего выпадающего.
 */
export async function pickForRequirement(requirementId: string): Promise<Pick | null> {
  await asker();

  const r = await one<{
    deal_type: 'rent' | 'sale';
    budget_min_minor: number | null; budget_max_minor: number | null;
    budget_currency: string;
    zones: string; rooms: string; kinds: string; subkinds: string;
    area_min: number | null; area_max: number | null;
  }>(
    `select deal_type, budget_min_minor, budget_max_minor, budget_currency,
            zones, rooms, kinds, subkinds, area_min, area_max
       from requirements where id = ?`,
    requirementId,
  );
  if (!r) return null;

  const req: MatchRequirement = {
    deal_type: r.deal_type,
    budgetMin: r.budget_min_minor === null ? null : r.budget_min_minor / 100,
    budgetMax: r.budget_max_minor === null ? null : r.budget_max_minor / 100,
    budgetCurrency: r.budget_currency,
    zones: jsonArray<string>(r.zones),
    rooms: jsonArray<number>(r.rooms),
    kinds: jsonArray<string>(r.kinds),
    subkinds: jsonArray<string>(r.subkinds),
    areaMin: r.area_min,
    areaMax: r.area_max,
  };

  const criteria =
    (req.budgetMin !== null || req.budgetMax !== null ? 1 : 0)
    + (req.zones.length ? 1 : 0)
    + (req.rooms.length ? 1 : 0)
    + (req.kinds.length ? 1 : 0)
    + ((req.subkinds ?? []).length ? 1 : 0)
    + (req.areaMin !== null || req.areaMax !== null ? 1 : 0);

  // Ни одного условия — подбирать не по чему, и выдавать весь каталог
  // под видом подбора было бы обманом. Пусть экран попросит заполнить.
  if (criteria === 0) {
    return { exact: [], close: [], criteria: 0, rateMissing: false, looked: 0 };
  }

  // Уже подобранное не предлагаем заново: оно и так на этой же странице,
  // выше, со своим статусом.
  const rows = await all<{
    id: string; address: string; zone: string | null; kind: string;
    subkind: string | null;
    rooms: number | null; area: number | null; price: number; currency: string;
    actual_at: string; listing_agent_name: string | null;
  }>(
    `select o.id, o.address, o.zone, o.kind, o.subkind, o.rooms, o.area,
            o.price_minor / 100.0 as price, o.currency, o.actual_at,
            ag.full_name as listing_agent_name
       from objects o
       left join agents ag on ag.id = o.created_by_agent_id
      where o.deal_type = ?1
        and o.publication_state <> 'withdrawn'
        and not exists (select 1 from matches m
                         where m.object_id = o.id and m.requirement_id = ?2)
      order by o.actual_at desc
      limit ${PICK_LOOK}`,
    r.deal_type, requirementId,
  );

  const rate = (await usdRate())?.som_per_unit ?? null;

  const exact: PickRow[] = [];
  const close: PickRow[] = [];
  let rateMissing = false;

  for (const o of rows) {
    if (rate === null && o.currency !== 'USD') rateMissing = true;

    const obj: MatchObject = {
      deal_type: r.deal_type, kind: o.kind, subkind: o.subkind,
      address: o.address, zone: o.zone,
      rooms: o.rooms, area: o.area, price: o.price, currency: o.currency,
    };
    const v = judge(req, obj, rate);
    const row: PickRow = {
      ...o, ...v,
      near_note: v.near.length === 1 ? nearNote(req, obj, rate, v.near[0]) : '',
    };

    // Неясность — не совпадение: объект без площади не выдаём за
    // подходящий по площади. Но и в «рядом» ему не место: «рядом» это
    // известный промах, а не незнание.
    if (v.misses.length === 0 && v.unknown.length === 0) exact.push(row);
    else if (v.misses.length === 1 && v.near.length === 1 && v.unknown.length === 0) {
      close.push(row);
    }
  }

  // Внутри каждой кучки — свежие впереди: цена и фотографии у давнего
  // объявления чаще всего уже не те.
  const byFresh = (a: PickRow, b: PickRow) => b.actual_at.localeCompare(a.actual_at);
  exact.sort(byFresh);
  close.sort(byFresh);

  return {
    exact: exact.slice(0, PICK_SHOW),
    close: close.slice(0, PICK_SHOW),
    criteria,
    rateMissing,
    looked: rows.length,
  };
}

// ---------------------------------------------------------------------------
// Сделки
// ---------------------------------------------------------------------------

export type DealListItem = {
  id: string;
  status: string;
  address: string;
  deal_type: 'rent' | 'sale';
  object_price: number;
  currency: string;
  final_price: number | null;
  failure_reason: string | null;
  /** Имя клиента — только тому, кому инвариант 4 его открывает. */
  client_name: string | null;
  /** Участник ли спрашивающий: смотреть сделку можно, менять — не всем. */
  can_act: boolean;
  /** Суммы посчитаны на лету, а не зафиксированы при закрытии. */
  is_indicative: boolean;
  commission_total: number | null;
  listing_share: number | null;
  closing_share: number | null;
  listing_agent_name: string | null;
  closing_agent_name: string | null;
  created_at: string;
  closed_at: string | null;
  /** С какого момента сделка стоит на нынешнем этапе: последняя смена
   *  этапа в журнале, а без неё — создание сделки. */
  stage_since: string;
};

/** Какие сделки показывать: идущие или завершённые. */
export type DealScope = 'open' | 'done';

/**
 * Сколько сделок в каждой вкладке.
 *
 * Считает база: подпись вкладки должна показывать всё, а не то, что
 * уместилось на странице.
 */
/**
 * Воронка: аренда или продажа.
 *
 * Не своё поле у сделки, а тип объекта, вокруг которого она идёт. Завести
 * рядом второй признак означало бы однажды получить сделку, которая по
 * объекту аренда, а по себе продажа.
 */
export type DealFunnel = 'rent' | 'sale';

export async function dealCounts(
  funnel?: DealFunnel | null,
): Promise<Record<DealScope, number>> {
  const me = await asker();
  const party = dealParty('d', me.id, me.admin);

  const row = await one<{ open: number; done: number }>(
    `select
       sum(case when d.status in ('closed', 'failed') then 0 else 1 end) as open,
       sum(case when d.status in ('closed', 'failed') then 1 else 0 end) as done
     from deals d
     join objects o on o.id = d.object_id
     where ${party.sql} and (?2 is null or o.deal_type = ?2)`,
    me.id, funnel ?? null,
  );

  return { open: row?.open ?? 0, done: row?.done ?? 0 };
}

/** Сколько сделок в каждой воронке — для подписей переключателя. */
export async function dealFunnelCounts(): Promise<Record<DealFunnel, number>> {
  const me = await asker();
  const party = dealParty('d', me.id, me.admin);

  const row = await one<{ rent: number; sale: number }>(
    `select
       sum(case when o.deal_type = 'rent' then 1 else 0 end) as rent,
       sum(case when o.deal_type = 'sale' then 1 else 0 end) as sale
     from deals d
     join objects o on o.id = d.object_id
     where ${party.sql} and d.status not in ('closed', 'failed')`,
    me.id,
  );

  return { rent: row?.rent ?? 0, sale: row?.sale ?? 0 };
}

export async function dealList(
  sort?: string | null,
  dir?: 'asc' | 'desc',
  scope: DealScope = 'open',
  page?: number | null,
  perPage?: number | null,
  funnel?: DealFunnel | null,
): Promise<Page<DealListItem>> {
  const me = await asker();
  const party = dealParty('d', me.id, me.admin);

  const visible = contactVisible('c', me.id, me.admin);

  const rows = await all<{
    id: string; status: string; address: string; deal_type: 'rent' | 'sale';
    total_count: number;
    final_price_minor: number | null; price_minor: number; currency: string;
    failure_reason: string | null;
    commission_total_minor: number | null;
    listing_share_minor: number | null; closing_share_minor: number | null;
    commission_rule: string | null; partner_rate: number | null; partner_fee_minor: number | null;
    listing_agent_name: string | null; closing_agent_name: string | null;
    client_name: string | null; can_act: number;
    created_at: string; closed_at: string | null; moved_at: string | null;
  }>(
    `select d.id, d.status, o.address, o.deal_type,
            (select max(a.at) from audit_log a
              where a.entity_type = 'deals' and a.entity_id = d.id
                and json_extract(a.diff, '$.status') is not null) as moved_at,
            d.final_price_minor, o.price_minor, o.currency, m.commission_rule, m.partner_rate, m.partner_fee_minor,
            d.failure_reason,
            d.commission_total_minor, d.listing_share_minor, d.closing_share_minor,
            la.full_name as listing_agent_name,
            ca.full_name as closing_agent_name,
            (select case when ${visible.sql} then c.name end
               from requirements r join contacts c on c.id = r.contact_id
              where r.id = d.requirement_id) as client_name,
            (${party.sql}) as can_act,
            count(*) over () as total_count,
            d.created_at, d.closed_at
       from deals d
       join objects o on o.id = d.object_id
       join mandates m on m.id = d.mandate_id
       left join agents la on la.id = d.listing_agent_id
       left join agents ca on ca.id = d.closing_agent_id
      where ${party.sql}
        and d.status ${scope === 'done' ? 'in' : 'not in'} ('closed', 'failed')
        and (?2 is null or o.deal_type = ?2)
      ${orderBy({
        address: 'o.search_text',
        status: 'd.status',
        price: 'coalesce(d.final_price_minor, o.price_minor)',
        created: 'd.created_at',
      }, 'd.created_at desc', sort, dir)} ${limitOffset(page, perPage)}`,
    me.id, funnel ?? null,
  );

  const items = rows.map((r) => {
    // До закрытия суммы индикативны и считаются на лету; после закрытия
    // отдаются зафиксированные. Записывать индикативные нельзя — записанные
    // означали бы, что деньги уже поделены.
    const fixed = r.commission_total_minor !== null;
    const total = fixed
      ? r.commission_total_minor
      : commissionTotal(r.deal_type, r.final_price_minor ?? r.price_minor,
                        parseRule(r.commission_rule));
    const shares = fixed
      ? { listing: r.listing_share_minor, closing: r.closing_share_minor }
      : commissionShares(total, { priceMinor: r.price_minor, rate: r.partner_rate, fee: r.partner_fee_minor });

    return {
      id: r.id,
      status: r.status,
      address: r.address,
      deal_type: r.deal_type,
      object_price: fromMinor(r.price_minor) ?? 0,
      currency: r.currency,
      failure_reason: r.failure_reason,
      client_name: r.client_name,
      can_act: r.can_act === 1,
      is_indicative: !fixed,
      final_price: fromMinor(r.final_price_minor),
      commission_total: fromMinor(total),
      listing_share: fromMinor(shares.listing),
      closing_share: fromMinor(shares.closing),
      listing_agent_name: r.listing_agent_name,
      closing_agent_name: r.closing_agent_name,
      created_at: r.created_at,
      closed_at: r.closed_at,
      stage_since: r.moved_at ?? r.created_at,
    };
  });

  return { total: rows[0]?.total_count ?? 0, rows: items };
}

/**
 * Карточка сделки.
 *
 * Видят только стороны. Суммы: до закрытия индикативные и считаются на
 * лету, после закрытия — зафиксированные. is_indicative говорит странице,
 * какие именно она показывает: иначе агент не отличит «посчитали» от
 * «договорились».
 */
export async function dealCard(id: string) {
  const me = await asker();
  const party = dealParty('d', me.id, me.admin);
  const visible = contactVisible('c', me.id, me.admin);

  const row = await one<{
    id: string; status: string; created_at: string; closed_at: string | null;
    final_price_minor: number | null; failure_reason: string | null;
    object_id: string; requirement_id: string; match_id: string; mandate_id: string;
    address: string; deal_type: 'rent' | 'sale'; zone: string | null;
    rooms: number | null; object_price_minor: number; currency: string;
    commission_rule: string | null; partner_rate: number | null; partner_fee_minor: number | null;
    listing_agent_name: string | null; closing_agent_name: string | null;
    commission_total_minor: number | null; listing_share_minor: number | null;
    closing_share_minor: number | null;
    client_name: string | null; owners: string | null; can_act: number;
    client_id: string | null; client_phone: string | null;
    area: number | null; kind: string; photos: string | null;
  }>(
    `select d.id, d.status, d.created_at, d.closed_at, d.final_price_minor,
            d.failure_reason, d.object_id, d.requirement_id, d.match_id,
            d.mandate_id, o.address, o.deal_type, o.zone, o.rooms,
            o.price_minor as object_price_minor, o.currency, m.commission_rule, m.partner_rate, m.partner_fee_minor,
            la.full_name as listing_agent_name,
            ca.full_name as closing_agent_name,
            d.commission_total_minor, d.listing_share_minor, d.closing_share_minor,
            (select case when ${visible.sql} then c.name end
               from requirements r join contacts c on c.id = r.contact_id
              where r.id = d.requirement_id) as client_name,
            (select case when ${visible.sql} then c.id end
               from requirements r join contacts c on c.id = r.contact_id
              where r.id = d.requirement_id) as client_id,
            -- Телефон клиента — за тем же условием, что и имя: сторонам
            -- идущей сделки инвариант 4 его открывает, и карточку сделки
            -- открывают прежде всего затем, чтобы позвонить.
            (select case when ${visible.sql} then
                      (select cp.phone from contact_phones cp
                        where cp.contact_id = c.id
                        order by cp.is_primary desc limit 1) end
               from requirements r join contacts c on c.id = r.contact_id
              where r.id = d.requirement_id) as client_phone,
            o.area, o.kind, o.photos,
            (select group_concat(case when ${visible.sql} then c.name end, ', ')
               from object_ownerships oo join contacts c on c.id = oo.contact_id
              where oo.object_id = d.object_id) as owners,
            (${party.sql}) as can_act
       from deals d
       join objects o on o.id = d.object_id
       join mandates m on m.id = d.mandate_id
       left join agents la on la.id = d.listing_agent_id
       left join agents ca on ca.id = d.closing_agent_id
      where d.id = ?2 and ${party.sql}`,
    me.id, id,
  );
  if (!row) return null;

  const fixed = row.commission_total_minor !== null;
  const total = fixed
    ? row.commission_total_minor
    : commissionTotal(row.deal_type, row.final_price_minor ?? row.object_price_minor,
                      parseRule(row.commission_rule));
  const shares = fixed
    ? { listing: row.listing_share_minor, closing: row.closing_share_minor }
    : commissionShares(total, {
      priceMinor: row.final_price_minor ?? row.object_price_minor, rate: row.partner_rate, fee: row.partner_fee_minor,
    });

  return {
    ...row,
    final_price: fromMinor(row.final_price_minor),
    object_price: fromMinor(row.object_price_minor) ?? 0,
    commission_total: fromMinor(total),
    listing_share: fromMinor(shares.listing),
    closing_share: fromMinor(shares.closing),
    is_indicative: !fixed,
    can_act: row.can_act === 1,
  };
}

// ---------------------------------------------------------------------------
// Активности
// ---------------------------------------------------------------------------

export type ActivityItem = {
  id: string;
  kind: string;
  entity_type: string;
  entity_id: string;
  body: string | null;
  due_at: string | null;
  done: boolean;
  done_at: string | null;
  is_shared: boolean;
  created_at: string;
  agent_id: string;
  agent_name: string | null;
  mine: boolean;
  overdue: boolean;
  entity_title: string | null;
  /** Вложения записи: снимки переписок, фото с осмотра, документы. */
  files?: ActivityFile[];
  mentions?: ActivityMention[];
  /** Находки отслеживания — у дневной задачи робота. */
  finds?: Find[];
};

export type ActivityFile = { id: string; note: string | null; mine: boolean };

/** Кто отмечен в записи и дошло ли до него. */
export type ActivityMention = { id: string; name: string; delivered: boolean };

/**
 * Заголовок сущности, к которой привязана активность.
 *
 * nameShown — когда имя клиента можно назвать. В своих делах — всегда, а
 * в списке чужих задача коллеги видна, но клиент в ней может быть не для
 * всех: инвариант 4 действует и здесь.
 */
const entityTitle = (nameShown = '1 = 1') => `case a.entity_type
  when 'object'      then case when ${HAS_MANY_FINDS} then '${MANY_FINDS}'
                       else (select o.address from objects o where o.id = a.entity_id) end
  when 'contact'     then (select case when ${nameShown} then c.name else 'контакт скрыт' end
                             from contacts c where c.id = a.entity_id)
  when 'requirement' then (select coalesce(case when ${nameShown} then c.name end, 'клиент скрыт') from requirements r
                             left join contacts c on c.id = r.contact_id
                            where r.id = a.entity_id)
  when 'deal'        then (select o.address from deals d join objects o on o.id = d.object_id
                            where d.id = a.entity_id)
  when 'match'       then (select o.address from matches mt join objects o on o.id = mt.object_id
                            where mt.id = a.entity_id)
  when 'mandate'     then (select o.address from mandates md join objects o on o.id = md.object_id
                            where md.id = a.entity_id)
end`;

const ENTITY_TITLE = entityTitle();

/** Дело, а не запись о случившемся. */
const IS_TASK = `a.kind in (${TASK_KINDS.map((k) => `'${k}'`).join(', ')})`;

function toActivity(r: Omit<ActivityItem, 'done' | 'is_shared' | 'mine' | 'overdue'> & {
  done: number; is_shared: number; mine: number; overdue: number;
}): ActivityItem {
  return {
    ...r,
    done: r.done === 1,
    is_shared: r.is_shared === 1,
    mine: r.mine === 1,
    overdue: r.overdue === 1,
  };
}

/**
 * Кому видна запись ленты.
 *
 * Своя — всегда. Админу — всё. Общая — агентам ПОДТВЕРЖДЁННОГО агентства
 * её автора, то же правило и те же три условия, что у адреса, телефона
 * собственника и переписок.
 *
 * Раньше этого условия в запросе не было вовсе: лента отдавала каждую
 * запись любому, кто открывал карточку, — в том числе агенту чужого
 * агентства, — хотя под формой было написано, что запись видят только
 * автор и администратор. Интерфейс обещал, запрос не держал.
 */
const ACTIVITY_VISIBLE = `
  a.agent_id = ?1
  or exists (select 1 from agents vadm where vadm.id = ?1 and vadm.role = 'admin')
  or (a.is_shared = 1 and exists (
        select 1 from agents vme
          join agents vauthor on vauthor.organization_id = vme.organization_id
         where vme.id = ?1
           and vme.organization_id is not null
           and vme.org_confirmed = 1
           and vauthor.org_confirmed = 1
           and vauthor.id = a.agent_id))
`;

export async function activityFeed(
  entityType: string,
  entityId: string,
): Promise<ActivityItem[]> {
  const me = await asker();
  const at = new Date().toISOString();

  const rows = await all<Parameters<typeof toActivity>[0]>(
    `select a.id, a.kind, a.entity_type, a.entity_id, a.body, a.due_at,
            a.done, a.done_at, a.is_shared, a.created_at, a.agent_id,
            ag.full_name as agent_name,
            (a.agent_id = ?1) as mine,
            (a.done = 0 and a.due_at is not null and a.due_at < ?4) as overdue,
            ${ENTITY_TITLE} as entity_title
       from activities a
       left join agents ag on ag.id = a.agent_id
      where a.entity_type = ?2 and a.entity_id = ?3
        and (${ACTIVITY_VISIBLE})
      order by coalesce(a.due_at, a.created_at) desc limit 200`,
    me.id, entityType, entityId, at,
  );

  const items = rows.map(toActivity);
  if (items.length === 0) return items;

  // Вложения — вторым запросом по уже отобранным записям, а не join'ом:
  // у записи их может быть несколько, и join размножил бы саму запись.
  // Проверять права на вложения отдельно не нужно: записи здесь уже
  // прошли проверку видимости, а вложение видно тем же, кому запись.
  const filesSoon = all<{ id: string; entity_id: string; note: string | null;
    uploaded_by_agent_id: string }>(
    `select id, entity_id, note, uploaded_by_agent_id from proofs
      where entity_type = 'activity'
        and entity_id in (${holders(items.length)})
      order by created_at`,
    ...items.map((i) => i.id),
  );

  /* Отметки — отдельным запросом, по той же причине, что и вложения:
     отмеченных в записи бывает двое, и join размножил бы саму запись.
     Права отдельно не проверяются — отметка видна тем же, кому запись. */
  const markedSoon = all<{ activity_id: string; agent_id: string;
    full_name: string; status: string }>(
    `select m.activity_id, m.agent_id, ag.full_name, m.status
       from activity_mentions m
       join agents ag on ag.id = m.agent_id
      where m.activity_id in (${holders(items.length)})
      order by ag.full_name`,
    ...items.map((i) => i.id),
  );

  // Друг друга они не ждут: каждое ожидание — ещё одна дорога до базы.
  const [files, marked, finds] = await Promise.all([filesSoon, markedSoon, findsOf(me, items)]);

  const byActivity = new Map<string, ActivityFile[]>();
  for (const f of files) {
    const list = byActivity.get(f.entity_id) ?? [];
    list.push({ id: f.id, note: f.note, mine: f.uploaded_by_agent_id === me.id });
    byActivity.set(f.entity_id, list);
  }

  const byMention = new Map<string, ActivityMention[]>();
  for (const m of marked) {
    const list = byMention.get(m.activity_id) ?? [];
    list.push({ id: m.agent_id, name: m.full_name, delivered: m.status === 'sent' });
    byMention.set(m.activity_id, list);
  }

  return items.map((i) => ({
    ...i,
    files: byActivity.get(i.id) ?? [],
    mentions: byMention.get(i.id) ?? [],
    finds: finds.get(i.id),
  }));
}

/** Клиентов на объект: остальные — на карточке объекта, «кому подходит». */
const FIND_CLIENTS = 8;

/**
 * Находки дневных задач: объект и клиенты, которым он подошёл.
 *
 * Имя клиента — под инвариантом 4, кроме своих задач: робот ставит их по
 * заявкам самого агента.
 */
async function findsOf(
  me: Asker, items: Array<{ id: string; agent_id: string }>,
): Promise<Map<string, Find[]>> {
  const out = new Map<string, Find[]>();
  if (items.length === 0) return out;

  const rows = await all<Omit<Find, 'clients' | 'place'> & {
    activity_id: string; requirement_id: string; name: string | null;
    zone: string | null; landmark: string | null; city: string | null;
  }>(
    `select * from (
       select f.activity_id, f.object_id, f.requirement_id,
              o.landmark, o.zone, o.city, o.deal_type, o.kind, o.rooms, o.area,
              o.price_minor / 100.0 as price, o.currency,
              case when a.agent_id = ?1 or ${contactVisible('c', me.id, me.admin).sql}
                   then c.name end as name,
              count(*) over (partition by f.activity_id, f.object_id) as total,
              row_number() over (partition by f.activity_id, f.object_id
                                     order by r.created_at desc, r.id) as nth
         from track_finds f
         join activities a on a.id = f.activity_id
         join objects o on o.id = f.object_id
         join requirements r on r.id = f.requirement_id
         left join contacts c on c.id = r.contact_id
        where f.activity_id in (select value from json_each(?2)))
      where nth <= ?3
      order by activity_id, total desc, object_id, nth`,
    me.id, JSON.stringify(items.map((i) => i.id)), FIND_CLIENTS,
  );

  for (const row of rows) {
    const list = out.get(row.activity_id) ?? [];
    out.set(row.activity_id, list);
    let find = list[list.length - 1];
    if (find?.object_id !== row.object_id) {
      find = {
        object_id: row.object_id, place: publicPlace(row), deal_type: row.deal_type,
        kind: row.kind, rooms: row.rooms, area: row.area, price: row.price,
        currency: row.currency, total: row.total, clients: [],
      };
      list.push(find);
    }
    find.clients.push({
      requirement_id: row.requirement_id,
      // Имя из одного номера — не имя: на карточке заявки номер и так есть.
      name: row.name && /\p{L}/u.test(nameWithoutPhone(row.name))
        ? nameWithoutPhone(row.name) : 'клиент',
    });
  }
  return out;
}

/** Какие дела показывать: просроченные, со сроком впереди или без срока. */
export type ActivityScope = 'overdue' | 'due' | 'nodate';

const ACTIVITY_SCOPE: Record<ActivityScope, string> = {
  overdue: 'a.due_at is not null and a.due_at < ?2',
  due: 'a.due_at is not null and a.due_at >= ?2',
  nodate: 'a.due_at is null',
};

/**
 * Личный список дел одной вкладкой.
 *
 * Раньше страница брала двести незакрытых записей и делила их на разделы
 * уже в браузере. Пока записей мало, разница незаметна; на двести первой
 * просроченная задача просто перестала бы показываться — молча.
 *
 * Поэтому разделы стали вкладками: условие ушло в запрос, и каждая
 * вкладка листается своими страницами.
 *
 * Только дела: заметки живут на карточке, к которой относятся.
 *
 * whose — чьи: без него свои, 'all' — всех, чьи записи мне видны, иначе
 * агент по идентификатору. Видимость проверяет запрос, а не страница:
 * подставленный в адрес чужой агент даёт пустой список.
 */
export async function myActivities(
  scope: ActivityScope = 'overdue',
  page?: number | null,
  perPage?: number | null,
  whose?: string | null,
): Promise<Page<ActivityItem>> {
  const me = await asker();
  const at = new Date().toISOString();
  const named = `(a.agent_id = ?1 or ${contactVisible('c', me.id, me.admin).sql})`;

  const rows = await all<Parameters<typeof toActivity>[0] & { total_count: number }>(
    `select a.id, a.kind, a.entity_type, a.entity_id, a.body, a.due_at,
            a.done, a.done_at, a.is_shared, a.created_at, a.agent_id,
            ag.full_name as agent_name,
            (a.agent_id = ?1) as mine,
            (a.done = 0 and a.due_at is not null and a.due_at < ?2) as overdue,
            ${entityTitle(named)} as entity_title,
            count(*) over () as total_count
       from activities a
       left join agents ag on ag.id = a.agent_id
      where (?3 is null or a.agent_id = ?3) and a.done = 0 and ${IS_TASK}
        and (${ACTIVITY_VISIBLE})
        and ${ACTIVITY_SCOPE[scope] ?? ACTIVITY_SCOPE.overdue}
      order by a.due_at is null, a.due_at ${limitOffset(page, perPage)}`,
    me.id, at, ownerParam(whose, me.id),
  );

  const items = rows.map(toActivity);
  const finds = await findsOf(me, items);
  return {
    total: rows[0]?.total_count ?? 0,
    rows: items.map((i) => ({ ...i, finds: finds.get(i.id) })),
  };
}

/**
 * Сколько дел в каждой вкладке.
 *
 * Одним запросом и в базе: подписи вкладок должны показывать всё, а не то,
 * что уместилось на странице. Просроченное число — главное на экране, и
 * врать ему нельзя.
 */
export async function myActivityCounts(
  whose?: string | null,
): Promise<Record<ActivityScope, number>> {
  const me = await asker();
  const at = new Date().toISOString();

  const row = await one<{ overdue: number; due: number; nodate: number }>(
    `select
       sum(case when a.due_at is not null and a.due_at < ?2 then 1 else 0 end) as overdue,
       sum(case when a.due_at is not null and a.due_at >= ?2 then 1 else 0 end) as due,
       sum(case when a.due_at is null then 1 else 0 end) as nodate
     from activities a
     where (?3 is null or a.agent_id = ?3) and a.done = 0 and ${IS_TASK}
       and (${ACTIVITY_VISIBLE})`,
    me.id, at, ownerParam(whose, me.id),
  );

  return {
    overdue: row?.overdue ?? 0,
    due: row?.due ?? 0,
    nodate: row?.nodate ?? 0,
  };
}

/** Чьи дела: пусто — свои, 'all' — без условия, иначе названный агент. */
function ownerParam(whose: string | null | undefined, me: string): string | null {
  if (!whose || whose === 'me') return me;
  return whose === 'all' ? null : whose;
}

/**
 * У кого сколько незакрытых дел — для выбора «чьи».
 *
 * Свои отдаются всегда, даже когда их ноль: без них некуда вернуться.
 * Чужие — только те, что видны по общему правилу ленты.
 */
export async function taskOwners(): Promise<Array<{ id: string; name: string; mine: boolean; open: number }>> {
  const me = await asker();
  const rows = await all<{ id: string; name: string; mine: number; open: number }>(
    `select ag.id, coalesce(nullif(trim(ag.full_name), ''), 'Без имени') as name,
            (ag.id = ?1) as mine, count(a.id) as open
       from agents ag
       left join activities a on a.agent_id = ag.id and a.done = 0 and ${IS_TASK}
        and (${ACTIVITY_VISIBLE})
      group by ag.id
     having ag.id = ?1 or count(a.id) > 0`,
    me.id,
  );
  return rows
    .map((r) => ({ ...r, mine: r.mine === 1 }))
    .sort((x, y) => Number(y.mine) - Number(x.mine) || x.name.localeCompare(y.name, 'ru'));
}

/**
 * Полоса дел: ближайшее со сроком плюс сколько всего.
 *
 * Живёт в макете кабинета и едет со всеми экранами. Смысл в этом и есть:
 * список дел отдельной страницей видит только тот, кто на неё зашёл, а
 * показ в шесть вечера должен попадаться на глаза тому, кто весь день
 * сидит в воронке.
 *
 * Берутся ТОЛЬКО записи со сроком. Заметка без срока — не дело, и в
 * счётчике полосы она превратила бы правду в число: «Дел: 47», из
 * которых сорок — заметки прошлого года. Страница задач считает иначе,
 * и это её право: там у «без срока» своя вкладка, и человек видит, что
 * это за записи.
 *
 * Своё, незакрытое, в порядке срока — просроченное первым.
 */
export async function taskStrip(limit = 3): Promise<{
  total: number;
  overdue: number;
  rows: ActivityItem[];
}> {
  const me = await asker();
  const at = new Date().toISOString();

  const [rows, tally] = await Promise.all([
    all<Parameters<typeof toActivity>[0]>(
      `select a.id, a.kind, a.entity_type, a.entity_id, a.body, a.due_at,
              a.done, a.done_at, a.is_shared, a.created_at, a.agent_id,
              ag.full_name as agent_name,
              1 as mine,
              (a.due_at < ?2) as overdue,
              ${ENTITY_TITLE} as entity_title
         from activities a
         left join agents ag on ag.id = a.agent_id
        where a.agent_id = ?1 and a.done = 0 and a.due_at is not null and ${IS_TASK}
        order by a.due_at
        limit ?3`,
      me.id, at, limit,
    ),
    one<{ total: number; overdue: number }>(
      `select count(*) as total,
              sum(case when a.due_at < ?2 then 1 else 0 end) as overdue
         from activities a
        where a.agent_id = ?1 and a.done = 0 and a.due_at is not null and ${IS_TASK}`,
      me.id, at,
    ),
  ]);

  return {
    total: tally?.total ?? 0,
    overdue: tally?.overdue ?? 0,
    rows: rows.map(toActivity),
  };
}

/**
 * Последние записи агента — для главной кабинета.
 *
 * Это лента ТОГО, ЧТО УЖЕ СЛУЧИЛОСЬ: закрытые записи плюс заметки и
 * сообщения, которые не закрывают вовсе. Незакрытые задачи и показы сюда
 * не попадают намеренно — они стоят выше, в списке дел, и в ленте
 * повторялись бы строка в строку.
 *
 * Порядок по тому, когда запись закрыли или завели, а не по сроку:
 * «сегодня закрыл показ» важнее, чем «когда-то назначил звонок».
 *
 * Только свои: чужие активности видит карточка сущности, и мешать их в
 * личную ленту значило бы показывать на главной чужую работу.
 */
export async function recentActivity(limit = 6): Promise<ActivityItem[]> {
  const me = await asker();
  const at = new Date().toISOString();

  const rows = await all<Parameters<typeof toActivity>[0]>(
    `select a.id, a.kind, a.entity_type, a.entity_id, a.body, a.due_at,
            a.done, a.done_at, a.is_shared, a.created_at, a.agent_id,
            ag.full_name as agent_name,
            1 as mine,
            (a.done = 0 and a.due_at is not null and a.due_at < ?2) as overdue,
            ${ENTITY_TITLE} as entity_title
       from activities a
       left join agents ag on ag.id = a.agent_id
      where a.agent_id = ?1
        and (a.done = 1 or a.kind in ('note', 'message'))
      order by coalesce(a.done_at, a.updated_at, a.created_at) desc
      limit ?3`,
    me.id, at, limit,
  );

  return rows.map(toActivity);
}

// ---------------------------------------------------------------------------
// Счётчики для главной кабинета
// ---------------------------------------------------------------------------

/**
 * Числа для главной кабинета.
 *
 * Все одним запросом, а не девятью: девять обращений к базе ради девяти
 * чисел — это девять раз по кругу, и страница ощутимо ждёт.
 *
 * Считается СВОЁ, а не всё подряд: видимость здесь такая же, как в
 * списках, иначе плитка обещала бы объекты, которых агент не увидит.
 */
export async function cabinetCounters() {
  const me = await asker();
  const at = new Date().toISOString();
  const editable = objectEditable('o', me.id, me.admin).sql;
  const visible = contactVisible('c', me.id, me.admin).sql;

  return one<{
    objects: number; published: number; need_mandate: number; verbal_old: number;
    contacts: number; requirements: number; open_requirements: number;
    matches: number; open_deals: number; tasks_overdue: number;
    leads_new: number; requests_new: number;
  }>(
    `select
       (select count(*) from objects o where ${editable}) as objects,
       (select count(*) from objects o
         where o.publication_state = 'published' and ${editable}) as published,
       -- Объект без активного мандата: условия с собственником нигде не
       -- записаны. Публиковать его теперь можно, но спорить о комиссии
       -- будет нечем — поэтому это список дел, а не статистика.
       (select count(*) from objects o
         where ${editable}
           and not exists (select 1 from mandates m
                            where m.object_id = o.id and m.status = 'active'))
         as need_mandate,
       -- Устная договорённость, которой больше месяца. Само по себе
       -- работать без бумаги — нормально, и мы ничего за это не снимаем.
       -- Но через месяц это уже не «пока не дошли руки», а решение,
       -- которое стоит либо закрепить, либо принять сознательно.
       (select count(*) from objects o
         join mandates m on m.object_id = o.id and m.status = 'active'
         where ${editable}
           and coalesce(m.contract_confirmed, 0) = 0
           and m.valid_from <= date(?2, '-30 days'))
         as verbal_old,
       (select count(*) from contacts c where ${visible}) as contacts,
       (select count(*) from requirements r where r.agent_id = ?1) as requirements,
       (select count(*) from requirements r
         where r.agent_id = ?1 and r.status not in ('closed', 'lost'))
         as open_requirements,
       (select count(*) from matches mt
         where mt.closing_agent_id = ?1 or mt.created_by_agent_id = ?1) as matches,
       (select count(*) from deals d
         where ?1 in (d.listing_agent_id, d.closing_agent_id)
           and d.status not in ('closed', 'failed')) as open_deals,
       (select count(*) from activities a
         where a.agent_id = ?1 and a.done = 0 and ${IS_TASK}
           and a.due_at is not null and a.due_at < ?2) as tasks_overdue,
       (select count(*) from leads l
         where l.status = 'new'
           and exists (select 1 from objects o where o.id = l.object_id
                        and ${editable})) as leads_new,
       (select count(*) from requests rq where rq.status = 'new') as requests_new`,
    me.id, at,
  );
}

/**
 * Заявки по объектам агента.
 *
 * Видимость — тем же предикатом, что и правка объекта: иначе вышло бы, что
 * снять объект с публикации агент может, а читать телефоны его заявителей
 * нет.
 */
export type LeadFeedItem = {
  id: string; object_id: string; name: string; phone: string;
  message: string | null; status: string; created_at: string;
  agent_id: string | null; address: string | null; agent_name: string | null;
};

export async function leadFeed(
  status?: string | null,
  page?: number | null,
): Promise<Page<LeadFeedItem>> {
  const me = await asker();
  const editable = objectEditable('o', me.id, me.admin);

  const params: Params = [me.id];
  let filter = '';
  if (status) { filter = 'and l.status = ?2'; params.push(status); }

  const rows = await all<LeadFeedItem & { total_count: number }>(
    `select l.id, l.object_id, l.name, l.phone, l.message, l.status,
            l.created_at, l.agent_id,
            o.address, ag.full_name as agent_name,
            count(*) over () as total_count
       from leads l
       join objects o on o.id = l.object_id
       left join agents ag on ag.id = l.agent_id
      where ${editable.sql} ${filter}
      order by l.created_at desc ${limitOffset(page)}`,
    ...params,
  );

  return { total: rows[0]?.total_count ?? 0, rows };
}

/** Напоминания агента — для страницы задач. */
export async function myReminders(): Promise<Array<{
  activity_id: string; kind: string; status: string;
  channel: string | null; last_error: string | null;
}>> {
  const me = await asker();
  return all(
    `select activity_id, kind, status, channel, last_error
       from notifications where agent_id = ?1 order by created_at desc limit 200`,
    me.id,
  );
}

// ---------------------------------------------------------------------------
// Подбор под заявку
// ---------------------------------------------------------------------------

/** Объект общего пула для подбора — с комиссией и долей партнёра. */
export type PickItem = {
  id: string;
  deal_type: 'rent' | 'sale';
  kind: string;
  address: string;
  zone: string | null;
  rooms: number | null;
  area: number | null;
  floor: number | null;
  price: number;
  currency: string;
  photos: string[];
  /** Кто ведёт объект: listing-агент мандата, иначе автор. */
  responsible_name: string | null;
  responsible_org_name: string | null;
  /** Комиссия по правилу мандата от текущей цены. Индикативна. */
  commission_total: number | null;
  /** Сколько получит агент, который приведёт покупателя. Пусто — условие не названо. */
  partner_amount: number | null;
};

/**
 * Опубликованные объекты для подбора под заявку.
 *
 * Берётся ВЕСЬ общий пул, а не только свои объекты: подбор — это
 * разговорный доступ к MLS, и агент ищет среди всего, что агентство
 * опубликовало, чтобы привести клиенту чужой объект и получить долю.
 * Поэтому здесь нет фильтра по источнику, который есть в objectList.
 *
 * Жёстко отбираются только надёжные поля — сделка и вид. Комнатность,
 * бюджет и район проверяет классификатор (lib/match/query.ts): ему важна
 * разница между «не подходит» и «не заполнено», а SQL такую разницу
 * теряет.
 *
 * Комиссия и доля партнёра считаются на лету от текущей цены — как в
 * objectList и по той же причине: объект не продан, записанная сумма
 * означала бы, что деньги уже поделены.
 */
export async function pickCandidates(
  deal: 'rent' | 'sale' | null,
  /**
   * Виды, по которым искать. Один — названный агентом; несколько — те,
   * что разрешает режим подбора (lib/match/mode.ts); пусто или null —
   * любой. Список, а не одно значение, потому что режим «Коммерция»
   * это помещения И паркинги, а «Загородная» — дома, таунхаусы и
   * участки: выбирать из них один за агента было бы угадыванием.
   */
  kind: string | string[] | null,
): Promise<PickItem[]> {
  const me = await asker();

  const params: Params = [];
  const where: string[] = [`o.publication_state = 'published'`];
  let n = 0;
  const next = () => `?${++n}`;

  if (deal) { where.push(`o.deal_type = ${next()}`); params.push(deal); }
  const kinds = kind === null ? [] : typeof kind === 'string' ? [kind] : kind;
  if (kinds.length > 0) {
    where.push(`o.kind in (${kinds.map(() => next()).join(', ')})`);
    params.push(...kinds);
  }

  const responsible = `coalesce(
    (select m.listing_agent_id from mandates m
      where m.object_id = o.id and m.status = 'active' limit 1),
    o.created_by_agent_id)`;

  const rows = await all<{
    id: string; deal_type: 'rent' | 'sale'; kind: string; address: string;
    landmark: string | null; city: string;
    zone: string | null; rooms: number | null; area: number | null; floor: number | null;
    price: number; price_minor: number; currency: string; photos: string;
    responsible_name: string | null; responsible_org_name: string | null;
    keeper_id: string | null; keeper_org: string | null; keeper_org_ok: number | null;
    commission_rule: string | null; partner_rate: number | null; partner_fee_minor: number | null;
  }>(
    `select o.id, o.deal_type, o.kind, o.address, o.landmark, o.zone, o.city,
            o.rooms, o.area, o.floor,
            o.price_minor / 100.0 as price, o.price_minor, o.currency, o.photos,
            ra.full_name as responsible_name,
            -- Кто ведёт и в каком он агентстве: по этому решается, точный
            -- адрес показать или ориентир (shownAddress).
            ra.id as keeper_id, ra.organization_id as keeper_org,
            ra.org_confirmed as keeper_org_ok,
            org.name as responsible_org_name,
            m.commission_rule, m.partner_rate, m.partner_fee_minor
       from objects o
       left join mandates m on m.object_id = o.id and m.status = 'active'
       left join agents ra on ra.id = ${responsible}
       left join organizations org on org.id = ra.organization_id
      where ${where.join(' and ')}
      order by o.actual_at desc
      limit 500`,
    ...params,
  );

  return rows.map((r) => ({
    id: r.id,
    deal_type: r.deal_type,
    kind: r.kind,
    address: shownAddress(me, r),
    zone: r.zone,
    rooms: r.rooms,
    area: r.area,
    floor: r.floor,
    price: r.price,
    currency: r.currency,
    photos: jsonArray<string>(r.photos),
    responsible_name: r.responsible_name,
    responsible_org_name: r.responsible_org_name,
    commission_total: fromMinor(
      commissionTotal(r.deal_type, r.price_minor, parseRule(r.commission_rule)),
    ),
    partner_amount: !partnerNamed(r) ? null : fromMinor(commissionShares(
      commissionTotal(r.deal_type, r.price_minor, parseRule(r.commission_rule)),
      { priceMinor: r.price_minor, rate: r.partner_rate, fee: r.partner_fee_minor },
    ).closing),
  }));
}

/** Курс доллара для подбора: привести бюджет и цену к одной валюте. */
export async function cabinetRate(): Promise<number | null> {
  await asker();
  const row = await one<{ som_per_unit: number }>(
    `select som_per_unit from fx_rates where code = 'USD'`,
  );
  return row?.som_per_unit ?? null;
}

/**
 * Этапы воронки спроса и сколько потребностей на каждом.
 *
 * Считает база, а не страница: на доску берётся ограниченное число
 * карточек, и счёт по ним занижал бы колонку ровно тогда, когда она
 * переполнена — то есть когда число важнее всего.
 *
 * Завершённые этапы (closed, lost) сюда входят: доска их не показывает,
 * но подпись воронки обязана говорить, сколько работы вообще было.
 */
export async function requirementStageCounts(
  deal?: 'rent' | 'sale' | null,
): Promise<Record<string, number>> {
  await asker();
  // По колонке доски, а не по статусу: «КП отправлено» и
  // «Квалифицирована» — один статус, но разные колонки.
  const rows = await all<{ stage: string; n: number }>(
    `select ${DEMAND_STAGE('r')} as stage, count(*) as n
       from requirements r
      where (?1 is null or r.deal_type = ?1)
      group by 1`,
    deal ?? null,
  );
  const counts: Record<string, number> = {};
  for (const r of rows) counts[r.stage] = r.n;
  return counts;
}

export type SupplyStage =
  | 'new' | 'calling' | 'inspection' | 'no_contract' | 'contract' | 'done' | 'lost';

export type SupplyListItem = {
  id: string;
  address: string;
  deal_type: 'rent' | 'sale';
  kind: string;
  zone: string | null;
  rooms: number | null;
  area: number | null;
  price: number;
  currency: string;
  stage: SupplyStage;
  publication_state: string;
  intake_lost_reason: string | null;
  owner_name: string | null;
  agent_id: string;
  agent_name: string | null;
  mine: boolean;
  /** Есть активный мандат: этап дальше ставит он, а не доска. */
  has_mandate: boolean;
  updated_at: string;
};

/**
 * Этап объекта в воронке предложения — одним выражением, в запросе.
 *
 * Мандат старше этапа объекта: пока его нет, работу описывает
 * intake_stage, а появился — состояние договора. Считать это в коде
 * значило бы тянуть мандаты отдельной выборкой и складывать их с
 * объектами на странице, то есть делать руками то, что соединение
 * делает одним проходом.
 */
const SUPPLY_STAGE = `
  case
    when m_done.id is not null then 'done'
    when m.id is not null and m.contract_confirmed = 1 then 'contract'
    when m.id is not null then 'no_contract'
    else o.intake_stage
  end`;

const SUPPLY_JOIN = `
  left join mandates m
    on m.object_id = o.id and m.status = 'active'
  left join mandates m_done
    on m_done.object_id = o.id and m_done.status = 'closed_by_deal'`;

/** Доска предложения: объекты одного направления со своим этапом. */
/** Отбор на доске предложения — те же поля, что в списке объектов. */
export type SupplyFilter = {
  kinds?: string[] | null;
  priceFrom?: number | null;
  priceTo?: number | null;
  cur?: 'KGS' | 'USD';
  areaFrom?: number | null;
  areaTo?: number | null;
  rooms?: number | null;
  agentId?: string | null;
};

export async function supplyList(
  deal: 'rent' | 'sale',
  limit = 200,
  q?: string | null,
  filter: SupplyFilter = {},
): Promise<SupplyListItem[]> {
  const me = await asker();

  /* Поиск на доске. Параметры доски позиционные (?1 — я, ?2 —
     направление, ?3 — предел), поэтому условие поиска нумеруется с
     четвёртого и приклеивается к where отдельной строкой. */
  let n = 3;
  let search = '';
  const extra: (string | number)[] = [];
  if (q?.trim()) {
    const pv = contactVisible('pc', me.id, me.admin);
    const found = personSearch(
      q.trim(),
      'o.search_text',
      `from object_ownerships oo
         join contacts pc on pc.id = oo.contact_id
        where oo.object_id = o.id and oo.role = 'owner'`,
      pv.sql,
      () => `?${++n}`,
    );
    search = ` and ${found.sql}`;
    extra.push(...found.params);
  }

  /* Числа и виды — тем же порядком, что в списке объектов: цена сравнивается
     в своей валюте, вид у объекта один. Ведущий — та же формула, что в
     колонке «ведёт» ниже. */
  const add = (sql: string, ...v: (string | number)[]) => {
    search += ` and ${sql.replace(/\$\$/g, () => `?${++n}`)}`;
    extra.push(...v);
  };
  if (filter.kinds) {
    if (filter.kinds.length === 0) search += ' and o.kind is null';
    else add(`o.kind in (${filter.kinds.map(() => '$$').join(', ')})`, ...filter.kinds);
  }
  if (filter.priceFrom != null || filter.priceTo != null) {
    add('o.currency = $$', filter.cur ?? 'KGS');
    if (filter.priceFrom != null) add('o.price_minor >= $$', Math.round(filter.priceFrom * 100));
    if (filter.priceTo != null) add('o.price_minor <= $$', Math.round(filter.priceTo * 100));
  }
  if (filter.areaFrom != null) add('o.area >= $$', filter.areaFrom);
  if (filter.areaTo != null) add('o.area <= $$', filter.areaTo);
  if (filter.rooms != null) add('o.rooms = $$', filter.rooms);
  if (filter.agentId) add('coalesce(m.listing_agent_id, o.created_by_agent_id) = $$', filter.agentId);

  const rows = await all<Omit<SupplyListItem, 'mine' | 'has_mandate'>
    & { mine: number; has_mandate: number }>(
    `select o.id, ${addressColumn('o', addressExact('o', me.id, me.admin))} as address,
            o.deal_type, o.kind, o.zone, o.rooms, o.area,
            o.price_minor / 100.0 as price, o.currency,
            ${SUPPLY_STAGE} as stage,
            o.publication_state, o.intake_lost_reason, o.updated_at,
            -- ВЕДЁТ — listing-агент действующего договора, а пока его
            -- нет, тот, кто объект завёл. Раньше доска брала только
            -- автора: объект с договором у коллеги показывался моим в
            -- списке объектов и не моим здесь, и наоборот. Формула
            -- теперь одна на оба экрана.
            coalesce(m.listing_agent_id, o.created_by_agent_id) as agent_id,
            coalesce(la.full_name, ag.full_name) as agent_name,
            (coalesce(m.listing_agent_id, o.created_by_agent_id) = ?1) as mine,
            (m.id is not null) as has_mandate,
            -- Собственник показывается по тем же правилам, что и везде:
            -- имя контакта открыто тому, кто ведёт объект.
            (select c.name from object_ownerships ow
               join contacts c on c.id = ow.contact_id
              where ow.object_id = o.id and ow.role = 'owner'
              limit 1) as owner_name
       from objects o
       ${SUPPLY_JOIN}
       left join agents ag on ag.id = o.created_by_agent_id
       left join agents la on la.id = m.listing_agent_id
      where o.deal_type = ?2
        and o.publication_state <> 'withdrawn'${search}
      order by o.updated_at desc
      limit ?3`,
    me.id, deal, limit, ...extra,
  );

  return rows.map((r) => ({
    ...r,
    mine: r.mine === 1,
    has_mandate: r.has_mandate === 1,
  }));
}

/** Сколько объектов на каждом этапе — считает база, а не страница. */
export async function supplyStageCounts(
  deal: 'rent' | 'sale',
): Promise<Record<string, number>> {
  await asker();
  const rows = await all<{ stage: string; n: number }>(
    `select ${SUPPLY_STAGE} as stage, count(*) as n
       from objects o
       ${SUPPLY_JOIN}
      where o.deal_type = ?1
        and o.publication_state <> 'withdrawn'
      group by stage`,
    deal,
  );
  const counts: Record<string, number> = {};
  for (const r of rows) counts[r.stage] = r.n;
  return counts;
}
