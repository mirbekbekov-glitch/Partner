/**
 * Сцепка сделок Битрикса с нашими заявками.
 *
 * Перенос в декабре 2026 взял из Битрикса сделки и контакты и НЕ взял
 * ленту: ни комментариев, ни дел. Чтобы её забрать, нужно знать, какой
 * сделке отвечает какая заявка, — а идентификатор сделки при переносе не
 * сохранили. Восстанавливаем его по тому, что сохранили: в тексте каждой
 * заявки лежит заголовок сделки и строка «заведена дд.мм.гггг».
 *
 * Правило сцепки намеренно строгое: пара засчитывается, только если по
 * ключу ровно одна сделка и ровно одна заявка. Два одинаковых заголовка
 * в один день — отказ, а не выбор наугад: чужой комментарий в чужой
 * заявке хуже, чем отсутствующий.
 *
 * Модуль без обращений к базе и к сети: сцепка — то, что проверяется
 * тестами и читается глазами.
 */

/** Заявка в том виде, в каком её знает сцепка. */
export type MatchRequirement = {
  id: string;
  requirements_text: string | null;
  origin_at: string | null;
};

/** Сделка Битрикса в том же виде. */
export type MatchDeal = {
  ID: string;
  TITLE: string | null;
  DATE_CREATE: string | null;
};

/**
 * Заголовок сделки из текста заявки.
 *
 * При переносе текст собран так: заголовок сделки, пустая строка, затем
 * абзац «Из Битрикс24: воронка …». Берём всё до этого абзаца.
 */
export function titleOfRequirement(text: string | null): string | null {
  if (!text) return null;
  const cut = text.indexOf('Из Битрикс24');
  const head = (cut === -1 ? text : text.slice(0, cut)).trim();
  return head || null;
}

/**
 * Заголовок в сравнимом виде.
 *
 * Регистр, «ё», неразрывные пробелы и сдвоенные пробелы в Битриксе
 * встречаются как попало и смысла не несут. Хвостовая пунктуация — тоже:
 * «Торговля,» и «Торговля» это одна сделка.
 */
export function normTitle(title: string | null): string | null {
  if (!title) return null;
  const flat = title
    .replace(/ /g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[\s.,;:!—–-]+$/u, '');
  return flat || null;
}

/** Дата из DATE_CREATE Битрикса: только день, в часовом поясе портала. */
export function dayOfBitrix(dateCreate: string | null): string | null {
  if (!dateCreate) return null;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(dateCreate.trim());
  return m ? m[1] : null;
}

/** Ключ сцепки. null, если одной из половин нет: без неё сцеплять нечем. */
export function matchKey(title: string | null, day: string | null): string | null {
  const t = normTitle(title);
  if (!t || !day) return null;
  return `${day}\u0000${t}`;
}

export type Pairing = {
  /** Сцеплено однозначно. */
  pairs: { dealId: string; requirementId: string }[];
  /** Ключ есть с обеих сторон, но не один к одному. */
  ambiguous: { key: string; deals: number; requirements: number }[];
  /** Сделок, которым не нашлось заявки. */
  dealsAlone: number;
  /** Заявок, которым не нашлось сделки. */
  requirementsAlone: number;
  /** Строк, у которых не собрался ключ. */
  keyless: { deals: number; requirements: number };
};

function group<T>(rows: T[], key: (row: T) => string | null) {
  const map = new Map<string, T[]>();
  let keyless = 0;
  for (const row of rows) {
    const k = key(row);
    if (!k) { keyless += 1; continue; }
    const list = map.get(k);
    if (list) list.push(row); else map.set(k, [row]);
  }
  return { map, keyless };
}

/** Сцепить по заголовку и дню заведения. */
export function pairDeals(deals: MatchDeal[], reqs: MatchRequirement[]): Pairing {
  const d = group(deals, (x) => matchKey(x.TITLE, dayOfBitrix(x.DATE_CREATE)));
  const r = group(reqs, (x) => matchKey(titleOfRequirement(x.requirements_text), x.origin_at));

  const pairs: Pairing['pairs'] = [];
  const ambiguous: Pairing['ambiguous'] = [];
  let dealsAlone = 0;

  for (const [key, group] of d.map) {
    const mine = r.map.get(key);
    if (!mine) { dealsAlone += group.length; continue; }
    if (group.length === 1 && mine.length === 1) {
      pairs.push({ dealId: group[0].ID, requirementId: mine[0].id });
      continue;
    }
    ambiguous.push({ key, deals: group.length, requirements: mine.length });
  }

  let requirementsAlone = 0;
  for (const [key, group] of r.map) if (!d.map.has(key)) requirementsAlone += group.length;

  return {
    pairs,
    ambiguous,
    dealsAlone,
    requirementsAlone,
    keyless: { deals: d.keyless, requirements: r.keyless },
  };
}

/* ──────────────────── Кто написал ────────────────────
 *
 * Сотрудник Битрикса и наш агент — часто один человек, записанный
 * по-разному: у нас «Жумакадыров Дастан Русланович», в портале
 * «Жумакадыров Дастан». Сравнение слово в слово таких не сводит, и
 * первый прогон переноса объявил чужими 106 комментариев из 120 —
 * среди них написанные нашими же агентами.
 *
 * Правило: один человек, если набор слов одного имени целиком входит в
 * набор слов другого и общих слов не меньше двух. Отчество лишним не
 * мешает, а одной общей фамилии для признания мало.
 *
 * Разное НАПИСАНИЕ имени (Нурлан и Нурзлан) правило не сводит, и это
 * намеренно: догадка о том, что это один человек, стоила бы чужой
 * подписи под чужими словами. Такие выводятся в отчёте прогона, и
 * свести их — решение человека; оно хранится в agent_aliases и здесь
 * имеет преимущество перед любым правилом.
 */

