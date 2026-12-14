import 'server-only';
import { all, batch, newId, now, stmt } from './sql';
import { requireAdmin } from './session';
import { canonicalPhone, normalizePhone, searchText } from './normalize';
import type { Landing } from '../bitrix-outcome';

/**
 * Перенос ИСХОДОВ сделок Битрикса: закрытых, провальных и отказов.
 *
 * Первый перенос (декабрь 2026) взял только сделки в работе. История —
 * 499 выигранных сделок и 5747 провальных — осталась в Битриксе, и
 * воронка у нас показывала агентство без прошлого.
 *
 * Правило исхода живёт отдельно, в lib/bitrix-outcome.ts: оно читается
 * глазами и проверяется набором. Здесь — только база: привязать сделку к
 * заявке, проставить исход, завести недостающее.
 *
 * Перенос admin-only.
 */

/**
 * Сколько значений влезает в один запрос со списком.
 *
 * D1 не берёт больше сотни привязанных значений, и узнаёшь об этом
 * только на настоящем объёме: «too many SQL variables». Сверка по
 * воронке спрашивает тысячи номеров разом — на двух сотнях она и упала.
 */
const PER_QUERY = 50;

/* ──────────────────── Привязка ──────────────────── */

/**
 * Какие сделки Битрикса уже привязаны к заявкам.
 *
 * Это и есть защита от двойного переноса. Первый перенос номер сделки не
 * сохранил, поэтому привязка идёт отдельным шагом — по заголовку и дню
 * заведения (lib/bitrix-match.ts), один раз. Дальше вопрос «эта сделка у
 * нас есть?» решается точно, а не догадкой.
 */
export async function linkedDeals(): Promise<Map<string, string>> {
  await requireAdmin();
  const rows = await all<{ id: string; bitrix_deal_id: string }>(
    'select id, bitrix_deal_id from requirements where bitrix_deal_id is not null',
  );
  return new Map(rows.map((r) => [r.bitrix_deal_id, r.id]));
}

/**
 * Проставить номер сделки у сцепленных заявок.
 *
 * `where bitrix_deal_id is null` — не перестраховка. Привязка может
 * прогоняться повторно, а сцепка по заголовку со временем даёт другой
 * ответ: заголовок в Битриксе переименовали, заявку у нас поправили.
 * Перетереть уже проставленный номер значило бы отвязать заявку от её
 * сделки и привязать к соседней — и перенос завёл бы дубликат.
 */
export async function linkDeals(
  pairs: { dealId: string; requirementId: string }[],
): Promise<number> {
  await requireAdmin();
  if (pairs.length === 0) return 0;

  const at = now();
  let linked = 0;

  for (let i = 0; i < pairs.length; i += PER_QUERY) {
    const slice = pairs.slice(i, i + PER_QUERY);

    // Сколько строк привязка тронет НА САМОМ ДЕЛЕ, батч не отвечает:
    // он не возвращает число изменённых строк. Спрашиваем заранее.
    const holes = slice.map(() => '?').join(',');
    const free = await all<{ id: string }>(
      `select id from requirements
        where id in (${holes}) and bitrix_deal_id is null`,
      ...slice.map((p) => p.requirementId),
    );
    linked += free.length;

    await batch(slice.map((p) => stmt(
      `update requirements set bitrix_deal_id = ?, updated_at = ?
        where id = ? and bitrix_deal_id is null`,
      p.dealId, at, p.requirementId,
    )));
  }
  return linked;
}

/* ──────────────────── Исход ──────────────────── */

export type OutcomeWrite = { requirementId: string; landing: Landing };

/**
 * Проставить исход у привязанных заявок.
 *
 * Пишется поверх прежнего значения, а не «если пусто»: исход — зеркало
 * Битрикса, и хозяин у него там. Переехала сделка со стадии на стадию —
 * заявка обязана это показать, а не остаться с первым ответом навсегда.
 *
 * Открытых сделок здесь не бывает: landingOf отдаёт для них null, и
 * перенос их отбрасывает раньше. Это важнее, чем кажется, — этапы
 * открытых заявок агенты двигали руками, и возврат их на стадию из
 * Битрикса отменил бы эту работу.
 */
