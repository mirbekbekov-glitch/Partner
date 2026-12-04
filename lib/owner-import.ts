/**
 * Разбор выгрузки Битрикса в справочник собственников.
 *
 * Отдельным модулем без обращений к базе: правила разбора — то, что
 * стоит проверять тестами и читать глазами, а не выискивать посреди
 * записи в базу.
 */
import { normalizePhone } from './db/normalize';

export type RawDeal = { id: string; title: string; contactId: string | null };
export type RawContact = { id: string; name: string; phone: string };

export type OwnerDraft = {
  /** Ключ дедупликации: нормализованный телефон либо имя в нижнем регистре. */
  key: string;
  name: string;
  phone: string;
  titles: string[];
};

export type ParseReport = {
  owners: OwnerDraft[];
  skippedInternal: number;
  skippedUnidentified: number;
  skippedNoContact: number;
};

/**
 * Имена, за которыми нет человека.
 *
 * Битрикс заводит контакт на каждый звонок, и в базе лежат «Автоконтакт
 * 0555…», «Без имени» и строки из одного номера. Телефон у таких обычно
 * есть, и тогда это настоящая личность с неизвестным именем — она
 * проходит дальше под именем «Собственник 0555 …». Без телефона
 * опознавать нечего.
 */
const NO_NAME = /^(без имени|нет имени|не представилась|отказник|гость)$/i;
const AUTO_NAME = /^(автоконтакт|сделка #|рабочий контакт|справочная)/i;
const DIGITS_ONLY = /^\+?[\d\s()+-]{5,}$/;

export function namelessContact(name: string): boolean {
  const text = name.trim();
  return !text || NO_NAME.test(text) || AUTO_NAME.test(text) || DIGITS_ONLY.test(text);
}

/**
 * Площади самой компании, а не собственников.
 *
 * В воронке «Сдать в аренду» лежат и коворкинги ololo, и БЦ Victory,
 * которым компания управляет сама. Контакт там — арендатор или
 * внутренний куратор, и в справочнике собственников ему не место: он
 * сказал бы неправду о том, чей это объект.
 */
const INTERNAL = /ololo|victory|виктори|эол\b|экштейн/i;

export function internalSpace(title: string): boolean {
  return INTERNAL.test(title);
}

/** Имя для контакта, у которого в Битриксе его не было. */
export function phoneName(phone: string): string {
  const tail = phone.slice(-9);
  return `Собственник 0${tail.slice(0, 3)} ${tail.slice(3, 6)} ${tail.slice(6)}`.trim();
}

/**
 * Сделки + контакты → список собственников.
 *
 * Ключ — нормализованный телефон: один человек заводится в Битриксе
 * многократно, и склеить его можно только по номеру. Без номера ключом
 * служит имя, но только если оно настоящее.
 *
 * Внутренним считается собственник, у которого больше половины объектов
 * — площади компании. Не «хотя бы один»: собственник, снявший у нас
 * офис, остаётся собственником своей квартиры.
 */
export function parseOwners(
  deals: RawDeal[],
  contacts: Map<string, RawContact>,
  titleLimit = 40,
): ParseReport {
  const drafts = new Map<string, OwnerDraft & { internal: number }>();
  // Контакт есть, но опознать его нечем — это НЕ то же самое, что сделка
  // без контакта вовсе. Считаем раздельно: первое чинится в Битриксе
  // дозаполнением, второе — привязкой контакта к сделке.
  const unidentified = new Set<string>();
  let skippedNoContact = 0;

  for (const deal of deals) {
    const contact = deal.contactId ? contacts.get(deal.contactId) : undefined;
    if (!contact) { skippedNoContact++; continue; }

    const phone = normalizePhone(contact.phone);
    const named = !namelessContact(contact.name);
    if (!phone && !named) { unidentified.add(contact.id); continue; }

    const key = phone || `name:${contact.name.trim().toLowerCase()}`;
    let draft = drafts.get(key);
    if (!draft) {
      draft = { key, name: '', phone, titles: [], internal: 0 };
      drafts.set(key, draft);
    }
    if (named && !draft.name) draft.name = contact.name.trim();

    const title = deal.title.trim();
    if (title) {
      if (internalSpace(title)) draft.internal++;
      if (draft.titles.length < titleLimit && !draft.titles.includes(title)) {
        draft.titles.push(title);
      }
    }
  }

  const owners: OwnerDraft[] = [];
  let skippedInternal = 0;
  let skippedUnidentified = unidentified.size;

  for (const draft of drafts.values()) {
    if (draft.titles.length && draft.internal * 2 > draft.titles.length) {
      skippedInternal++;
      continue;
    }
    const name = draft.name || (draft.phone ? phoneName(draft.phone) : '');
    if (!name) { skippedUnidentified++; continue; }
    owners.push({ key: draft.key, name, phone: draft.phone, titles: draft.titles });
  }

  return { owners, skippedInternal, skippedUnidentified, skippedNoContact };
}

/** Заметка в карточке: за что этот собственник отвечает. */
export function ownerNote(titles: string[]): string {
  if (!titles.length) return 'Перенесено из Битрикс24. Объекты не указаны.';
  return [
    'Объекты из Битрикс24 на момент переноса:',
    ...titles.map((t) => `• ${t}`),
  ].join('\n');
}