/** Слова имени: порядок не важен, регистр и «ё» тоже. */
export function nameWords(name: string): string[] {
  return name.toLowerCase().replace(/ё/g, 'е').split(/\s+/).filter(Boolean);
}

/** Имя одной строкой для поиска по решениям человека: слова по алфавиту. */
export function nameKey(name: string): string {
  return nameWords(name).sort().join(' ');
}

export type NamedAgent = { id: string; full_name: string };

/**
 * Наш агент по имени из Битрикса. null — если не нашли или нашли
 * нескольких: при двух кандидатах подпись была бы монеткой.
 */
export function matchPerson(
  name: string | null,
  agents: NamedAgent[],
  aliases?: Map<string, AliasDecision>,
): string | null {
  if (!name) return null;

  // Решение человека старше любого правила.
  const decided = aliases?.get(nameKey(name));
  if (decided) return decided.agentId;

  const theirs = new Set(nameWords(name));
  if (theirs.size === 0) return null;

  const hits: string[] = [];
  for (const agent of agents) {
    const ours = new Set(nameWords(agent.full_name));
    if (ours.size === 0) continue;

    const common = [...theirs].filter((w) => ours.has(w)).length;
    if (common < 2) continue;
    if (common === theirs.size || common === ours.size) hits.push(agent.id);
  }

  return hits.length === 1 ? hits[0] : null;
}

/* ──────────── Сторона предложения: сцепка по телефону ────────────
 *
 * Сделки воронок «Сдать в аренду» и «Продажа» — это не заявки клиентов,
 * а предложения собственников. Заявок им не отвечает, и сцепка по
 * заголовку возвращает ноль: при переносе из таких сделок получились
 * СОБСТВЕННИКИ, склеенные по телефону.
 *
 * Поэтому и сцепка здесь по телефону, а не по тексту. Ключ крепче:
 * заголовок пишется руками и повторяется, номер — нет. Зато один
 * собственник держит несколько сделок, и его карточка собирает
 * комментарии по всем — поэтому заголовок сделки идёт в начало записи,
 * иначе непонятно, о какой квартире речь.
 */

export type PhoneDeal = { ID: string; TITLE: string | null; CONTACT_ID: string | null };

export type PhonePairing = {
  pairs: { dealId: string; contactId: string; title: string | null }[];
  /** У сделки в Битриксе не привязан контакт. */
  noContact: number;
  /** Контакт есть, телефона у него нет. */
  noPhone: number;
  /** Телефон есть, но такого собственника у нас нет. */
  unknownPhone: number;
  /** На номере у нас несколько контактов: кому класть — непонятно. */
  ambiguous: number;
};

/**
 * Сцепить сделки предложения с нашими собственниками по телефону.
 *
 * Несколько наших контактов на одном номере — отказ, а не выбор
 * наугад: цена ошибки та же, что и на стороне спроса.
 */
export function pairByPhone(
  deals: PhoneDeal[],
  phoneOfContact: Map<string, string>,
  oursByPhone: Map<string, string[]>,
): PhonePairing {
  const out: PhonePairing = {
    pairs: [], noContact: 0, noPhone: 0, unknownPhone: 0, ambiguous: 0,
  };

  for (const deal of deals) {
    if (!deal.CONTACT_ID) { out.noContact += 1; continue; }

    const phone = phoneOfContact.get(String(deal.CONTACT_ID));
    if (!phone) { out.noPhone += 1; continue; }

    const ours = oursByPhone.get(phone);
    if (!ours || ours.length === 0) { out.unknownPhone += 1; continue; }
    if (ours.length > 1) { out.ambiguous += 1; continue; }

    out.pairs.push({ dealId: deal.ID, contactId: ours[0], title: deal.TITLE });
  }

  return out;
}

/**
 * Запись в карточке собственника начинается с объекта.
 *
 * Карточка собирает комментарии по всем его сделкам, и без заголовка
 * «договорились на 15 числа» не сказало бы, о какой квартире речь.
 */
export function withTitle(title: string | null, body: string): string {
  const head = (title ?? '').trim();
  return head ? `«${head}»\n\n${body}` : body;
}

/**
 * Решение о чужом имени, принятое человеком.
 *
 *   same_person — тот же человек под другим написанием.
 *   handover    — такого человека у нас нет, его записи ведёт агент.
 */
export type AliasDecision = {
  agentId: string;
  kind: 'same_person' | 'handover';
  /** Оставлять ли подпись настоящего автора. Решается отдельно от рода. */
  signed: boolean;
};

export type Author = {
  /** Кому достаётся запись. null — не нашли никого. */
  agentId: string | null;
  /** Оставить ли подпись настоящего автора в тексте. */
  signed: boolean;
};

/**
 * Кому достаётся запись и надо ли подписывать её настоящим автором.
 *
 * Подпись — не украшение, а единственное место, где правда об авторстве
 * переживает перенос. Поле автора отвечает на вопрос «чья это работа
 * сейчас», и когда записи ушедшего сотрудника передают агенту, эти два
 * ответа расходятся: вести будет один, написал другой. Тогда подпись
 * остаётся.
 *
 * Совпали человек с человеком — подписывать нечего: поле автора и так
 * говорит правду.
 */
export function resolveAuthor(
  name: string | null,
  agents: NamedAgent[],
  aliases?: Map<string, AliasDecision>,
): Author {
  const decided = name ? aliases?.get(nameKey(name)) : undefined;
  if (decided) return { agentId: decided.agentId, signed: decided.signed };

  const byRule = matchPerson(name, agents, aliases);
  return byRule ? { agentId: byRule, signed: false } : { agentId: null, signed: true };
}
