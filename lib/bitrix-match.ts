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
