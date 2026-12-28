import 'server-only';
import { all, batch, newId, now, stmt, type Param } from './sql';
import { requireAdmin, requireAgent } from './session';
import { canonicalPhone, normalizePhone, searchText } from './normalize';

/**
 * Предложения собственников: история работы по чужому объекту.
 *
 * Сделки воронок «Сдать в аренду» и «Продажа» — обратная сторона рынка:
 * не клиент ищет, а собственник предлагает. Заявки им не отвечает, а
 * мандат требует объекта с адресом и ценой, которых у закрытой сделки
 * Битрикса нет. Поэтому у них своя таблица (0062), и объектом она не
 * притворяется.
 */

/** Столько значений влезает в один запрос со списком: D1 не берёт сотню. */
const PER_QUERY = 50;

export type OfferOutcome = 'won' | 'lost' | 'self_found' | 'refused' | 'open';

export type OfferRow = {
  id: string;
  title: string;
  deal_type: 'rent' | 'sale';
  outcome: OfferOutcome;
  closed_reason: string | null;
  origin_at: string | null;
  agent_name: string | null;
};

/**
 * Что было у этого собственника.
 *
 * Свежее сверху, но по дню работы в Битриксе, а не по дню переноса:
 * created_at у всех одинаковый и порядка не задаёт.
 */
export async function offersOfContact(contactId: string): Promise<OfferRow[]> {
  await requireAgent();
  return all<OfferRow>(
    `select o.id, o.title, o.deal_type, o.outcome, o.closed_reason, o.origin_at,
            a.full_name as agent_name
       from owner_offers o
       left join agents a on a.id = o.agent_id
      where o.contact_id = ?
      order by coalesce(o.origin_at, o.created_at) desc, o.title`,
    contactId,
  );
}

/** Сколько предложений с каким исходом: по этому собирается обзвон. */
export async function offerTally(): Promise<Record<OfferOutcome | 'total', number>> {
  await requireAgent();
  const rows = await all<{ outcome: OfferOutcome; n: number }>(
    'select outcome, count(*) as n from owner_offers group by outcome',
  );
  const out = { total: 0, won: 0, lost: 0, self_found: 0, refused: 0, open: 0 };
  for (const r of rows) { out[r.outcome] = r.n; out.total += r.n; }
  return out;
}

export type OfferListItem = OfferRow & {
  contact_id: string;
  contact_name: string;
};

/**
 * Список предложений с отбором.
 *
 * Главный вопрос, ради которого он есть: «кому перезвонить». Отбор по
 * исходу «отказ от сотрудничества» даёт 93 собственника, которые не
 * захотели работать с нами и которых ещё будут уговаривать. До этого
 * переноса такого списка не существовало нигде — ни у нас, ни глазами в
 * Битриксе, где они разбросаны по двум одинаково названным стадиям.
 *
 * Поиск идёт по заголовку, потому что искать здесь будут адресом:
 * агент берётся за объект и хочет знать, не работали ли по нему раньше.
 */
export async function offerList(q: {
  outcome?: string | null;
  deal?: string | null;
  q?: string | null;
  page?: number;
  perPage?: number;
}): Promise<{ rows: OfferListItem[]; total: number }> {
  await requireAgent();

  const where: string[] = [];
  const params: Param[] = [];
  if (q.outcome) { where.push('o.outcome = ?'); params.push(q.outcome); }
  if (q.deal) { where.push('o.deal_type = ?'); params.push(q.deal); }
  if (q.q?.trim()) { where.push('o.search_text like ?'); params.push(`%${searchText(q.q)}%`); }
  const cond = where.length > 0 ? `where ${where.join(' and ')}` : '';

  const perPage = q.perPage ?? 50;
  const page = Math.max(1, q.page ?? 1);

  const counted = await all<{ n: number }>(
    `select count(*) as n from owner_offers o ${cond}`, ...params,
  );
  const rows = await all<OfferListItem>(
    `select o.id, o.title, o.deal_type, o.outcome, o.closed_reason, o.origin_at,
            o.contact_id, c.name as contact_name, a.full_name as agent_name
       from owner_offers o
       join contacts c on c.id = o.contact_id
       left join agents a on a.id = o.agent_id
       ${cond}
      order by coalesce(o.origin_at, o.created_at) desc, o.title
      limit ? offset ?`,
    ...params, perPage, (page - 1) * perPage,
  );
  return { rows, total: counted[0]?.n ?? 0 };
}

/* ──────────────────── Перенос ──────────────────── */

