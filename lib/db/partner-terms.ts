import { Invalid } from './errors';

/**
 * Процент партнёра из формы: от 0 до 100, дробный — или пусто.
 *
 * Дробный обязателен: 0,5 % при продаже — обычное условие, и в целых
 * процентах его не записать.
 *
 * Ноль разрешён и означает именно ноль: «клиентов ищу сам, делиться не
 * готов». Это честный ответ, и прятать его нельзя — иначе агент напишет
 * «1» и партнёр потратит время на звонок впустую.
 */
function rateValue(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new Invalid('Комиссия партнёру — процент от 0 до 100');
  }
  // Сотые доли процента рынку не нужны, а в базе дают длинный хвост.
  return Math.round(value * 10) / 10;
}

/**
 * Условие партнёру целиком: процент ИЛИ сумма.
 *
 * Сумма больше цены — почти всегда лишний ноль, и отказать лучше здесь:
 * иначе ошибку увидит партнёр на витрине.
 *
 * Отдельным файлом, потому что договор заводят в двух местах — вместе с
 * объектом и отдельно от него, — а правило одно.
 */
export function partnerTerms(
  rate: number | null | undefined,
  feeMinor: number | null | undefined,
  priceMinor: number,
): { rate: number | null; fee: number | null } {
  if (feeMinor === null || feeMinor === undefined) {
    return { rate: rateValue(rate), fee: null };
  }
  if (!Number.isInteger(feeMinor) || feeMinor < 0) {
    throw new Invalid('Сумма партнёру — число, например 500');
  }
  if (feeMinor > priceMinor) throw new Invalid('Сумма партнёру больше цены объекта');
  return { rate: null, fee: feeMinor };
}
