import 'server-only';
import { coarseOf, termRange } from '../space-types';
import { all, batch, flag, jsonArray, newId, now, one, stmt, toJson, oneFromPrimary,
} from './sql';
import { auditStmt, diffOf } from './audit';
import { requireAdmin, requireAgent } from './session';
import { canEditObject } from './access';
import { canonicalPhone, normalizePhone, searchText } from './normalize';
import { Conflict, Forbidden, Invalid, NotFound } from './errors';
import { objectSlug } from '../slug';
import { publicPlace } from '../address';
import { isIntakeStage, isWithdrawReason, type IntakeStage } from '../object-state';
import { deleteAllPhotos } from './photos';
import { partnerTerms } from './partner-terms';

/**
 * Объекты — инварианты 1 и 5.
 *
 * Инвариант 1: публиковать можно только при активном мандате.
 * Инвариант 5: правка цены или фото поднимает actual_at; published_at
 * ставится один раз и не меняется никогда.
 *
 * В Postgres второе держал триггер before update, и обойти его не мог даже
 * прямой UPDATE. Здесь триггеров нет, поэтому правило живёт в одном месте —
 * stampTimestamps() ниже — и через него проходит КАЖДАЯ запись в objects.
 * Отдельного UPDATE objects в проекте быть не должно: он обойдёт инвариант.
 */

export type ObjectRow = {
  id: string;
  kind: string;
  /** Точный вид внутри kind. Пусто — агент его не указал. */
  subkind: string | null;
  deal_type: 'rent' | 'sale';
  /** Срок аренды в днях. У продажи его не бывает. */
  term_days_min: number | null;
  term_days_max: number | null;
  address: string;
  city: string;
  zone: string | null;
  rooms: number | null;
  area: number | null;
  floor: number | null;
  floors_total: number | null;
  price_minor: number;
  currency: string;
  photos: string;
  description: string | null;
  source: string | null;
  search_text: string;
  latitude: number | null;
  longitude: number | null;
  region: string | null;
  district: string | null;
  micro_district: string | null;
  landmark: string | null;
  /** Человекочитаемый адрес страницы. Выдаётся при первой публикации. */
  slug: string | null;
  house_number: string | null;
  building_type: string | null;
  serie: string | null;
  land_area: number | null;
  rental_term: string | null;
  commercial_type: string | null;
  room_location: string | null;
  parking_type: string | null;
  build_year: number | null;
  publication_state: 'draft' | 'published' | 'withdrawn';
  published_at: string | null;
  actual_at: string;
  // Почему объект снят с рынка. Пусто у черновика и у опубликованного.
  // Набор значений держит lib/object-state.ts, а не CHECK в базе.
  withdrawn_reason: string | null;
  withdrawn_at: string | null;
  /** Когда отметили для первого экрана сайта. Пусто — не стоит. */
  home_at: string | null;
  created_by_agent_id: string;
  created_at: string;
  updated_at: string;
};

/** Объект с разобранными фотографиями — то, что отдаётся страницам. */
export type ObjectView = Omit<ObjectRow, 'photos'> & { photos: string[] };

function view(row: ObjectRow): ObjectView {
  return { ...row, photos: jsonArray<string>(row.photos) };
}

/** Идентификатор активного мандата объекта — или ничего. */
export async function activeMandateId(objectId: string): Promise<string | null> {
  const row = await one<{ id: string }>(
    `select id from mandates where object_id = ? and status = 'active'`,
    objectId,
  );
  return row?.id ?? null;
}

export async function getObject(id: string): Promise<ObjectView | null> {
  const row = await one<ObjectRow>('select * from objects where id = ?', id);
  return row ? view(row) : null;
}

// ---------------------------------------------------------------------------
// Инвариант 5, одно место на весь проект
// ---------------------------------------------------------------------------

/**
 * Какими будут published_at и actual_at после правки.
 *
 * Перенос триггера app.object_timestamps(). Правила ровно те же:
 *
 * — published_at фиксируется при ПЕРВОМ переходе в published и дальше
 *   неизменен; повторная публикация после снятия сохраняет первую дату;
 * — actual_at поднимается, если изменились цена или фото — или объект
 *   ВЫШЕЛ НА ВИТРИНУ: публикуют то, что в силе. Без этого объект,
 *   пролежавший месяц в черновиках, в день публикации показывал клиенту
 *   «подтверждено 24 дня назад», а на завтра бот требовал подтвердить;
 * — иначе actual_at разрешено двигать только вперёд и не в будущее — это
 *   путь «подтвердить актуальность».
 */
