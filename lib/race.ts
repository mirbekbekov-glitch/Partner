/**
 * ГОНКА НЕДЕЛИ: очки, места и чемпион. Без базы — файл берёт и тест.
 *
 * Впереди тот, кто дальше прошёл по плану недели (PLAN ниже). Очки решают,
 * когда по плану вровень: в них есть и принятые звонки, которых в плане нет.
 *
 * Сделка весит как день на телефоне: за месяц их единицы, а звонков
 * десятки, и при малом весе сделка не двигала бы шкалу вовсе.
 */
export const POINTS = { deal: 30, taken: 2, made: 1 } as const;

/**
 * ПЛАН НА НЕДЕЛЮ, на каждого агента. Цифры назвал Мирбек 29.12.2026.
 *
 * План и есть дорожка: показы, сделка и звонки весят поровну, финиш —
 * когда закрыто всё. Очки остались для тех, кто идёт вровень.
 */
export const PLAN = { shows: 18, deals: 1, out: 100 } as const;
export type PlanKey = keyof typeof PLAN;
export const PLAN_KEYS = Object.keys(PLAN) as PlanKey[];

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
  /** Сколько плана сделано, 0…1. Единица — только когда закрыто всё. */
  progress: number;
  /** На сколько отстаёт от того, кто строкой выше, долей плана. */
  behind: number;
  place: number;
};

export const pointsOf = (s: Pick<Score, 'deals' | 'taken' | 'made'>): number =>
  s.deals * POINTS.deal + s.taken * POINTS.taken + s.made * POINTS.made;

/**
 * Где на дорожке: среднее по трём частям плана, каждая не больше целой.
 *
 * Раньше место считалось от ведущего, и он стоял у финиша с четырьмя
 * звонками из ста. Финиш — это план, а не «лучше остальных»: перебор
 * звонков не заменяет ни показов, ни сделки.
 */
export const progressOf = (s: Pick<Score, PlanKey>): number =>
  PLAN_KEYS.reduce((sum, k) => sum + Math.min(1, s[k] / PLAN[k]), 0) / PLAN_KEYS.length;

/** Проценты вниз: 99,7% — ещё не финиш, и сотней их показывать нельзя. */
export const percent = (share: number): number => Math.floor(share * 100 + 1e-9);

/** С какой недели бегут по плану. До неё впереди был тот, у кого больше очков. */
const TRACK_SINCE = '2026-12-28';
export const runsByPlan = (from: string): boolean => from >= TRACK_SINCE;

/**
 * Расставить по местам: кто дальше по плану; вровень — у кого больше очков.
 *
 * byPlan = false — для недель до плана: чемпион, уже объявленный по очкам,
 * не должен смениться от того, что правила стали другими.
 */
export function standings(scores: Score[], byPlan = true): Runner[] {
  const sorted = scores
    .map((s) => ({ ...s, points: pointsOf(s), progress: byPlan ? progressOf(s) : 0 }))
    .sort((a, b) => b.progress - a.progress || b.points - a.points || b.deals - a.deals
      || a.name.localeCompare(b.name, 'ru'));

  let place = 0;
  return sorted.map((s, i) => {
    const above = sorted[i - 1];
    // Всё поровну — одно место: алфавит не повод для второго.
    if (!above || above.progress !== s.progress || above.points !== s.points
      || above.deals !== s.deals) place = i + 1;
    return { ...s, place, behind: above ? above.progress - s.progress : 0 };
  });
}

/** Чемпионы: обычно один, при полном равенстве — все. Ничего не сделал — никто. */
export const champions = (runners: Runner[]): Runner[] =>
  runners.filter((r) => r.place === 1 && (r.points > 0 || r.progress > 0));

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
