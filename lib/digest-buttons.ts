import type { Button } from './telegram-send';

/**
 * Кнопки сводок, разбор их данных и времени — в одном месте: кто рисует и
 * кто разбирает, обязаны понимать одну и ту же строку.
 */

/** Бишкек живёт в UTC+6 без перехода на летнее время. */
const TZ_MS = 6 * 60 * 60 * 1000;
const MINUTE = 60_000;

/** «14:30» по Бишкеку. */
export function clock(iso: string): string {
  return new Date(Date.parse(iso) + TZ_MS).toISOString().slice(11, 16);
}

/** Момент по бишкекскому дню и времени «14:30». */
export function momentOf(day: string, time: string): string {
  return new Date(`${day}T${time}:00+06:00`).toISOString();
}

export type DigestAction =
  | { kind: 'read' | 'seen' | 'refresh' | 'later' | 'other' | 'back'; day: string }
  | { kind: 'at'; day: string; time: string };

export function digestAction(data: string): DigestAction | null {
  const at = /^digest:at:(\d{4}-\d{2}-\d{2}):([01]\d|2[0-3])([0-5]\d)$/.exec(data);
  if (at) return { kind: 'at', day: at[1], time: `${at[2]}:${at[3]}` };

  const m = /^(digest:(?:read|seen|later|other|back)|team:refresh):(\d{4}-\d{2}-\d{2})$/.exec(data);
  if (!m) return null;
  return {
    kind: m[1].split(':')[1] as 'read' | 'seen' | 'refresh' | 'later' | 'other' | 'back',
    day: m[2],
  };
}

export const teamButton = (day: string): Button =>
  ({ text: '🔄 Обновить', data: `team:refresh:${day}` });

/** Под сводкой агента. Нажатое меняет подпись: видно, что бот услышал. */
export function digestButtons(
  day: string, marks: { read_at?: string | null; remind_at?: string | null } = {},
): Button[][] {
  return [
    [marks.read_at
      ? { text: `Прочитано в ${clock(marks.read_at)}`, data: `digest:seen:${day}` }
      : { text: '✅ Прочитал, беру в работу', data: `digest:read:${day}` }],
    [{
      text: marks.remind_at ? `⏰ Напомню в ${clock(marks.remind_at)}` : '⏰ Напомнить позже',
      data: `digest:later:${day}`,
    }],
  ];
}

/** Готовые времена: через час и опорные часы дня, что ещё впереди. */
export function laterButtons(day: string, now: Date): Button[][] {
  const quarter = 15 * MINUTE;
  const soon = new Date(Math.ceil((now.getTime() + 60 * MINUTE) / quarter) * quarter).toISOString();
  const times = [soon, ...['12:00', '14:00', '16:00', '18:00'].map((t) => momentOf(day, t))]
    .filter((t) => t >= soon && t < momentOf(day, '23:59'));
  const unique = [...new Set(times)].sort().slice(0, 4);

  const pick = unique.map((t) => ({
    text: clock(t), data: `digest:at:${day}:${clock(t).replace(':', '')}`,
  }));
  return [
    ...(pick.length > 0 ? [pick] : []),
    [
      { text: '✏️ Другое время', data: `digest:other:${day}` },
      { text: '← Назад', data: `digest:back:${day}` },
    ],
  ];
}

/**
 * Вопрос «во сколько».
 *
 * День стоит в самом тексте и возвращается к боту в reply_to_message:
 * помнить, кто на чём остановился, в базе не нужно — тот же приём, что у
 * ответа поддержки.
 */
export const askTime = (day: string): string =>
  `Во сколько напомнить сегодня? Ответьте на это сообщение, например: 14:30\n(сводка за ${day})`;

export function askedDay(text: string): string | null {
  return /^(?:[^\n]*\n)?Во сколько напомнить сегодня\?[^]*\(сводка за (\d{4}-\d{2}-\d{2})\)$/.exec(text)?.[1] ?? null;
}

/**
 * Время, которое написал человек: «14:30», «14.30», «в 14», «1430»,
 * «через 2 часа», «через 40 минут».
 *
 * null — не разобрали. Угадывать нельзя: напоминание не вовремя хуже
 * переспроса.
 */
export function parseTime(text: string, day: string, now: Date): string | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, ' ');

  const after = /^через (?:(\d{1,3}) ?)?(ч|час|часа|часов|м|мин|минут|минуты|минуту|полчаса)\.?$/.exec(t);
  if (after) {
    if (after[2] === 'полчаса') {
      return after[1] ? null : new Date(now.getTime() + 30 * MINUTE).toISOString();
    }
    const n = after[1] ? Number(after[1]) : 1;
    if (n === 0) return null;
    return new Date(now.getTime() + n * (after[2].startsWith('ч') ? 60 : 1) * MINUTE).toISOString();
  }

  const at = /^(?:в |к )?(\d{1,2})(?:[:.\- ]?(\d{2}))?(?: ?(?:ч|час|часа|часов))?\.?$/.exec(t);
  if (!at) return null;
  const h = Number(at[1]);
  const m = at[2] ? Number(at[2]) : 0;
  if (h > 23 || m > 59) return null;
  return momentOf(day, `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
}

/** Почему это время не годится; null — годится. */
export function timeProblem(at: string, day: string, now: Date): string | null {
  if (new Date(now.getTime() + TZ_MS).toISOString().slice(0, 10) !== day) {
    return 'Эта сводка за прошлый день. Новая придёт утром.';
  }
  if (at <= now.toISOString()) return 'Это время уже прошло. Напишите время попозже.';
  if (at > momentOf(day, '23:59')) return 'Напомнить могу только сегодня: утром придёт новая сводка.';
  return null;
}