export function stampTimestamps(
  before: Pick<ObjectRow, 'publication_state' | 'published_at' | 'actual_at' | 'price_minor' | 'photos'>,
  after: Partial<Pick<ObjectRow, 'publication_state' | 'actual_at' | 'price_minor' | 'photos'>>,
  at: string = now(),
): { published_at: string | null; actual_at: string } {
  const state = after.publication_state ?? before.publication_state;

  const goesLive = state === 'published' && before.publication_state !== 'published';
  const published_at = goesLive ? before.published_at ?? at : before.published_at;

  const priceChanged = after.price_minor !== undefined
    && after.price_minor !== before.price_minor;
  const photosChanged = after.photos !== undefined
    && after.photos !== before.photos;

  if (priceChanged || photosChanged || goesLive) {
    return { published_at, actual_at: at };
  }

  const wanted = after.actual_at;
  if (wanted !== undefined && wanted !== before.actual_at) {
    // Назад и в будущее — нельзя: иначе «подтверждение актуальности»
    // становится способом нарисовать свежесть задним числом.
    const ok = wanted > before.actual_at && wanted <= at;
    return { published_at, actual_at: ok ? wanted : before.actual_at };
  }

  return { published_at, actual_at: before.actual_at };
}

// ---------------------------------------------------------------------------
// Создание
// ---------------------------------------------------------------------------

/**
 * Точный вид, но только если он СОГЛАСОВАН с огрублённым.
 *
 * «Склад» при kind «flat» — не уточнение, а противоречие, и хранить его
 * значило бы завести две правды об одном объекте: каталог фильтрует по
 * kind, а карточка показывала бы subkind. Несогласованное отбрасываем:
 * объект без уточнения честнее объекта, который сам себе противоречит.
 *
 * Подменять kind по subkind тоже нельзя: на kind держатся публикация,
 * выгрузка в фид и порог рынка, и менять его молча из-за поля,
 * заполненного мимоходом, — худший из вариантов.
 */
function agreeingSubkind(kind: string, subkind: string | null | undefined): string | null {
  if (!subkind) return null;
  return coarseOf(subkind) === kind ? subkind : null;
}

export type NewObject = {
  /** Номер отправки из формы. Нет — номер выдаст слой доступа. */
  id?: string | null;
  kind: string;
  /**
   * Точный вид: кабинет, склад, рабочее место в коворкинге.
   *
   * Необязателен и всегда согласован с kind. Из него же выводится
   * значение для справочника площадки — отдельно его не спрашиваем.
   */
  subkind?: string | null;
  deal_type: 'rent' | 'sale';
  /**
   * Срок аренды в днях: от и до.
   *
   * В днях, как в заявках, — одна единица на обе стороны. Значение для
   * справочника площадки выводится отсюда, отдельно его не спрашиваем.
   */
  term_days_min?: number | null;
  term_days_max?: number | null;
  address: string;
  price_minor: number;
  /** Город. Пусто — Бишкек: подавляющее большинство объектов оттуда. */
  city?: string | null;
  zone?: string | null;
  rooms?: number | null;
  area?: number | null;
  floor?: number | null;
  floors_total?: number | null;
  currency?: string | null;
  description?: string | null;
  photos?: string[];
  /** Подписи к снимкам: адрес снимка → текст. См. 0058_photo_captions.sql. */
  photo_captions?: Record<string, string>;
  source?: string | null;
  /* Поля выгрузки на площадки. Пусто — объект просто не уйдёт в фид. */
  latitude?: number | null;
  longitude?: number | null;
  region?: string | null;
  district?: string | null;
  micro_district?: string | null;
  /** Ориентир — пересечение улиц. Его видят наружу вместо адреса. */
  landmark?: string | null;
  house_number?: string | null;
  building_type?: string | null;
  serie?: string | null;
  land_area?: number | null;
  rental_term?: string | null;
  commercial_type?: string | null;
  room_location?: string | null;
  parking_type?: string | null;
  build_year?: number | null;
  /** Собственник: либо существующий контакт, либо новый по имени. */
  owner_contact_id?: string | null;
  owner_name?: string | null;
  owner_phone?: string | null;
  /** Мандат. Задан вид — договор создаётся, и объект сразу можно публиковать. */
  mandate_kind?: 'exclusive' | 'non_exclusive' | null;
  mandate_valid_to?: string | null;
  mandate_start_price_minor?: number | null;
  /** Правило комиссии: JSON {kind, value}. Пусто — базовое правило. */
  mandate_commission_rule?: string | null;
  /** Процент от сделки, обещанный партнёру. Пусто — половина комиссии. */
  mandate_partner_rate?: number | null;
  mandate_partner_fee_minor?: number | null;
  contract_confirmed?: boolean;
  document_url?: string | null;
};

/**
 * Завести объект.
 *
 * Объект всегда рождается ЧЕРНОВИКОМ: публикация — отдельный шаг, и он
 * требует мандата. Иначе инвариант 1 обходится при создании.
 *
 * Всё едет одним батчем: объект, собственник, связь собственности, мандат и
 * записи журнала. Батч D1 — транзакция, поэтому объект без журнальной записи
 * или с половиной связей сохраниться не может.
 */
