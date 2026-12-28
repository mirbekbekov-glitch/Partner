/**
 * Состояние и возраст дома: коды house.kg → то, чем их называет агент.
 *
 * Словари сняты с самой площадки 28 декабря 2026.
 */

export type Condition = 'repair' | 'shell';
export type Novelty = 'new' | 'old';

/** Коды площадки, как она их отдаёт в выдаче. */
export type HouseAttrs = {
  condition: number | null;
  serie: number | null;
  year: number | null;
  /** Микрорайон или ориентир, см. bishkek-places.ts. */
  place: number | null;
};

/** 9 — под самоотделку; 3 — евроремонт, 1 — хорошее, 2 — среднее. */
export function conditionOf(code: number | null): Condition | null {
  if (code === 9) return 'shell';
  if (code === 1 || code === 2 || code === 3) return 'repair';
  // 8 «не достроено» — ни то ни другое: там платят ещё и за риск стройки.
  return null;
}

/**
 * Серии, которых давно не строят: 102–108, 77, сталинка, хрущёвка,
 * малосемейка. Год у таких домов часто не указан, а возраст ясен и так.
 */
const OLD_SERIES = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 14, 15, 16]);

/** Дом моложе этого числа лет — новый. Недостроенный — тоже. */
export const NEW_HOUSE_YEARS = 5;

export function newSince(at = new Date()): number {
  return at.getUTCFullYear() - NEW_HOUSE_YEARS;
}

/**
 * Новый дом или вторичка.
 *
 * По году, а не по отметке площадки: её «Новостройки» — это объявления
 * застройщиков, и сданный три года назад дом туда не попадает. Старая
 * серия сильнее года: у хрущёвки «2024» — это год ремонта.
 */
export function noveltyOf(
  year: number | null, serie: number | null, at = new Date(),
): Novelty | null {
  if (serie !== null && OLD_SERIES.has(serie)) return 'old';
  if (year === null || year < 1900 || year > at.getUTCFullYear() + 10) return null;
  return year >= newSince(at) ? 'new' : 'old';
}

/**
 * Коды из данных страницы, по объявлению.
 *
 * В самих карточках этих полей нет — они лежат рядом, в данных, из
 * которых площадка карточки рисует. Данные разбиты на куски посреди слова,
 * поэтому стыки сперва убираются. Разбирать их целиком в JSON незачем:
 * полмегабайта на страницу ради трёх чисел.
 *
 * Не нашлось — пустой набор: карточка остаётся без этих полей, и обход
 * от чужой перевёрстки не падает.
 */
export function attrsOf(html: string): Map<string, HouseAttrs> {
  const flat = html.replace(
    /"\]\)<\/script>\s*<script[^>]*>self\.__next_f\.push\(\[1,"/g, '',
  );
  const out = new Map<string, HouseAttrs>();
  const heads = [...flat.matchAll(/\\"slug\\":\\"([0-9a-z]+-\d+)\\"/g)];

  heads.forEach((m, i) => {
    if (out.has(m[1])) return;
    const end = Math.min(heads[i + 1]?.index ?? flat.length, m.index + 30_000);
    // Слова продавца сюда не попадут: внутри текста кавычки экранированы
    // ещё раз, и «"condition":1» в описании под образец не подходит.
    const part = flat.slice(m.index, end);
    const num = (key: string): number | null => {
      const v = part.match(new RegExp(`\\\\"${key}\\\\":(\\d{1,4})[,}]`));
      return v ? Number(v[1]) : null;
    };
    out.set(m[1], { condition: num('condition'), serie: num('serie'), year: num('year'), place: num('micro_district') });
  });

  return out;
}
