/**
 * Откуда клиент о нас узнал. Список назвал Мирбек 29.12.2026.
 *
 * Не путать с contacts.source: там записано, каким путём запись попала в
 * базу. Код, а не слово: «лалафо», «Lalafo» и «lalafo.kg» в отборе стали бы
 * тремя источниками.
 */
export const LEAD_SOURCES: Array<[code: string, title: string]> = [
  ['lalafo', 'Lalafo'],
  ['house', 'House.kg'],
  ['instagram', 'Instagram'],
  ['threads', 'Threads'],
  ['telegram', 'Telegram'],
  ['site', 'Сайт Liberterra'],
  ['word', 'Сарафанка'],
  ['colleague', 'Коллеги'],
  ['ololo', 'ololo'],
  ['sign', 'Вывеска на объекте'],
  ['repeat', 'Уже был нашим клиентом'],
];

const TITLE = new Map(LEAD_SOURCES);
export const isLeadCode = (v: string | null | undefined): boolean => Boolean(v && TITLE.has(v));

/** Что показать: подпись кода либо слова агента. */
export const leadSourceTitle = (v: string | null | undefined): string => (v ? TITLE.get(v) ?? v : '');

/** К записи: код, своё слово или пусто. Набранное руками «Lalafo» — тот же код. */
export function cleanLeadSource(v: string | null | undefined): string | null {
  const text = (v ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!text) return null;
  const same = LEAD_SOURCES.find(([code, title]) =>
    [code, title.toLowerCase()].includes(text.toLowerCase()));
  return same ? same[0] : text;
}
