import 'server-only';
import { batch, jsonArray, newId, now, one, stmt, toJson } from './sql';
import { auditStmt, diffOf } from './audit';
import { isAdmin, requireAgent } from './session';
import { canonicalPhone, normalizePhone, searchText } from './normalize';
import { knownClient, requireFreePhone, updateContact } from './contacts';
import { Forbidden, Invalid, NotFound } from './errors';
import {
  cleanCodes, COMMERCIAL_LABEL, DEMAND_FINAL, DEMAND_STAGES, KIND_LABEL,
  NEED_LABEL, PURPOSE_LABEL, splitRequirementText,
} from '@/lib/request-labels';

/**
 * Потребности — что ищет клиент.
 *
 * Ведущий агент потребности важен не для порядка, а для денег: по
 * инварианту 3 именно он становится closing-агентом подбора, а значит
 * получает долю комиссии. Поэтому сменить его можно только передачей
 * (transferRequirement), и это записывается в журнал.
 */

export type RequirementRow = {
  id: string;
  contact_id: string;
  deal_type: 'rent' | 'sale';
  budget_min_minor: number | null;
  budget_max_minor: number | null;
  budget_currency: string;
  zones: string;
  rooms: string;
  kinds: string;
  area_min: number | null;
  area_max: number | null;
  purpose: string | null;
  deadline: string | null;
  requirements_text: string | null;
  /** Под что ищут: «цветочный магазин» словами клиента. */
  activity: string | null;
  /** Виды коммерции, json-массив кодов COMMERCIAL_LABEL. */
  subkinds: string;
  /** Требования к помещению, json-массив кодов NEED_LABEL. */
  needs: string;
  /** Объявление, по которому позвонили. */
  source_object_id: string | null;
  /** Комиссия агентства по закрытой заявке, в копейках/центах. */
  fee_minor: number | null;
  fee_currency: string | null;
  closed_at: string | null;
  agent_id: string;
  status: 'new' | 'qualified' | 'in_showings' | 'in_deal' | 'closed' | 'lost';
  closed_reason: string | null;
  tracked: number;
  tracked_checked_at: string | null;
  /** Этап на доске подробнее статуса; null — следует из статуса. */
  stage: string | null;
  created_at: string;
  updated_at: string;
};

export type RequirementView =
  Omit<RequirementRow, 'zones' | 'rooms' | 'kinds' | 'subkinds' | 'needs'> & {
    zones: string[];
    rooms: number[];
    kinds: string[];
    subkinds: string[];
    needs: string[];
  };

function view(row: RequirementRow): RequirementView {
  return {
    ...row,
    zones: jsonArray<string>(row.zones),
    rooms: jsonArray<number>(row.rooms),
    kinds: jsonArray<string>(row.kinds),
    subkinds: jsonArray<string>(row.subkinds),
    needs: jsonArray<string>(row.needs),
  };
}

/**
 * Типы недвижимости: отбрасываем всё, чего нет в словаре объектов.
 *
 * Молча, а не отказом: лишний код приходит опечаткой в форме или старой
 * ссылкой, и терять из-за него всю потребность незачем. А вот записать
 * его было бы хуже — подбор по нему не нашёл бы ничего и молчал.
 */
function cleanKinds(v: string[] | undefined): string[] {
  if (!v) return [];
  return [...new Set(v.filter((k) => k in KIND_LABEL))];
}

/**
 * Валюта бюджета. Чужое значение — доллар, а не отказ.
 *
 * Причина та же, что у типов: кривое значение приходит опечаткой или
 * старой ссылкой, и терять из-за него потребность незачем. А доллар
 * здесь не произвольный выбор, а то, чем бюджет был всегда, пока
 * колонки не существовало.
 */
function cleanCurrency(v: string | null | undefined): string {
  return v === 'KGS' ? 'KGS' : 'USD';
}

/** Назначение вне словаря — не назначение, а мусор: лучше пусто. */
function cleanPurpose(v: string | null | undefined): string | null {
  return v && v in PURPOSE_LABEL ? v : null;
}

/**
 * Границы диапазона.
 *
 * Перепутанные местами НЕ меняются местами молча, как в сроках заявки:
 * там это форма посетителя, здесь — агент, который сейчас же увидит
 * ошибку и поправит. Молчаливая правка его бюджета или площади была бы
 * решением за него.
 */
function orderOk(min: number | null, max: number | null): boolean {
  return min === null || max === null || max >= min;
}

