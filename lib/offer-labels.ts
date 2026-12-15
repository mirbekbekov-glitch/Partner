/**
 * Как называется исход предложения собственника.
 *
 * Отдельно от исходов заявки, потому что это другая сторона сделки и
 * слова у неё другие: клиент «нашёл сам», а собственник «сдал сам».
 */
export const OFFER_OUTCOME_RU: Record<string, string> = {
  won: 'сдали через нас',
  lost: 'не сдали',
  self_found: 'собственник сдал сам',
  refused: 'отказ от сотрудничества',
  open: 'в работе',
};

/** То же для продажи: «сдали» о проданной квартире звучит неверно. */
export const OFFER_OUTCOME_SALE_RU: Record<string, string> = {
  ...OFFER_OUTCOME_RU,
  won: 'продали через нас',
  lost: 'не продали',
  self_found: 'собственник продал сам',
};

export function offerOutcomeTitle(outcome: string, deal: 'rent' | 'sale'): string {
  const table = deal === 'sale' ? OFFER_OUTCOME_SALE_RU : OFFER_OUTCOME_RU;
  return table[outcome] ?? outcome;
}

/**
 * Тон метки.
 *
 * Отказ НЕ серый. Серое читается как «забудь», а по этим собственникам
 * надо перезвонить — это и есть смысл их хранения.
 */
export function offerOutcomeTone(outcome: string): 'ok' | 'warn' | 'info' | 'muted' {
  if (outcome === 'won') return 'ok';
  if (outcome === 'refused') return 'warn';
  if (outcome === 'open') return 'info';
  return 'muted';
}