export async function applyOutcomes(rows: OutcomeWrite[]): Promise<number> {
  await requireAdmin();
  if (rows.length === 0) return 0;

  const at = now();
  let changed = 0;

  for (let i = 0; i < rows.length; i += PER_QUERY) {
    const slice = rows.slice(i, i + PER_QUERY);

    // Сколько заявок исход МЕНЯЕТ, а не подтверждает. Без этого отчёт
    // прогона сказал бы «обновлено 200» и на втором нажатии тоже, хотя
    // второе ничего не изменило.
    const holes = slice.map(() => '?').join(',');
    const before = await all<{ id: string; status: string; stage: string | null }>(
      `select id, status, stage from requirements where id in (${holes})`,
      ...slice.map((r) => r.requirementId),
    );
    const was = new Map(before.map((r) => [r.id, `${r.status}\u0000${r.stage ?? ''}`]));
    changed += slice.filter((r) =>
      was.get(r.requirementId) !== `${r.landing.status}\u0000${r.landing.stage ?? ''}`).length;

    await batch(slice.map((r) => stmt(
      `update requirements
          set status = ?, stage = ?, closed_reason = ?, updated_at = ?
        where id = ?`,
      r.landing.status, r.landing.stage, r.landing.closedReason, at, r.requirementId,
    )));
  }
  return changed;
}

/* ──────────────────── Недостающие заявки ──────────────────── */

export type NewRequirement = {
  dealId: string;
  dealType: 'rent' | 'sale';
  /** Имя клиента из Битрикса; пустое — поставим заголовок сделки. */
  contactName: string;
  /** Телефон как есть; по нему контакт ищется среди наших. */
  phone: string | null;
  /** Наш агент. Ответственный из Битрикса, если он у нас есть. */
  agentId: string;
  /** Текст пожеланий в том же виде, в каком его писал первый перенос. */
  text: string;
  /** День заведения сделки в Битриксе. */
  originAt: string | null;
  createdAt: string;
  landing: Landing;
};

/** Наши контакты по нормализованным номерам: кого заводить не нужно. */
async function contactsByPhone(phones: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (let i = 0; i < phones.length; i += PER_QUERY) {
    const slice = phones.slice(i, i + PER_QUERY);
    const holes = slice.map(() => '?').join(',');
    const rows = await all<{ phone_normalized: string; contact_id: string }>(
      `select phone_normalized, contact_id from contact_phones
        where phone_normalized in (${holes})`,
      ...slice,
    );
    // Несколько контактов на номере — берём первый: заявке нужен ОДИН
    // хозяин, а история 2024 года не стоит того, чтобы из-за неё
    // останавливать перенос. Склейка дублей — отдельная работа.
    for (const r of rows) if (!found.has(r.phone_normalized)) found.set(r.phone_normalized, r.contact_id);
  }
  return found;
}

export type Created = {
  /** Заведено заявок. */
  requirements: number;
  /** Заведено контактов. */
  contacts: number;
  /** Сделок пропущено: номер уже привязан к заявке. */
  already: number;
  /** Сделок пропущено: не к кому привязать — ни телефона, ни имени. */
  nameless: number;
};

/**
 * Завести заявки по закрытым сделкам, которых у нас нет.
 *
 * ЧЕГО ЗДЕСЬ НЕТ. Подбора, объекта и сделки в нашем смысле: у закрытой
 * сделки Битрикса их не было и взять их неоткуда. Выдумать объект, чтобы
 * «сделка выглядела как сделка», значит завести в базе квартиру, которой
 * не было, — и дальше считать по ней комиссию. Поэтому выигранная сделка
 * ложится заявкой со статусом «закрыта», а не строкой в таблице сделок:
 * это честный след истории, а не её подделка.
 *
 * tracked не ставится. Отслеживание бросилось бы подбирать объекты под
 * четыре тысячи заявок, закрытых в 2024 году, и завалило бы агентам
 * доску задачами по людям, с которыми давно всё решено. Декабрьский
 * прогон отслеживания уже стоил 375 таких задач на двух объектах.
 *
 * Записи в журнал правок на каждую строку тоже нет, и это не пропуск.
 * Четыре тысячи одинаковых строк «insert, перенос» журнал не поясняют, а
 * топят. След происхождения крепче: у каждой заведённой заявки стоит
 * bitrix_deal_id — он говорит, откуда она и какая сделка за ней стоит.
 */