export async function getRequirement(id: string): Promise<RequirementView | null> {
  const row = await one<RequirementRow>('select * from requirements where id = ?', id);
  return row ? view(row) : null;
}

export type NewRequirement = {
  deal_type: 'rent' | 'sale';
  contact_id?: string | null;
  client_name?: string | null;
  client_phone?: string | null;
  budget_min_minor?: number | null;
  budget_max_minor?: number | null;
  budget_currency?: string | null;
  zones?: string[];
  rooms?: number[];
  kinds?: string[];
  area_min?: number | null;
  area_max?: number | null;
  purpose?: string | null;
  deadline?: string | null;
  requirements_text?: string | null;
  activity?: string | null;
  subkinds?: string[];
  needs?: string[];
  source_object_id?: string | null;
};

/**
 * Строка для поиска по ключевым словам.
 *
 * Сюда идёт и вид деятельности, и подписи выбранных кодов: агент ищет
 * «цветочный», «общепит» или «витрина» словами, а в базе лежат activity,
 * retail и window. Без подписей поиск по «магазин» не нашёл бы ни одной
 * потребности, где магазин выбран галочкой.
 *
 * Отдельной колонкой, а не like по трём: lower() в SQLite не приводит
 * кириллицу, и поиск был бы регистрозависимым.
 */
function reqSearch(
  text: string | null | undefined,
  activity: string | null | undefined,
  subkinds: string[] | null | undefined,
  needs: string[] | null | undefined,
): string {
  const words = [
    text ?? '',
    activity ?? '',
    ...cleanCodes(subkinds, COMMERCIAL_LABEL).map((c) => COMMERCIAL_LABEL[c]),
    ...cleanCodes(needs, NEED_LABEL).map((c) => NEED_LABEL[c]),
  ];
  return searchText(words.join(' '));
}

/**
 * Существует ли объект.
 *
 * Внешний ключ в D1 включён, так что чужой id уронил бы не поле, а всё
 * сохранение: агент потерял бы заполненную форму из-за объявления,
 * удалённого минуту назад. Поэтому несуществующий просто не ложится.
 */
async function objectAlive(id: string | null | undefined): Promise<string | null> {
  if (!id) return null;
  const row = await one<{ id: string }>('select id from objects where id = ?', id);
  return row?.id ?? null;
}

export async function createRequirement(
  input: NewRequirement,
): Promise<RequirementView> {
  const agent = await requireAgent();
  const at = now();
  const writes = [];

  let contactId = input.contact_id ?? null;
  const clientName = (input.client_name ?? '').trim();

  // Клиент из базы — только открытый этому агенту: id приходит из формы,
  // а потребность на чужого клиента обошла бы инвариант 4.
  if (contactId && !(await knownClient(contactId))) {
    throw new NotFound('Клиент не найден');
  }

  // Новый клиент достаётся тому, кто его привёл: на этом держится инвариант 4.
  if (!contactId && clientName) {
    if (input.client_phone?.trim()) await requireFreePhone(input.client_phone.trim());
    contactId = newId();
    const roles = input.deal_type === 'rent' ? ['tenant'] : ['buyer'];

    writes.push(stmt(
      `insert into contacts (id, kind, name, owner_agent_id, roles, source,
                             search_text, created_at, updated_at)
       values (?, 'person', ?, ?, ?, 'заведён с потребностью', ?, ?, ?)`,
      contactId, clientName, agent.id, toJson(roles), searchText(clientName), at, at,
    ));
    writes.push(auditStmt('contacts', contactId, 'insert', agent.id, { name: clientName }));

    const phone = (input.client_phone ?? '').trim();
    if (phone) {
      writes.push(stmt(
        `insert into contact_phones (id, contact_id, phone, phone_normalized,
                                     is_primary, created_at)
         values (?, ?, ?, ?, 1, ?)`,
        newId(), contactId, canonicalPhone(phone), normalizePhone(phone), at,
      ));
    }
  }

  if (!contactId) {
    throw new Invalid('Потребность без клиента невозможна: укажите контакт или имя');
  }

  const min = input.budget_min_minor ?? null;
  const max = input.budget_max_minor ?? null;
  if (!orderOk(min, max)) {
    throw new Invalid('Верхняя граница бюджета ниже нижней');
  }

  const areaMin = input.area_min ?? null;
  const areaMax = input.area_max ?? null;
  if (!orderOk(areaMin, areaMax)) {
    throw new Invalid('Верхняя граница площади ниже нижней');
  }

  const id = newId();
  writes.push(stmt(
    `insert into requirements (id, contact_id, deal_type, budget_min_minor,
                               budget_max_minor, budget_currency, zones, rooms, kinds,
                               area_min, area_max, purpose, deadline,
                               requirements_text, activity, subkinds, needs,
                               source_object_id, agent_id, status, search_text,
                               created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?, ?)`,
    // Валюта терялась: форма её присылала, а «200 000 сом» ложились долларами.
    id, contactId, input.deal_type, min, max, cleanCurrency(input.budget_currency),
    toJson(input.zones ?? []), toJson(input.rooms ?? []),
    toJson(cleanKinds(input.kinds)),
    areaMin, areaMax, cleanPurpose(input.purpose),
    input.deadline ?? null,
    (input.requirements_text ?? '').trim() || null,
    (input.activity ?? '').trim() || null,
    toJson(cleanCodes(input.subkinds, COMMERCIAL_LABEL)),
    toJson(cleanCodes(input.needs, NEED_LABEL)),
    await objectAlive(input.source_object_id),
    agent.id,
    // Поиск идёт по этой колонке, а не по requirements_text: lower() в
    // SQLite не приводит кириллицу, и поиск был регистрозависимым.
    reqSearch(input.requirements_text, input.activity, input.subkinds, input.needs),
    at, at,
  ));
  writes.push(auditStmt('requirements', id, 'insert', agent.id,
    { contact_id: contactId, deal_type: input.deal_type }));

  await batch(writes);

  const created = await getRequirement(id);
  if (!created) throw new NotFound('Потребность не сохранилась');
  return created;
}