export async function createObject(input: NewObject): Promise<ObjectView> {
  const agent = await requireAgent();
  const at = now();

  const address = input.address.trim();
  if (!address) throw new Invalid('Адрес обязателен');
  const city = (input.city ?? '').trim() || 'Бишкек';
  if (!(input.price_minor > 0)) throw new Invalid('Цена должна быть больше нуля');

  /* Номер приходит из формы и один на все её отправки: повторное нажатие
     после обрыва находит уже записанный объект, а не заводит второй. */
  if (input.id && !UUID.test(input.id)) throw new Invalid('Неверный номер объекта');
  const id = input.id ?? newId();
  if (input.id && await alreadySaved(id, agent.id)) return savedObject(id);

  const photos = toJson(input.photos ?? []);
  const captions = captionsJson(input.photo_captions, input.photos ?? []);
  const writes = [];

  writes.push(stmt(
    `insert into objects (
       id, kind, subkind, deal_type, term_days_min, term_days_max,
       address, city, zone, rooms, area, floor, floors_total,
       price_minor, currency, photos, photo_captions, description, source, search_text,
       latitude, longitude, region, district, micro_district, landmark,
       house_number,
       building_type, serie, land_area, rental_term, commercial_type,
       room_location, parking_type, build_year,
       publication_state, published_at, actual_at,
       created_by_agent_id, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
             ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
             'draft', null, ?, ?, ?, ?)`,
    id, input.kind, agreeingSubkind(input.kind, input.subkind),
    input.deal_type, ...termRange(
      input.deal_type === 'rent', input.term_days_min, input.term_days_max,
    ),
    address, city,
    blank(input.zone), input.rooms ?? null, input.area ?? null,
    input.floor ?? null, input.floors_total ?? null,
    input.price_minor, (input.currency || 'USD').trim().toUpperCase(),
    photos, captions, blank(input.description), blank(input.source),
    searchText(address, city, input.zone),
    input.latitude ?? null, input.longitude ?? null,
    blank(input.region), blank(input.district), blank(input.micro_district),
    blank(input.landmark),
    blank(input.house_number), blank(input.building_type), blank(input.serie),
    input.land_area ?? null, blank(input.rental_term),
    blank(input.commercial_type), blank(input.room_location),
    blank(input.parking_type), input.build_year ?? null,
    at, agent.id, at, at,
  ));
  writes.push(auditStmt('objects', id, 'insert', agent.id, {
    address, price_minor: input.price_minor, deal_type: input.deal_type,
  }));

  // Собственник. Новый контакт достаётся тому, кто его привёл: на этом
  // держится инвариант 4.
  let contactId = input.owner_contact_id ?? null;
  const ownerName = (input.owner_name ?? '').trim();

  if (!contactId && ownerName) {
    contactId = newId();
    const roles = input.deal_type === 'rent' ? ['owner', 'landlord'] : ['owner'];

    writes.push(stmt(
      `insert into contacts (id, kind, name, owner_agent_id, roles, source,
                             search_text, created_at, updated_at)
       values (?, 'person', ?, ?, ?, 'заведён с объектом', ?, ?, ?)`,
      contactId, ownerName, agent.id, toJson(roles), searchText(ownerName), at, at,
    ));
    writes.push(auditStmt('contacts', contactId, 'insert', agent.id, { name: ownerName }));

    const phone = (input.owner_phone ?? '').trim();
    if (phone) {
      writes.push(stmt(
        `insert into contact_phones (id, contact_id, phone, phone_normalized,
                                     is_primary, created_at)
         values (?, ?, ?, ?, 1, ?)`,
        newId(), contactId, canonicalPhone(phone), normalizePhone(phone), at,
      ));
    }
  }

  if (contactId) {
    writes.push(stmt(
      `insert or ignore into object_ownerships (object_id, contact_id, role, share, created_at)
       values (?, ?, 'owner', 1, ?)`,
      id, contactId, at,
    ));
  }

  if (input.mandate_kind) {
    const mandateId = newId();
    const partner = partnerTerms(
      input.mandate_partner_rate, input.mandate_partner_fee_minor, input.price_minor,
    );
    writes.push(stmt(
      `insert into mandates (id, object_id, kind, valid_from, valid_to,
                             start_price_minor, commission_rule, partner_rate,
                             partner_fee_minor, listing_agent_id,
                             contract_confirmed, document_url, status,
                             created_at, updated_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      mandateId, id, input.mandate_kind, at.slice(0, 10),
      input.mandate_valid_to ?? null,
      input.mandate_start_price_minor ?? input.price_minor,
      input.mandate_commission_rule ?? null,
      partner.rate, partner.fee,
      agent.id, flag(input.contract_confirmed ?? false),
      blank(input.document_url), at, at,
    ));
    writes.push(auditStmt('mandates', mandateId, 'insert', agent.id, { object_id: id }));
  }

  try {
    await batch(writes);
  } catch (e) {
    // Ответ мог потеряться уже после записи, поэтому сперва спрашиваем
    // базу и только потом говорим об ошибке. Батч — транзакция: есть
    // объект, значит есть и собственник, и договор.
    const saved = await alreadySaved(id, agent.id).catch(() => false);
    if (!saved) throw e;
  }

  return savedObject(id);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Записан ли объект с этим номером этим же агентом. */
async function alreadySaved(id: string, agentId: string): Promise<boolean> {
  return (await oneFromPrimary(
    'select 1 as x from objects where id = ? and created_by_agent_id = ?', id, agentId,
  )) !== null;
}

async function savedObject(id: string): Promise<ObjectView> {
  const created = await getObject(id);
  if (!created) throw new NotFound('Объект не сохранился');
  return created;
}

// ---------------------------------------------------------------------------
// Правка
// ---------------------------------------------------------------------------

/**
 * Подписи к снимкам — в хранимый вид.
 *
 * Подписи БЕЗ СНИМКА отбрасываются: удалили фотографию — подпись к ней
 * больше ничего не подписывает, а оставшись, однажды всплыла бы под
 * другой. Если снимки в этой правке не меняются (photos не прислали),
 * отбрасывать нечем, и подписи сохраняются как есть.
 *
 * Пустая подпись — не подпись: она не хранится вовсе, иначе карта
 * копила бы пустые строки под каждым снимком, который однажды
 * подписали и передумали.
 */
function captionsJson(
  captions: Record<string, string> | undefined,
  photos: string[] | null,
): string | null {
  if (!captions) return null;
  const keep = photos === null ? null : new Set(photos);
  const out: Record<string, string> = {};
  for (const [url, text] of Object.entries(captions)) {
    const clean = String(text ?? '').trim().slice(0, 200);
    if (!clean) continue;
    if (keep && !keep.has(url)) continue;
    out[url] = clean;
  }
  return Object.keys(out).length > 0 ? JSON.stringify(out) : null;
}

export type ObjectPatch = Partial<Pick<NewObject,
  'kind' | 'subkind' | 'deal_type' | 'term_days_min' | 'term_days_max'
  | 'address' | 'city' | 'price_minor' | 'zone' | 'rooms'
  | 'area' | 'floor' | 'floors_total' | 'currency' | 'description' | 'photos'
  | 'photo_captions'
  | 'latitude' | 'longitude' | 'region' | 'district' | 'micro_district'
  | 'landmark'
  | 'house_number' | 'building_type' | 'serie' | 'land_area' | 'rental_term'
  | 'commercial_type' | 'room_location' | 'parking_type' | 'build_year'>>;

/** Поля, которые агент вправе править. Остальные — только через свои действия. */
const EDITABLE = [
  'kind', 'subkind', 'deal_type', 'term_days_min', 'term_days_max',
  'address', 'city', 'price_minor', 'zone', 'rooms', 'area',
  'floor', 'floors_total', 'currency', 'description', 'photos', 'photo_captions',
  'latitude', 'longitude', 'region', 'district', 'micro_district',
  'landmark',
  'house_number', 'building_type', 'serie', 'land_area', 'rental_term',
  'commercial_type', 'room_location', 'parking_type', 'build_year',
] as const;

/**
 * Записка для своих — сохранить.
 *
 * Отдельной функцией, а не полем в updateObject: правка объекта пишет
 * аудит с разбором «что на что поменялось», и записка попала бы туда
 * целиком. А в ней ровно то, ради чего она заведена, — код домофона, у
 * кого ключ, почему собственник торопится. В журнале правок этому не
 * место: журнал читают шире, чем саму записку.
 *
 * Право на правку — то же, что у объекта: завёл, ведёт по действующему
 * договору, админ. Читают записку шире (всё агентство), пишет тот, кто
 * за объект отвечает: иначе знание об объекте правит кто угодно из
 * агентства, а спросить за него некого.
 */
export async function setObjectNote(id: string, note: string): Promise<void> {
  await requireAgent();

  if (!(await canEditObject(id))) {
    throw new Forbidden(
      'Записку для своих правит тот, кто объект завёл, listing-агент '
      + 'активного договора или администратор',
    );
  }

  const text = note.trim();
  // Пустая строка и NULL — одно и то же состояние: записки нет. Хранить
  // их по-разному значит однажды проверить не то.
  await stmt(
    'update objects set private_note = ?2, updated_at = ?3 where id = ?1',
    id, text === '' ? null : text, now(),
  ).run();
}

export async function updateObject(id: string, patch: ObjectPatch): Promise<ObjectView> {
  const agent = await requireAgent();

  if (!(await canEditObject(id))) {
    throw new Forbidden(
      'Редактировать объект может тот, кто его завёл, listing-агент активного '
      + 'договора или администратор',
    );
  }

  const before = await one<ObjectRow>('select * from objects where id = ?', id);
  if (!before) throw new NotFound('Объект не найден');

  const next: Record<string, string | number | null> = {};
  for (const key of EDITABLE) {
    if (patch[key] === undefined) continue;
    next[key] = key === 'photos'
      ? toJson(patch.photos ?? [])
      : key === 'photo_captions'
        ? captionsJson(patch.photo_captions, patch.photos ?? null)
        : (patch[key] as string | number | null);
  }
  if (typeof next.address === 'string') {
    next.address = next.address.trim();
    if (!next.address) throw new Invalid('Адрес обязателен');
  }
  if (typeof next.price_minor === 'number' && !(next.price_minor > 0)) {
    throw new Invalid('Цена должна быть больше нуля');
  }
  // Пустой город — это не «без города», а «Бишкек»: колонка обязательная,
  // и пустая строка в ней означала бы объект, у которого город как бы
  // есть, но его нет. В выгрузке такой объект остался бы без города.
  if (next.city !== undefined) {
    next.city = String(next.city ?? '').trim() || 'Бишкек';
  }

  // kind и subkind правятся по отдельности, а согласованными быть
  // обязаны. Агент сменил «коммерческую» на «квартиру» — «склад» рядом с
  // ней стал ложью, и уточнение снимается само. Проверять надо и правку
  // одного kind: subkind остался бы прежним и начал противоречить.
  if (next.kind !== undefined || next.subkind !== undefined) {
    const kind = (next.kind as string | null) ?? before.kind;
    const subkind = next.subkind !== undefined
      ? (next.subkind as string | null)
      : before.subkind;
    const agreed = agreeingSubkind(kind, subkind);
    // Записывать только настоящую перемену: иначе правка одного адреса
    // тянула бы за собой subkind и попадала в журнал как его правка.
    if (agreed === before.subkind) delete next.subkind;
    else next.subkind = agreed;
  }

  // Срок правится теми же правилами, что при заведении, и исчезает при
  // переводе объекта в продажу: «сдаётся от месяца» у продающегося
  // объекта — мусор, оставшийся от прежнего намерения.
  if (next.term_days_min !== undefined || next.term_days_max !== undefined
      || next.deal_type !== undefined) {
    const deal = (next.deal_type as string | null) ?? before.deal_type;
    const [lo, hi] = termRange(
      deal === 'rent',
      next.term_days_min !== undefined
        ? (next.term_days_min as number | null) : before.term_days_min,
      next.term_days_max !== undefined
        ? (next.term_days_max as number | null) : before.term_days_max,
    );
    if (lo === before.term_days_min) delete next.term_days_min;
    else next.term_days_min = lo;
    if (hi === before.term_days_max) delete next.term_days_max;
    else next.term_days_max = hi;
  }

  if (Object.keys(next).length === 0) return view(before);

  // Текст поиска пересобирается при каждой правке адреса или района:
  // иначе объект находился бы по прежнему адресу и не находился по новому.
  if (next.address !== undefined || next.city !== undefined
      || next.zone !== undefined) {
    next.search_text = searchText(
      (next.address as string) ?? before.address,
      (next.city as string) ?? before.city,
      (next.zone as string | null) ?? before.zone,
    );
  }

  const at = now();
  const stamps = stampTimestamps(before, next as Partial<ObjectRow>, at);

  const columns = [...Object.keys(next), 'published_at', 'actual_at', 'updated_at'];
  const values = [...Object.values(next), stamps.published_at, stamps.actual_at, at];

  await batch([
    stmt(
      `update objects set ${columns.map((c) => `${c} = ?`).join(', ')} where id = ?`,
      ...values, id,
    ),
    // Сумма партнёру записана в валюте объекта. Сменилась валюта — «500»
    // долларов стали бы «500» сомами, то есть обещанием, которого агент не
    // давал. Условие снимается, и агент называет его заново.
    ...(next.currency !== undefined && next.currency !== before.currency
      ? [stmt(
        `update mandates set partner_fee_minor = null, updated_at = ?
          where object_id = ? and status = 'active' and partner_fee_minor is not null`,
        at, id,
      )] : []),
    auditStmt('objects', id, 'update', agent.id,
      diffOf(before as unknown as Record<string, unknown>, next)),
  ]);

  const updated = await getObject(id);
  if (!updated) throw new NotFound('Объект не найден');
  return updated;
}

// ---------------------------------------------------------------------------
// Публикация, снятие, актуальность
// ---------------------------------------------------------------------------

/**
 * Опубликовать — инвариант 1.
 *
 * Права те же, что на правку: кто завёл, listing-агент активного мандата,
 * админ. Иначе выходило бы, что править объект посторонний не может, а
 * снять его с каталога — может.
 */
/**
 * Свободный слаг для объекта.
 *
 * Собирается из публичного — вида сделки, типа, комнат, метров и
 * ОРИЕНТИРА, а не адреса: слаг уходит в ссылку, то есть становится самой
 * публичной строкой на сайте, и номер дома в нём обошёл бы инвариант 4
 * разом.
 *
 * Занятый слаг получает номер. Счёт до сотни намеренно конечен:
 * бесконечный цикл на запросах к базе страшнее, чем объявление, которое
 * откроется по идентификатору.
 */
async function freeSlug(o: ObjectRow): Promise<string | null> {
  const base = objectSlug({
    deal_type: o.deal_type as 'rent' | 'sale',
    kind: o.kind,
    rooms: o.rooms,
    area: o.area,
    place: publicPlace(o),
  });

  for (let n = 1; n <= 100; n++) {
    const tryIt = n === 1 ? base : `${base}-${n}`;
    const taken = await one<{ id: string }>(
      'select id from objects where slug = ? limit 1', tryIt,
    );
    if (!taken) return tryIt;
  }
  return null;
}

export async function publishObject(id: string): Promise<ObjectView> {
  const agent = await requireAgent();

  if (!(await canEditObject(id))) {
    throw new Forbidden(
      'Публикует объект тот, кто его завёл, listing-агент договора или админ',
    );
  }

  const before = await one<ObjectRow>('select * from objects where id = ?', id);
  if (!before) throw new NotFound('Объект не найден');

  // ДОГОВОР БОЛЬШЕ НЕ УСЛОВИЕ ПУБЛИКАЦИИ. Раньше здесь стоял отказ:
  // без действующего мандата объект на витрину не выпускался. Правило
  // защищало от публикации чужого объекта, о котором с собственником
  // ничего не согласовано, но стоило дорого — чтобы выложить
  // объявление, агент заполнял форму договора из шести полей, и
  // половина объектов оседала в черновиках.
  //
  // Защита не выброшена, а переведена из запрета в видимость: объект
  // без договора помечен в кабинете, и это видно и в списке, и на
  // карточке, и в сводке на дашборде. Запрет останавливал работу,
  // метка оставляет решение агенту.
  //
  // Обратное правило осталось: расторжение договора по-прежнему снимает
  // объект с публикации (releaseStmts). Это не симметрия ради симметрии
  // — расторгают, когда собственник забрал объект, и держать его на
  // витрине после этого нельзя.

  // СЛАГ ВЫДАЁТСЯ ОДИН РАЗ, ПРИ ПЕРВОЙ ПУБЛИКАЦИИ, и больше не
  // меняется. Соблазн пересчитывать его при каждой правке велик —
  // поменяли комнатность, и адрес «2-komn» врёт. Но ссылку уже
  // переслали клиенту и забрал робот: переименование страницы стоит
  // дороже неточного слова в адресе. Актуальность живёт на самой
  // странице, а не в её адресе.
  const slug = before.slug ?? await freeSlug(before);

  const at = now();
  const stamps = stampTimestamps(before, { publication_state: 'published' }, at);

  await batch([
    stmt(
      // Публикация снимает причину снятия: объект снова на рынке, и
      // «продано собственником» на опубликованном объекте читалось бы
      // как ошибка. История перехода остаётся в журнале.
      `update objects set publication_state = 'published', published_at = ?, actual_at = ?,
                          slug = coalesce(slug, ?),
                          withdrawn_reason = null, withdrawn_at = null,
                          updated_at = ? where id = ?`,
      stamps.published_at, stamps.actual_at, slug, at, id,
    ),
    auditStmt('objects', id, 'update', agent.id, {
      publication_state: { from: before.publication_state, to: 'published' },
    }),
  ]);

  const row = await getObject(id);
  if (!row) throw new NotFound('Объект не найден');
  return row;
}

/**
 * Снять с публикации, с причиной. Каналы выгрузки помечаются снятыми тем
 * же батчем.
 *
 * Причина — не формальность: по «пауза» аренда вернётся на рынок, по
 * «продано» работа закончена. Набор значений проверяет код, а не база
 * (см. object-state.ts), поэтому проверка здесь. Пустая причина
 * допустима — снятие без исхода остаётся просто «снят».
 *
 * Формальную продажу с комиссией фиксирует закрытие сделки, не это.
 * Здесь объект-уровневый исход: объявление ушло с рынка, и почему.
 */
export async function withdrawObject(
  id: string,
  reason?: string | null,
): Promise<ObjectView> {
  const agent = await requireAgent();

  if (!(await canEditObject(id))) {
    throw new Forbidden(
      'Снять объект с публикации может тот, кто его завёл, '
      + 'listing-агент договора или админ',
    );
  }

  if (reason != null && !isWithdrawReason(reason)) {
    throw new Invalid('Неизвестная причина снятия');
  }

  const before = await one<ObjectRow>('select * from objects where id = ?', id);
  if (!before) throw new NotFound('Объект не найден');

  const at = now();

  await batch([
    stmt(
      `update objects set publication_state = 'withdrawn',
              withdrawn_reason = ?, withdrawn_at = ?, updated_at = ?
        where id = ?`,
      reason ?? null, at, at, id,
    ),
    stmt(
      `update publication_channels set status = 'withdrawn', last_sync_at = ?,
              updated_at = ?
        where object_id = ? and status in ('exported', 'updated')`,
      at, at, id,
    ),
    auditStmt('objects', id, 'update', agent.id, {
      publication_state: { from: before.publication_state, to: 'withdrawn' },
      withdrawn_reason: { from: before.withdrawn_reason, to: reason ?? null },
    }),
  ]);

  const row = await getObject(id);
  if (!row) throw new NotFound('Объект не найден');
  return row;
}

/**
 * Восстановить из архива.
 *
 * Архивный объект не удалён — его возвращают в работу. Возврат ведёт в
 * черновик, а не сразу в каталог: объект мог уйти с завершённой сделкой
 * и закрытым мандатом, а публиковать без активного мандата нельзя
 * (инвариант 1). Из черновика агент publishObject'ом ставит его на
 * витрину, когда договор снова в силе. Причина архива стирается: объект
 * больше не завершён.
 *
 * published_at не трогаем: инвариант 5 держит первую дату публикации на
 * весь срок жизни объекта, и повторная публикация её сохранит.
 */
export async function restoreObject(id: string): Promise<ObjectView> {
  const agent = await requireAgent();

  if (!(await canEditObject(id))) {
    throw new Forbidden(
      'Восстановить объект может тот, кто его завёл, '
      + 'listing-агент договора или админ',
    );
  }

  const before = await one<ObjectRow>('select * from objects where id = ?', id);
  if (!before) throw new NotFound('Объект не найден');
  if (before.publication_state !== 'withdrawn') {
    throw new Conflict('Восстановить можно только объект из архива');
  }

  const at = now();

  await batch([
    stmt(
      `update objects set publication_state = 'draft',
              withdrawn_reason = null, withdrawn_at = null, updated_at = ?
        where id = ?`,
      at, id,
    ),
    auditStmt('objects', id, 'update', agent.id, {
      publication_state: { from: 'withdrawn', to: 'draft' },
      withdrawn_reason: { from: before.withdrawn_reason, to: null },
    }),
  ]);

  const row = await getObject(id);
  if (!row) throw new NotFound('Объект не найден');
  return row;
}

/**
 * Подтвердить актуальность — третий случай инварианта 5.
 *
 * Актуальность это утверждение о чужом объекте, поэтому подтверждать её
 * может только тот, кто за объект отвечает.
 */
export async function confirmActual(id: string): Promise<string> {
  const agent = await requireAgent();

  if (!(await canEditObject(id))) {
    throw new Forbidden(
      'Подтвердить актуальность может тот, кто завёл объект, '
      + 'listing-агент договора или админ',
    );
  }

  const exists = await one<{ id: string }>('select id from objects where id = ?', id);
  if (!exists) throw new NotFound('Объект не найден');

  const at = now();
  await batch([
    stmt('update objects set actual_at = ?, updated_at = ? where id = ?', at, at, id),
    auditStmt('objects', id, 'update', agent.id, { actual_at: { from: null, to: at } }),
  ]);

  return at;
}

/** Поставить снимок объекта на первый экран сайта или убрать оттуда. */
export async function setOnHome(id: string, on: boolean): Promise<void> {
  const agent = await requireAdmin();
  const before = await one<ObjectRow>('select * from objects where id = ?', id);
  if (!before) throw new NotFound('Объект не найден');
  if (on && before.publication_state !== 'published') {
    throw new Conflict('На главную ставят только опубликованный объект');
  }
  if (on && jsonArray<string>(before.photos).length === 0) {
    throw new Conflict('У объекта нет фотографий: на главной показывать нечего');
  }
  const at = on ? now() : null;
  await batch([
    stmt('update objects set home_at = ? where id = ?', at, id),
    auditStmt('objects', id, 'update', agent.id, { home_at: { from: before.home_at, to: at } }),
  ]);
}

export type ObjectTransferReport = {
  object_id: string;
  address: string;
  mandate_moved: boolean;
};

/**
 * Передать объект коллеге.
 *
 * Вместе с объектом переезжает listing-агент активного мандата, а с ним
 * доля комиссии (инвариант 3). Иначе объект ведёт один, а деньги идут
 * другому.
 *
 * При незавершённой сделке передача ЗАПРЕЩЕНА. Комиссия по идущей сделке
 * принадлежит тем, кто её ведёт, и передача объекта не должна её
 * переписывать. Сначала закройте сделку или отметьте срыв.
 */
export async function transferObject(
  objectId: string,
  toAgentId: string,
): Promise<ObjectTransferReport> {
  const agent = await requireAgent();

  const object = await one<ObjectRow>('select * from objects where id = ?', objectId);
  if (!object) throw new NotFound('Объект не найден');

  if (!(await canEditObject(objectId))) {
    throw new Forbidden(
      'Передать объект может тот, кто его завёл, listing-агент активного '
      + 'договора или админ',
    );
  }

  const target = await one<{ id: string }>(
    `select id from agents where id = ? and status = 'approved'`, toAgentId,
  );
  if (!target) throw new NotFound('Коллега не найден или не одобрен');

  const open = await one<{ n: number }>(
    `select count(*) as n from deals
      where object_id = ? and status not in ('closed', 'failed')`,
    objectId,
  );
  if ((open?.n ?? 0) > 0) {
    throw new Conflict(
      'По объекту идут незавершённые сделки — сначала закройте их или '
      + 'отметьте срыв. Комиссия по идущей сделке принадлежит тем, кто её '
      + 'ведёт, поэтому передача их не переписывает.',
    );
  }

  const mandateId = await activeMandateId(objectId);
  const at = now();

  await batch([
    stmt('update objects set created_by_agent_id = ?, updated_at = ? where id = ?',
      toAgentId, at, objectId),
    ...(mandateId
      ? [stmt('update mandates set listing_agent_id = ?, updated_at = ? where id = ?',
          toAgentId, at, mandateId)]
      : []),
    auditStmt('objects', objectId, 'update', agent.id, {
      created_by_agent_id: { from: object.created_by_agent_id, to: toAgentId },
    }),
  ]);

  return { object_id: objectId, address: object.address, mandate_moved: mandateId !== null };
}

/**
 * Удаление объекта. Только админ.
 *
 * Обычный путь с рынка — архив: объект остаётся, его видно и можно
 * вернуть. Удаление для другого — для того, чего в базе быть не должно:
 * дубль, занесённая по ошибке строка, мусор из импорта каталога.
 * Поэтому право у админа, а не у того, кто объект ведёт.
 *
 * Сделка удалить не даёт, и это не формальность: сделка — деньги и
 * обязательства, а не карточка. Внешний ключ объявлен on delete restrict,
 * то есть база отказала бы и сама; мы спрашиваем заранее, чтобы агент
 * получил фразу, а не сообщение SQLite про нарушение ограничения.
 *
 * Отмены у удаления нет. Значит журнал — единственное место, где
 * содержимое объекта остаётся, и писать туда один адрес мало: кладётся
 * вся строка целиком, как в объединении контактов.
 */
export async function deleteObject(id: string): Promise<void> {
  const admin = await requireAdmin();

  const object = await one<Record<string, unknown>>(
    'select * from objects where id = ?', id,
  );
  if (!object) throw new NotFound('Объект не найден: возможно, его уже удалили.');

  const deal = await one<{ id: string }>(
    'select id from deals where object_id = ? limit 1', id,
  );
  if (deal) {
    throw new Conflict(
      'По объекту идёт или шла сделка — удалить нельзя. Завершите объект: '
      + 'он уйдёт в архив, а история сделки останется на месте.',
    );
  }

  await batch([
    // Задачи ссылаются парой entity_type/entity_id, внешнего ключа на
    // объект у них нет: CASCADE до них не достанет, и в списке остались
    // бы звонки по объекту, которого больше не существует.
    stmt(`delete from activities where entity_type = 'object' and entity_id = ?`, id),
    // Мандаты, подборы, заявки, собственность и каналы публикации
    // уносит CASCADE — он объявлен на них в схеме.
    stmt('delete from objects where id = ?', id),
    auditStmt('objects', id, 'delete', admin.id, { object }),
  ]);

  // Снимки — ПОСЛЕ строки, не до. Удали их первыми, и неудача записи
  // оставила бы объект без фотографий: потерю видно людям. Обратный
  // порядок оставляет ключи в хранилище, а их не видит никто, кроме
  // счёта за него.
  //
  // Поэтому же неудача уборки не делает удаление неудачным: строки уже
  // нет, и ответить «не получилось» значило бы соврать.
  try {
    await deleteAllPhotos(id);
  } catch (e) {
    console.error('снимки удалённого объекта остались в хранилище', id, e);
  }
}

/** Пустая строка — это отсутствие значения, а не значение. */
function blank(value: string | null | undefined): string | null {
  const text = (value ?? '').trim();
  return text === '' ? null : text;
}

export { all };

/**
 * Этап работы с собственником до договора.
 *
 * Ставится только пока активного мандата нет. Появился мандат — этап
 * воронки определяет он (без договора / договор подписан), и правка
 * колонки объекта создала бы второй источник того же факта.
 *
 * Потеря требует причины — иначе «потеряно» это число, из которого
 * ничего не следует. Тот же порядок, что у срыва сделки.
 *
 * Пишет только intake_*: инварианты публикации и актуальности здесь ни
 * при чём, и трогать их незачем.
 */
export async function setObjectIntakeStage(
  id: string,
  stage: IntakeStage,
  reason?: string | null,
): Promise<IntakeStage> {
  const agent = await requireAgent();

  if (!isIntakeStage(stage)) throw new Invalid('Неизвестный этап работы с объектом');

  const lost = stage === 'lost';
  const why = (reason ?? '').trim();
  if (lost && why === '') throw new Invalid('Укажите причину отказа');

  if (!(await canEditObject(id))) {
    throw new Forbidden(
      'Менять этап может тот, кто завёл объект, listing-агент активного '
      + 'договора или админ',
    );
  }

  const object = await one<{ id: string; intake_stage: string }>(
    'select id, intake_stage from objects where id = ?', id,
  );
  if (!object) throw new NotFound('Объект не найден');

  const mandate = await activeMandateId(id);
  if (mandate) {
    throw new Conflict(
      'У объекта уже есть договор: этап до него пройден',
    );
  }

  const at = now();
  await batch([
    stmt('update objects set intake_stage = ?, intake_lost_reason = ?, updated_at = ? where id = ?',
      stage, lost ? why : null, at, id),
    auditStmt('objects', id, 'update', agent.id, {
      intake_stage: { from: object.intake_stage, to: stage },
    }),
  ]);

  return stage;
}
