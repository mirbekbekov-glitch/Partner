import type { Button } from './telegram-send';

/**
 * Кнопки сводок и разбор их данных — в одном месте: кто рисует и кто
 * разбирает, обязаны понимать одну и ту же строку.
 */
export const digestButton = (day: string): Button =>
  ({ text: '✅ Прочитал, беру в работу', data: `digest:read:${day}` });

export const teamButton = (day: string): Button =>
  ({ text: '🔄 Обновить', data: `team:refresh:${day}` });

export function digestAction(
  data: string,
): { kind: 'read' | 'refresh' | 'seen'; day: string } | null {
  const m = /^(digest:read|digest:seen|team:refresh):(\d{4}-\d{2}-\d{2})$/.exec(data);
  if (!m) return null;
  return {
    kind: m[1] === 'digest:read' ? 'read' : m[1] === 'digest:seen' ? 'seen' : 'refresh',
    day: m[2],
  };
}

/** Вместо «Прочитал» после нажатия: видно, что отметка принята. */
export const seenButton = (day: string, time: string): Button =>
  ({ text: `Отмечено в ${time}`, data: `digest:seen:${day}` });
