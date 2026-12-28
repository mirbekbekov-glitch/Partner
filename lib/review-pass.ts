/**
 * Пароль входа для проверяющих Meta: правила без базы и без Worker'а.
 *
 * Отдельным файлом, чтобы проверка (tests/check-review.mjs) запускалась
 * простым node, без привязок Cloudflare.
 */

/**
 * Короче пароля вход не откроется вовсе. Вход проверяющих открыт всему
 * интернету и без ограничения попыток; длинный случайный пароль — вся его
 * защита.
 */
export const MIN_REVIEW_PASSWORD = 20;

/** Пригоден ли пароль из настроек: задан и не короче минимума. */
export function reviewPasswordUsable(configured: string | undefined | null): configured is string {
  return typeof configured === 'string' && configured.trim().length >= MIN_REVIEW_PASSWORD;
}

/**
 * Сравнение за постоянное время: обычное === выходит на первом различии,
 * и по времени ответа пароль подбирается посимвольно.
 */
export function samePassword(given: string, configured: string): boolean {
  const a = given.trim();
  const b = configured.trim();
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Подписи вида сделки для англоязычной страницы проверяющих. */
export const DEAL_EN: Record<string, string> = {
  sale: 'Selling',
  buy: 'Wants to buy',
  rent_out: 'Offering for rent',
  rent_want: 'Looking to rent',
  unknown: 'Not a listing',
};
