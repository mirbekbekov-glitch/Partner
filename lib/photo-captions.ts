/**
 * Подписи к снимкам из колонки — картой «адрес снимка → текст».
 *
 * Общий разбор для витрины и кабинета: две копии разошлись бы, и
 * подпись, видимая агенту, однажды перестала бы совпадать с той, что
 * видит посетитель.
 *
 * Испорченное значение не роняет страницу: подпись необязательна, а
 * адрес, цена и фотографии важнее её.
 */
export function captionsFrom(column: unknown): Record<string, string> {
  if (typeof column !== 'string' || !column) return {};
  try {
    const raw: unknown = JSON.parse(column);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}
