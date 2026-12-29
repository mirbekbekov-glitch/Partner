import { areaText, budgetText, COMMERCIAL_LABEL, KIND_LABEL } from './request-labels';
import { CURRENCY } from './list-params';

/**
 * Заголовок карточки потребности.
 *
 * Из Битрикса приехали сотни заявок, где вместо слов клиента стоит
 * «+996 500 … - Входящий звонок»: так АТС назвала сделку. Крупным
 * заголовком это читалось как пожелание, а сказано в нём ровно ничего.
 *
 * И второе, важнее. Имя и телефон клиента закрыты инвариантом 4, а текст
 * заявки — нет: номер, попавший в текст, видел любой агент, которому сам
 * контакт не положен.
 */

/** Номер КР в любом виде: +996 500 565 333, 996500565333, 0500565333. */
const PHONE = /(?:\+?996[\s()-]*|(?<!\d)0)(?:\d[\s()-]*){8}\d(?!\d)/g;

/** Что остаётся от имени, данного телефонией, когда номер вычеркнут. */
const CALL = /^(?:(?:входящий|исходящий|пропущенный)\s+)?(?:звонок)?(?:\s+(?:от|с|на))?$/i;

const bare = (s: string) => s.replace(PHONE, ' ')
  .replace(/^[\s\-–—:,.]+|[\s\-–—:,.]+$/g, '').replace(/\s+/g, ' ');

/** Номер из текста — только тем, кому открыт сам контакт. */
export const maskPhones = (text: string): string =>
  text.replace(PHONE, (m) => `номер скрыт${/\s$/.test(m) ? ' ' : ''}`);

/** Слова клиента. Пусто, если в тексте только номер и «входящий звонок». */
export function clientWish(text: string, open: boolean): string {
  const t = text.trim();
  // Список отдаёт закрытый текст уже без номера: «номер скрыт - Входящий
  // звонок» — та же заглушка, что и с номером.
  if (CALL.test(bare(t.replace(/номер скрыт/g, ' ')))) return '';
  return open ? t : maskPhones(t);
}

/** «Мирлан 0500565333» → «Мирлан»: номер и так стоит на кнопке звонка. */
export function nameWithoutPhone(name: string): string {
  return bare(name) || name;
}

/**
 * Заголовок из условий, когда своих слов у заявки нет: «Офис · до 120 м² ·
 * офис курсов · Центр · до 200 000 сом». Дополнил условия — заголовок
 * сменился сам. Пусто, если не известно ничего.
 */
export function titleFromTerms(r: {
  kinds?: string[] | null; subkinds?: string[] | null; rooms?: number[] | null;
  area_min: number | null; area_max: number | null; activity?: string | null;
  zones?: string[] | null; budget_min: number | null; budget_max: number | null;
  budget_currency: string;
}): string {
  // «Офис» уже говорит, что помещение коммерческое.
  const what = r.subkinds?.length ? r.subkinds.map((k) => COMMERCIAL_LABEL[k] ?? k)
    : (r.kinds ?? []).map((k) => KIND_LABEL[k] ?? k);
  const line = [
    what.join(', '),
    r.rooms?.length ? `${r.rooms.join(', ')} комн.` : '',
    areaText(r.area_min, r.area_max),
    r.activity?.trim() ?? '',
    r.zones?.join(', ') ?? '',
    budgetText(r.budget_min, r.budget_max, CURRENCY[r.budget_currency] ?? r.budget_currency),
  ].filter(Boolean).join(' · ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/**
 * Чего не хватает подбору. Только четыре главных условия: по ним заявку
 * находят фильтр и подбор, а «под что» и «срок» бывают не нужны вовсе, и
 * напоминать о них было бы придиркой. Одно правило на карточку, доску и
 * список.
 */
export function missingTerms(r: {
  kinds?: string[] | null; zones?: string[] | null;
  area_min: number | null; area_max: number | null;
  budget_min: number | null; budget_max: number | null;
}): string[] {
  return [
    r.kinds?.length ? '' : 'тип',
    r.area_min != null || r.area_max != null ? '' : 'площадь',
    r.budget_min != null || r.budget_max != null ? '' : 'бюджет',
    r.zones?.length ? '' : 'район',
  ].filter(Boolean);
}

/** Строкой: ничего не известно — одной фразой, а не перечнем из четырёх. */
export function missingLine(r: Parameters<typeof missingTerms>[0]): string {
  const gaps = missingTerms(r);
  if (gaps.length === 0) return '';
  return gaps.length === 4 ? 'условия не записаны' : `не хватает: ${gaps.join(', ')}`;
}