/** Ведёт потребность её агент; админ может всё. */
async function requireOwnRequirement(id: string): Promise<RequirementRow> {
  const agent = await requireAgent();
  const row = await one<RequirementRow>('select * from requirements where id = ?', id);
  if (!row) throw new NotFound('Потребность не найдена');

  if (row.agent_id !== agent.id && !(await isAdmin())) {
    throw new Forbidden('Вести потребность может её агент или админ');
  }
  return row;
}

export type RequirementPatch = Partial<Pick<NewRequirement,
  'budget_min_minor' | 'budget_max_minor' | 'budget_currency'
  | 'zones' | 'rooms' | 'kinds'
  | 'area_min' | 'area_max' | 'purpose'
  | 'deadline' | 'requirements_text' | 'activity' | 'source_object_id'>> & {
  subkinds?: string[];
  needs?: string[];
  status?: RequirementRow['status'];
  closed_reason?: string | null;
  /** Имя клиента. Ложится в контакт, а не в заявку: см. updateRequirement. */
  client_name?: string | null;
};

/**
 * Сменить заголовок карточки — слова клиента, и только их.
 *
 * Справка о переносе из Битрикса лежит в том же поле и остаётся как была:
 * по ней заявка сверяется с Битриксом.
 */
export async function setRequirementWish(id: string, wish: string): Promise<void> {
  const before = await requireOwnRequirement(id);
  const { source } = splitRequirementText(before.requirements_text);
  await updateRequirement(id, {
    requirements_text: [wish.trim(), source].filter(Boolean).join('\n\n'),
  });
}

