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

/**
 * Причина, если она что-то добавляет к исходу.
 *
 * На экране под каждым отказом стояло «ОТКАЗ ОТ СОТРУДНИЧЕСТВА» — ровно
 * то же самое, что уже написано в метке рядом, только капсом. Строка
 * повторяла сама себя и съедала место, на котором читается адрес.
 *
 * Причина несёт смысл РОВНО У ОДНОГО ИСХОДА — у провала. «СЛИШКОМ
 * ДОРОГО», «ВЫБРАЛИ ДРУГИХ», «ПРОПАЛА ПОТРЕБНОСТЬ» и «БЕЗ ПРИЧИНЫ» —
 * это четыре разных разговора и четыре разных повода перезвонить. У
 * остальных исходов причина лишь пересказывает название: «УСПЕШНАЯ
 * СДЕЛКА» под меткой «сдали через нас» не сообщает ничего.
 */
export function offerReason(outcome: string, reason: string | null): string | null {
  return outcome === 'lost' ? reason : null;
}