export async function createFromDeals(rows: NewRequirement[]): Promise<Created> {
  await requireAdmin();
  const out: Created = { requirements: 0, contacts: 0, already: 0, nameless: 0 };
  if (rows.length === 0) return out;

  const linked = await linkedDeals();
  const phones = [...new Set(rows.map((r) => r.phone)
    .filter((p): p is string => !!p).map(normalizePhone).filter(Boolean))];
  const known = await contactsByPhone(phones);

  const at = now();
  const writes: D1PreparedStatement[] = [];

  // Контакт, заведённый внутри ЭТОГО прогона: один человек держит
  // несколько сделок, и без этой памяти он завёлся бы столько раз,
  // сколько у него сделок.
  const fresh = new Map<string, string>();

  for (const r of rows) {
    if (linked.has(r.dealId)) { out.already += 1; continue; }

    const norm = r.phone ? normalizePhone(r.phone) : '';
    const name = r.contactName.trim();

    // Ни телефона, ни имени — заявке не к кому крепиться. Схема не
    // позволяет контакт без имени, а придумывать «Клиент из Битрикса
    // №4821» значит засорить книгу контактов тем, что никто не найдёт.
    if (!norm && !name) { out.nameless += 1; continue; }

    let contactId = (norm && (known.get(norm) ?? fresh.get(norm))) || null;
    if (!contactId) {
      contactId = newId();
      writes.push(stmt(
        `insert into contacts (id, kind, name, telegram, source, owner_agent_id,
                               roles, note, search_text, created_at, updated_at)
         values (?, 'person', ?, null, 'Битрикс24', ?, '[]', null, ?, ?, ?)`,
        contactId, name || 'Без имени', r.agentId, searchText(name), r.createdAt, at,
      ));
      if (norm) {
        writes.push(stmt(
          `insert into contact_phones (id, contact_id, phone, phone_normalized,
                                       is_primary, created_at)
           values (?, ?, ?, ?, 1, ?)`,
          newId(), contactId, canonicalPhone(r.phone ?? ''), norm, r.createdAt,
        ));
        fresh.set(norm, contactId);
      }
      out.contacts += 1;
    }

    writes.push(stmt(
      `insert into requirements (id, contact_id, deal_type, zones, rooms, kinds,
                                 requirements_text, agent_id, status, stage,
                                 closed_reason, search_text, bitrix_deal_id,
                                 origin_at, created_at, updated_at)
       values (?, ?, ?, '[]', '[]', '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       on conflict (bitrix_deal_id) where bitrix_deal_id is not null
         do update set status = excluded.status,
                       stage = excluded.stage,
                       closed_reason = excluded.closed_reason,
                       updated_at = excluded.updated_at`,
      newId(), contactId, r.dealType, r.text, r.agentId,
      r.landing.status, r.landing.stage, r.landing.closedReason,
      searchText(r.text), r.dealId, r.originAt, r.createdAt, at,
    ));
    out.requirements += 1;
  }

  for (let i = 0; i < writes.length; i += PER_QUERY) {
    await batch(writes.slice(i, i + PER_QUERY));
  }
  return out;
}

/** Сколько чего лежит у нас после прогона: отчёт сверяется с этим, а не с памятью. */
export async function outcomeTally(): Promise<{
  total: number; linked: number; won: number; lost: number;
  self_found: number; refused: number;
}> {
  await requireAdmin();
  const row = await all<{
    total: number; linked: number; won: number; lost: number;
    self_found: number; refused: number;
  }>(
    `select count(*) as total,
            sum(case when bitrix_deal_id is not null then 1 else 0 end) as linked,
            sum(case when status = 'closed' then 1 else 0 end) as won,
            sum(case when status = 'lost'
                      and coalesce(stage, '') not in ('refused', 'self_found')
                     then 1 else 0 end) as lost,
            sum(case when stage = 'self_found' then 1 else 0 end) as self_found,
            sum(case when stage = 'refused' then 1 else 0 end) as refused
       from requirements`,
  );
  return row[0] ?? { total: 0, linked: 0, won: 0, lost: 0, self_found: 0, refused: 0 };
}