export async function updateRequirement(
  id: string,
  patch: RequirementPatch,
): Promise<RequirementView> {
  const agent = await requireAgent();
  const before = await requireOwnRequirement(id);

  /* ИМЯ КЛИЕНТА ЖИВЁТ В КОНТАКТЕ, а не в заявке, и пишется туда.
     Заявка со звонка заводит контакт с подписью «Звонок +996707070730»,
     и переименовать его надо там, где агент на него смотрит.

     Правка идёт через updateContact: он проверит право на контакт и
     запишет правку в журнал. Писать имя здесь своим запросом значило бы
     обойти и то, и другое — и поиск нашёл бы человека по старому имени,
     потому что search_text обновляет тот же updateContact.

     Пустое поле НЕ СТИРАЕТ имя: у контакта оно обязательно, а пустым
     оно приходит и тогда, когда форма открыта агентом, которому контакт
     не показан (инвариант 4) — сохранение такой формы стёрло бы чужому
     клиенту имя. */
  const clientName = (patch.client_name ?? '').trim();
  if (clientName) {
    // Лишней записи не делаем: updateContact пишет в журнал правок, и
    // сохранение формы без единой буквы изменений оставляло бы там след
    // «имя менялось», хотя никто ничего не менял.
    const who = await one<{ name: string }>(
      'select name from contacts where id = ?', before.contact_id,
    );
    if (who && who.name !== clientName) {
      await updateContact(before.contact_id, { name: clientName });
    }
  }

  // Инвариант 2: «в сделке» ставится созданием сделки, а «закрыта» —
  // её закрытием. Руками эти два состояния не выставляются, иначе мандат
  // и подбор разойдутся со сделкой.
  if (patch.status === 'in_deal' && before.status !== 'in_deal') {
    throw new Invalid('Статус «в сделке» ставится созданием сделки из подбора');
  }

  const next: Record<string, string | number | null> = {};
  if (patch.budget_min_minor !== undefined) next.budget_min_minor = patch.budget_min_minor;
  if (patch.budget_max_minor !== undefined) next.budget_max_minor = patch.budget_max_minor;
  if (patch.budget_currency !== undefined) {
    next.budget_currency = cleanCurrency(patch.budget_currency);
  }
  if (patch.zones !== undefined)  next.zones = toJson(patch.zones);
  if (patch.rooms !== undefined)  next.rooms = toJson(patch.rooms);
  if (patch.kinds !== undefined)  next.kinds = toJson(cleanKinds(patch.kinds));
  if (patch.area_min !== undefined) next.area_min = patch.area_min;
  if (patch.area_max !== undefined) next.area_max = patch.area_max;
  if (patch.purpose !== undefined) next.purpose = cleanPurpose(patch.purpose);
  if (patch.deadline !== undefined) next.deadline = patch.deadline;
  if (patch.requirements_text !== undefined) {
    next.requirements_text = (patch.requirements_text ?? '').trim() || null;
  }
  if (patch.activity !== undefined) {
    next.activity = (patch.activity ?? '').trim() || null;
  }
  if (patch.subkinds !== undefined) {
    next.subkinds = toJson(cleanCodes(patch.subkinds, COMMERCIAL_LABEL));
  }
  if (patch.needs !== undefined) {
    next.needs = toJson(cleanCodes(patch.needs, NEED_LABEL));
  }
  if (patch.source_object_id !== undefined) {
    next.source_object_id = await objectAlive(patch.source_object_id);
  }
  // Поиск пересчитывается от СЛИТЫХ значений, не от пришедших: правка
  // одного вида деятельности иначе стёрла бы из поиска пожелания, по
  // которым потребность находили вчера.
  if (patch.requirements_text !== undefined || patch.activity !== undefined
      || patch.subkinds !== undefined || patch.needs !== undefined) {
    next.search_text = reqSearch(
      patch.requirements_text !== undefined
        ? patch.requirements_text : before.requirements_text,
      patch.activity !== undefined ? patch.activity : before.activity,
      patch.subkinds ?? jsonArray<string>(before.subkinds),
      patch.needs ?? jsonArray<string>(before.needs),
    );
  }
  if (patch.status !== undefined) {
    next.status = patch.status;
    // Статус сменили не через этап — значит этап больше не про эту
    // заявку: «Принимают решение» поверх статуса «новая» врал бы доске.
    // Без этапа доска выводит колонку из статуса.
    if (patch.status !== before.status) next.stage = null;
  }
  if (patch.closed_reason !== undefined) {
    next.closed_reason = (patch.closed_reason ?? '').trim() || null;
  }

  // Сверяем не только то, что пришло: правка одной границы обязана
  // считаться с той, что уже лежит в базе, иначе «от 120» поверх «до 80»
  // прошло бы молча.
  const min = (next.budget_min_minor ?? before.budget_min_minor) as number | null;
  const max = (next.budget_max_minor ?? before.budget_max_minor) as number | null;
  if (!orderOk(min, max)) {
    throw new Invalid('Верхняя граница бюджета ниже нижней');
  }

  const areaMin = (next.area_min ?? before.area_min) as number | null;
  const areaMax = (next.area_max ?? before.area_max) as number | null;
  if (!orderOk(areaMin, areaMax)) {
    throw new Invalid('Верхняя граница площади ниже нижней');
  }

  if (Object.keys(next).length === 0) return view(before);

  const at = now();
  const columns = [...Object.keys(next), 'updated_at'];
  const values = [...Object.values(next), at];

  await batch([
    stmt(`update requirements set ${columns.map((c) => `${c} = ?`).join(', ')} where id = ?`,
      ...values, id),
    auditStmt('requirements', id, 'update', agent.id,
      diffOf(before as unknown as Record<string, unknown>, next)),
  ]);

  const updated = await getRequirement(id);
  if (!updated) throw new NotFound('Потребность не найдена');
  return updated;
}

