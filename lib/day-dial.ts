/**
 * КРУГ СУТОК: в какие часы звонят и когда не берут трубку.
 *
 * За один день у агентства бывает три звонка — рисовать нечего. За месяц
 * их сотни, и по часам они ложатся в форму: видно, когда телефон горячий
 * и в какие часы звонки пропадают. Поэтому круг складывает весь выбранный
 * период, а не последние сутки.
 *
 * Полчаса на деление, а не час: у границ рабочего дня час смешивает
 * «ещё не пришли» с «уже работаем».
 *
 * Без зависимостей — файл берут и слой данных, и тест.
 */
export const SLOTS = 48;

/** Бишкек живёт в UTC+6 без перехода на летнее время. */
const TZ_MS = 6 * 60 * 60 * 1000;

export type DialCall = { started_at: string; direction: string; answered: number };

export type Dial = {
  /** Входящие, на которые ответили, по получасам. */
  taken: number[];
  /** Входящие без ответа. */
  missed: number[];
  /** Исходящие. */
  out: number[];
  totalIn: number;
  totalMissed: number;
  totalOut: number;
  /** Час с наибольшим числом неотвеченных; null — таких мало, вывода нет. */
  worst: { hour: number; missed: number; of: number } | null;
};

/** Меньше трёх пропущенных за час — случайность, а не привычка. */
const WORST_MIN = 3;

export function dayDial(calls: DialCall[]): Dial {
  const zero = () => Array.from({ length: SLOTS }, () => 0);
  const d: Dial = {
    taken: zero(), missed: zero(), out: zero(),
    totalIn: 0, totalMissed: 0, totalOut: 0, worst: null,
  };

  for (const c of calls) {
    const at = Date.parse(c.started_at);
    if (!Number.isFinite(at)) continue;
    const local = new Date(at + TZ_MS);
    const slot = local.getUTCHours() * 2 + (local.getUTCMinutes() >= 30 ? 1 : 0);
    // Направление бывает «неизвестно» — такой звонок не выдаём ни за
    // входящий, ни за исходящий.
    if (c.direction === 'in') {
      d.totalIn += 1;
      if (c.answered === 1) d.taken[slot] += 1;
      else { d.missed[slot] += 1; d.totalMissed += 1; }
    } else if (c.direction === 'out') {
      d.out[slot] += 1;
      d.totalOut += 1;
    }
  }

  for (let hour = 0; hour < 24; hour++) {
    const missed = d.missed[hour * 2] + d.missed[hour * 2 + 1];
    const of = missed + d.taken[hour * 2] + d.taken[hour * 2 + 1];
    if (missed >= WORST_MIN && missed > (d.worst?.missed ?? 0)) d.worst = { hour, missed, of };
  }
  return d;
}
