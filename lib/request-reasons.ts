/** Почему администратор убрал свободную заявку в архив. */
export const ARCHIVE_REASONS = [
  ['overdue', 'истёк срок'],
  ['found_self', 'уже нашли'],
  ['changed_mind', 'передумали'],
  ['no_answer', 'не дозвонились'],
  ['spam', 'спам или проверка'],
  ['other', 'другое'],
] as const;

export type ArchiveReason = typeof ARCHIVE_REASONS[number][0];

export const ARCHIVE_LABEL: Record<string, string> = Object.fromEntries(ARCHIVE_REASONS);