export type NewOffer = {
  dealId: string;
  dealType: 'rent' | 'sale';
  title: string;
  /** Телефон собственника из Битрикса: по нему он и ищется у нас. */
  phone: string | null;
  /** Имя из Битрикса — на случай, если такого собственника у нас нет. */
  contactName: string;
  agentId: string;
  outcome: OfferOutcome;
  closedReason: string | null;
  originAt: string | null;
  createdAt: string;
};

export type OffersWritten = {
  made: number;
  updated: number;
  contacts: number;
  /** Пропущено: ни телефона, ни имени — предложение не к кому прицепить. */
  nameless: number;
};

/** Наши контакты по нормализованным номерам. */
async function byPhone(phones: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (let i = 0; i < phones.length; i += PER_QUERY) {
    const slice = phones.slice(i, i + PER_QUERY);
    const holes = slice.map(() => '?').join(',');
    const rows = await all<{ phone_normalized: string; contact_id: string }>(
      `select phone_normalized, contact_id from contact_phones
        where phone_normalized in (${holes})`,
      ...slice,
    );
    // Несколько контактов на номере — берём первый: предложению нужен
    // ОДИН хозяин, а склейка дублей это отдельная работа.
    for (const r of rows) if (!found.has(r.phone_normalized)) found.set(r.phone_normalized, r.contact_id);
  }
  return found;
}

/**
 * Записать предложения собственников.
 *
 * СОБСТВЕННИК ИЩЕТСЯ ПО ТЕЛЕФОНУ, а не по имени. Первый перенос уже
 * завёл 1457 собственников из этих же воронок, склеив их по номеру, и
 * искать их обратно надо тем же ключом: имя пишут руками и пишут
 * по-разному — «Станбек», «Станбек тц Малика», «Собственник 0555 712
 * 210», — а номер один.
 *
 * ИСХОД ПЕРЕЗАПИСЫВАЕТСЯ. Хозяин у него в Битриксе: переехала сделка со
 * стадии на стадию — предложение обязано это показать, а не остаться с
 * первым ответом навсегда. Заголовок при этом НЕ трогается: его мог
 * поправить агент уже у нас.
 */
export async function saveOffers(rows: NewOffer[]): Promise<OffersWritten> {
  await requireAdmin();
  const out: OffersWritten = { made: 0, updated: 0, contacts: 0, nameless: 0 };
  if (rows.length === 0) return out;

  const phones = [...new Set(rows.map((r) => r.phone)
    .filter((p): p is string => !!p).map(normalizePhone).filter(Boolean))];
  const known = await byPhone(phones);

  const have = new Set((await all<{ bitrix_deal_id: string }>(
    'select bitrix_deal_id from owner_offers where bitrix_deal_id is not null',
  )).map((r) => r.bitrix_deal_id));

  const at = now();
  const writes: D1PreparedStatement[] = [];
  // Собственник, заведённый внутри ЭТОГО прогона: у одного человека
  // несколько объектов, и без такой памяти он завёлся бы столько раз,
  // сколько у него сделок.
  const fresh = new Map<string, string>();

  for (const r of rows) {
    const norm = r.phone ? normalizePhone(r.phone) : '';
    const name = r.contactName.trim();
    if (!norm && !name) { out.nameless += 1; continue; }

    let contactId = (norm && (known.get(norm) ?? fresh.get(norm))) || null;
    if (!contactId) {
      contactId = newId();
      writes.push(stmt(
        `insert into contacts (id, kind, name, telegram, source, owner_agent_id,
                               roles, note, search_text, created_at, updated_at)
         values (?, 'person', ?, null, 'Битрикс24', ?, '["owner"]', null, ?, ?, ?)`,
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

    if (have.has(r.dealId)) out.updated += 1; else out.made += 1;

    writes.push(stmt(
      `insert into owner_offers (id, contact_id, deal_type, title, agent_id,
                                 outcome, closed_reason, origin_at, bitrix_deal_id,
                                 search_text, created_at, updated_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       on conflict (bitrix_deal_id) where bitrix_deal_id is not null
         do update set outcome = excluded.outcome,
                       closed_reason = excluded.closed_reason,
                       updated_at = excluded.updated_at`,
      newId(), contactId, r.dealType, r.title || 'Без названия', r.agentId,
      r.outcome, r.closedReason, r.originAt, r.dealId,
      searchText(r.title), r.createdAt, at,
    ));
  }

  for (let i = 0; i < writes.length; i += PER_QUERY) {
    await batch(writes.slice(i, i + PER_QUERY));
  }
  return out;
}
