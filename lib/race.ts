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
