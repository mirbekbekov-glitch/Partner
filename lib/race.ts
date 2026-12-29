/**
 * ГОНКА НЕДЕЛИ: очки, места и чемпион. Без базы — файл берёт и тест.
 *
 * Очки, а не три отдельных списка: тот, кто закрыл сделку, и тот, кто всю
 * неделю на телефоне, должны стоять на одной шкале, иначе «кто впереди»
 * зависит от того, на какой список смотреть.
 *
 * Сделка весит как день на телефоне: за месяц их единицы, а звонков
 * десятки, и при малом весе сделка не двигала бы шкалу вовсе.
 */
export const POINTS = { deal: 30, taken: 2, made: 1 } as const;

export type Score = {
  id: string; name: string;
  /** Успешно закрытые: заявки, объекты «нами», сделки. */
  deals: number;
  /** Разные номера, чей входящий звонок принят. */
  taken: number;
  /** Разные номера, которым звонил сам. */
  made: number;
  /** Проведённые показы: записаны в карточке и отмечены сделанными. */
  shows: number;
  /** Все исходящие звонки, с повторами: план считает работу, а не людей. */
  out: number;
};

export type Runner = Score & {
  points: number;
  /** Сколько очков до того, кто строкой выше; 0 — впереди или вровень. */
  behind: number;
  place: number;
};

export const pointsOf = (s: Pick<Score, 'deals' | 'taken' | 'made'>): number =>
  s.deals * POINTS.deal + s.taken * POINTS.taken + s.made * POINTS.made;

/** Расставить по местам. При равных очках — у кого больше сделок. */
export function standings(scores: Score[]): Runner[] {
  const sorted = scores.map((s) => ({ ...s, points: pointsOf(s) }))
    .sort((a, b) => b.points - a.points || b.deals - a.deals
      || a.name.localeCompare(b.name, 'ru'));

  let place = 0;
  return sorted.map((s, i) => {
    const above = sorted[i - 1];
    // Равные очки и сделки — одно место: алфавит не повод для второго.
    if (!above || above.points !== s.points || above.deals !== s.deals) place = i + 1;
    return { ...s, place, behind: above ? above.points - s.points : 0 };
  });
}

/** Чемпионы: обычно один, при полном равенстве — все. Без очков — никто. */
export const champions = (runners: Runner[]): Runner[] =>
  runners.filter((r) => r.place === 1 && r.points > 0);

/** Кто первый в отдельном деле; при равенстве или нуле — никто. */
export function bestIn(runners: Runner[], what: 'deals' | 'taken' | 'made'): string | null {
  const top = Math.max(0, ...runners.map((r) => r[what]));
  const who = runners.filter((r) => r[what] === top);
  return top > 0 && who.length === 1 ? who[0].id : null;
}

/**
 * Кто горит: у кого больше всех звонков, принятых и сделанных вместе.
 *
 * Отдельно от первого места намеренно. Вперёд выводит сделка, и без
 * этого тот, кто всю неделю на телефоне, терял бы огонь из-за одного
 * чужого закрытия. При равенстве горит стоящий выше — костёр один.
 */
export function onFire(runners: Runner[]): string | null {
  const calls = (r: Runner) => r.taken + r.made;
  const top = Math.max(0, ...runners.map(calls));
  return top > 0 ? runners.find((r) => calls(r) === top)?.id ?? null : null;
}

/**
 * ПЛАН НА НЕДЕЛЮ, на каждого агента. Цифры назвал Мирбек 29.12.2026.
 *
 * Отдельно от очков: очки решают, кто впереди, а план — сделана ли
 * неделя. Можно быть первым и всё равно его не выполнить.
 */
export const PLAN = { shows: 18, deals: 1, out: 100 } as const;
export type PlanKey = keyof typeof PLAN;
export const PLAN_KEYS = Object.keys(PLAN) as PlanKey[];

/** С какой недели план спрашивается: за прошлые его никто не ставил. */
export const PLAN_SINCE = '2026-12-28';

type Done = Pick<Score, PlanKey>;

/** Чего ещё не хватает; пусто — план выполнен. */
export const planLeft = (s: Done): Array<{ what: PlanKey; left: number }> =>
  PLAN_KEYS.filter((k) => s[k] < PLAN[k]).map((what) => ({ what, left: PLAN[what] - s[what] }));

/**
 * Пора ли торопить: с четверга, в выходные — сильнее. День бишкекский.
 *
 * До четверга недобор — это просто середина недели, и горящий в
 * понедельник индикатор перестали бы замечать к среде.
 */
export function planAlarm(ref: Date): 'soon' | 'last' | null {
  const day = new Date(ref.getTime() + 6 * 3600_000).getUTCDay();
  if (day === 4 || day === 5) return 'soon';
  return day === 6 || day === 0 ? 'last' : null;
}

/**
 * Грустный значок: прошлая неделя без плана, и эта его ещё не выполнила.
 *
 * Снимается в ту минуту, когда план этой недели закрыт, а не в следующий
 * понедельник: исправился — значит исправился.
 */
export const planFailed = (last: Done, now: Done, lastFrom: string): boolean =>
  lastFrom >= PLAN_SINCE && planLeft(last).length > 0 && planLeft(now).length > 0;