/**
 * Передать потребность коллеге.
 *
 * Вместе с ней уходит и доля комиссии по будущим подборам: closing-агент
 * новых подборов берётся из потребности. Уже созданные подборы не трогаем —
 * работу по ним вёл прежний агент, и переписывать историю нельзя.
 */
export async function transferRequirement(
  id: string,
  toAgentId: string,
): Promise<RequirementView> {
  const agent = await requireAgent();
  const before = await requireOwnRequirement(id);

  const target = await one<{ id: string }>(
    `select id from agents where id = ? and status = 'approved'`, toAgentId,
  );
  if (!target) throw new NotFound('Коллега не найден или не одобрен');
  if (toAgentId === before.agent_id) return view(before);

  const at = now();
  await batch([
    stmt('update requirements set agent_id = ?, updated_at = ? where id = ?',
      toAgentId, at, id),
    auditStmt('requirements', id, 'update', agent.id,
      { agent_id: { from: before.agent_id, to: toAgentId } }),
  ]);

  const row = await getRequirement(id);
  if (!row) throw new NotFound('Потребность не найдена');
  return row;
}

/**
 * Включить или выключить отслеживание заявки.
 *
 * Отслеживаемая заявка — подписка: трек-прогон будет заводить агенту
 * задачу, как только в каталог придёт новый подходящий объект. Право то
 * же, что на правку: распоряжается заявкой тот, кто её ведёт, либо админ.
 *
 * При ВКЛЮЧЕНИИ отметка «докуда посмотрел» ставится на текущий момент:
 * иначе первый же прогон завёл бы задачи по всему каталогу, который
 * подходит под заявку, — а это не новости, это история. Отслеживание —
 * про то, что появилось ПОСЛЕ, а не про всё сразу.
 */
export async function setRequirementTracked(
  id: string,
  on: boolean,
): Promise<RequirementView> {
  const agent = await requireAgent();
  const before = await requireOwnRequirement(id);

  const at = now();
  await batch([
    stmt(
      `update requirements set tracked = ?, tracked_checked_at = ?, updated_at = ? where id = ?`,
      on ? 1 : 0, on ? at : null, at, id,
    ),
    auditStmt('requirements', id, 'update', agent.id,
      { tracked: { from: before.tracked, to: on ? 1 : 0 } }),
  ]);

  const updated = await getRequirement(id);
  if (!updated) throw new NotFound('Потребность не найдена');
  return updated;
}

/**
 * Поставить заявке этап воронки.
 *
 * Этап и статус ставятся ВМЕСТЕ: у каждого этапа свой базовый статус, и
 * всё, что смотрит на статус, — отслеживание, фильтры, инвариант 2, —
 * видит верное значение. Ставить этап отдельно от статуса значило бы
 * завести два источника правды о том, где заявка.
 *
 * Набор этапов у аренды и покупки разный: «Royalololo» у аренды —
 * чужое значение, и оно отклоняется, а не сохраняется молча.
 *
 * ИСХОД ТОЖЕ СТАВИТСЯ ЩЕЛЧКОМ. Раньше здесь стоял отказ на всё, что
 * завершает заявку: завершение требует причины, а щелчком её не
 * спросишь. Теперь спрашивать нечего — причина и есть название этапа:
 * «Закрыто нами», «Нашли сами», «Отказ от сотрудничества». Без этого
 * исход отмечали через «Редактировать», по заявке за раз, и при пяти
 * тысячах заявок не отмечали вовсе.
 *
 * «В сделке» по-прежнему не ставится руками: его ставит создание сделки
 * из подбора, и щелчок по нему оставил бы заявку в сделке без сделки
 * (инвариант 2).
 *
 * А вот заявку, за которой стоит НАСТОЯЩАЯ сделка, щелчок не двигает ни
 * в какую сторону: иначе «Нашли сами» отменяло бы закрытую сделку с
 * посчитанной комиссией, не тронув ни саму сделку, ни доли агентов.
 * Проверка идёт по таблице сделок, а не по статусу: статус «закрыта» у
 * перенесённой из Битрикса заявки стоит без всякой сделки, и запрет по
 * статусу запер бы ровно ту историю, которую агенты и правят.
 */
