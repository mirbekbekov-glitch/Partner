/**
 * Состояние публикации по-русски.
 *
 * Отдельным модулем, а не в странице списка: карточка объекта показывала
 * сырое значение из базы — «published» вместо «опубликован». Внутреннее
 * слово на экране агента это не мелочь: оно выдаёт, что показывают не
 * продукт, а таблицу.
 */
export const STATE_RU: Record<string, string> = {
  draft: 'черновик',
  published: 'опубликован',
  withdrawn: 'снят',
};

/**
 * Почему объект снят с рынка.
 *
 * Состояние у снятого объекта одно — «withdrawn», — но причин несколько,
 * и они не равнозначны. У аренды снятие это пауза: объект вернётся, когда
 * снова освободится. У продажи это исход: продали мы, продал сам
 * собственник, или он передумал продавать. По первому работа
 * продолжается, по остальным закончена, и список обязан их различать.
 *
 * Набор держит код, а не CHECK в базе: причины — продуктовая вещь, они
 * ещё будут расти, а CHECK под правилом «только add column» потом не
 * изменить. mandate_ended ставит не агент кнопкой, а расторжение мандата:
 * без договора объект в каталоге быть не может и снимается сам.
 */
export const WITHDRAW_REASONS = [
  'paused',
  'sold_by_us',
  'sold_by_owner',
  'taken_off',
  'mandate_ended',
] as const;

export type WithdrawReason = (typeof WITHDRAW_REASONS)[number];

export function isWithdrawReason(v: unknown): v is WithdrawReason {
  return typeof v === 'string' && (WITHDRAW_REASONS as readonly string[]).includes(v);
}

/** Причина снятия по-русски — короткой припиской к «снят». */
export const WITHDRAW_REASON_RU: Record<WithdrawReason, string> = {
  paused: 'пауза',
  sold_by_us: 'продано нами',
  sold_by_owner: 'продано собственником',
  taken_off: 'снято собственником',
  mandate_ended: 'расторгнут мандат',
};

/** «снят · пауза» или просто «снят», если причина не записана. */
export function stateLabel(
  state: string,
  reason?: string | null,
): string {
  const base = STATE_RU[state] ?? state;
  if (state !== 'withdrawn' || !reason) return base;
  const tail = isWithdrawReason(reason) ? WITHDRAW_REASON_RU[reason] : null;
  return tail ? `${base} · ${tail}` : base;
}