/**
 * Записать комиссию по закрытой заявке.
 *
 * Только на закрытой: комиссия по открытой — это обещание, а не
 * заработок, и в отчёте за месяц такие обещания не отличить от денег.
 *
 * Ноль разрешён и значит «сделка была, агентство не заработало»: так
 * бывает при обмене услугами и при отказе от комиссии ради клиента, и
 * это не то же самое, что «не указано».
 */
export async function setRequirementFee(
  id: string, amount: number | null, currency: string,
): Promise<RequirementView> {
  const agent = await requireAgent();
  const before = await requireOwnRequirement(id);

  if (before.status !== 'closed') {
    throw new Invalid('Комиссия записывается по успешной сделке');
  }
  if (amount !== null && (!Number.isFinite(amount) || amount < 0)) {
    throw new Invalid('Комиссия — число и не меньше нуля');
  }
  if (amount !== null && !['KGS', 'USD'].includes(currency)) {
    throw new Invalid('Валюта комиссии — сомы или доллары');
  }

  const at = now();
  await batch([
    stmt(
      `update requirements set fee_minor = ?1, fee_currency = ?2, updated_at = ?3
        where id = ?4`,
      amount === null ? null : Math.round(amount * 100),
      amount === null ? null : currency, at, id,
    ),
    auditStmt('requirements', id, 'update', agent.id, {
      fee_minor: { from: before.fee_minor, to: amount === null ? null : Math.round(amount * 100) },
    }),
  ]);

  return (await getRequirement(id))!;
}

export async function setRequirementStage(id: string, stage: string): Promise<RequirementView> {
  const agent = await requireAgent();
  const before = await requireOwnRequirement(id);

  const sealed = await one<{ n: number }>(
    'select count(*) as n from deals where requirement_id = ?', id,
  );
  if ((sealed?.n ?? 0) > 0) {
    throw new Invalid('За заявкой стоит сделка: этап ставит сделка, а не доска');
  }
  if (before.status === 'in_deal') {
    throw new Invalid('Заявка в сделке: этап ставит сделка, а не доска');
  }
  const found = DEMAND_STAGES[before.deal_type].find((s) => s.key === stage)
    ?? DEMAND_FINAL.find((s) => s.key === stage);
  if (!found) {
    throw new Invalid(
      before.deal_type === 'rent'
        ? 'У аренды такого этапа нет'
        : 'У покупки такого этапа нет',
    );
  }

  // Причина живёт ровно столько, сколько исход. Вернули заявку в работу —
  // причина обязана уйти вместе с ним, иначе карточка будет объяснять
  // провал, которого больше нет.
  const reason = 'reason' in found ? found.reason : null;

  const at = now();

  /* Дата закрытия ставится при переходе в «успешную» и снимается при
     возврате в работу — вместе с комиссией. Заявка, вернувшаяся на
     показы, не должна оставлять в отчёте заработок, которого не было:
     так в сводке за месяц появлялись бы деньги за несостоявшиеся
     сделки, и заметить это можно было бы только вручную. */
  const closing = found.status === 'closed';
  const reopening = before.status === 'closed' && !closing;

  await batch([
    stmt(
      // Номерные параметры, а не вопросительные знаки: ?4 и ?7 нужны
      // по нескольку раз, и смешивать две нумерации в одном запросе —
      // верный способ однажды сдвинуть всё на единицу.
      `update requirements set stage = ?1, status = ?2, closed_reason = ?3,
              closed_at = case when ?6 = 1 then coalesce(closed_at, ?4)
                               when ?7 = 1 then null else closed_at end,
              fee_minor = case when ?7 = 1 then null else fee_minor end,
              fee_currency = case when ?7 = 1 then null else fee_currency end,
              updated_at = ?4 where id = ?5`,
      found.key, found.status, reason, at, id,
      closing ? 1 : 0, reopening ? 1 : 0,
    ),
    auditStmt('requirements', id, 'update', agent.id, {
      stage: { from: before.stage, to: found.key },
      ...(before.status !== found.status
        ? { status: { from: before.status, to: found.status } } : {}),
    }),
  ]);

  const updated = await getRequirement(id);
  if (!updated) throw new NotFound('Потребность не найдена');
  return updated;
}
