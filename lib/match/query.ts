/**
 * Подбор под заявку: разбор запроса в фильтры и классификация объектов.
 *
 * ЧТО ЗДЕСЬ, А ЧЕГО НЕТ. Здесь чистая арифметика: взять РАЗОБРАННЫЙ запрос
 * (готовую структуру фильтров) и разложить объекты каталога на «точно
 * подходит», «может подойти» и «не подходит». Сам разбор фразы в фильтры
 * делает модель — отдельно, в lib/ai/parse-query.ts, и её ответ проходит
 * через validateQuery ниже, прежде чем попасть сюда.
 *
 * ПОЧЕМУ МОДЕЛИ МОЖНО ДОВЕРИТЬ РАЗБОР, НО НЕ ВЫДАЧУ. Модель переводит
 * слова агента в значения фильтров — и только. Объекты она не выдумывает:
 * их отдаёт каталог по этим фильтрам. А сами фильтры показываются агенту
 * эхом («поняли так: двушка, Асанбай, до $60 000») — ровно тот приём, что
 * снимает главный риск разговорного поиска: человек сразу видит, где его
 * поняли не так. Выдуманный моделью объект проверить нечем; выдуманный
 * фильтр виден в эхе и правится одним словом.
 */

/** Виды объектов — те же, что у каталога. */
export type Kind =
  | 'flat' | 'room' | 'house' | 'townhouse' | 'land' | 'commercial' | 'garage';

const KINDS: Kind[] = ['flat', 'room', 'house', 'townhouse', 'land', 'commercial', 'garage'];

/** Разобранный запрос: во что превратилась фраза агента. */
export type QuerySpec = {
  deal: 'rent' | 'sale' | null;
  kind: Kind | null;
  /** Комнатность: пустой массив — любая. */
  rooms: number[];
  /** Бюджет в основных единицах валюты currency. */
  budgetMin: number | null;
  budgetMax: number | null;
  currency: 'USD' | 'KGS' | null;
  /** Район или ориентир словами — как его назвал агент. */
  zone: string | null;
};

/** Пустой запрос: ничего не задано. */
export const EMPTY_QUERY: QuerySpec = {
  deal: null, kind: null, rooms: [], budgetMin: null, budgetMax: null,
  currency: null, zone: null,
};

/** Задан ли в запросе хоть один фильтр. */
export function hasAnyCriterion(spec: QuerySpec): boolean {
  return spec.deal !== null || spec.kind !== null || spec.rooms.length > 0
    || spec.budgetMin !== null || spec.budgetMax !== null || spec.zone !== null;
}

/**
 * Проверка и очистка того, что вернула модель.
 *
 * Модель может вернуть что угодно: лишние поля, выдуманный вид объекта,
 * бюджет строкой, комнаты словом. Сюда приходит сырой разбор JSON, отсюда
 * выходит либо чистый QuerySpec, либо null. Ни одно значение не проходит
 * без проверки: неизвестный вид отбрасывается, а не подставляется наугад,
 * мусор в числе становится null, а не нулём.
 *
 * Это и есть граница доверия к модели. За ней — только значения из
 * заданного словаря.
 */
export function validateQuery(raw: unknown): QuerySpec | null {
  if (raw === null || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;

  const deal = r.deal === 'rent' || r.deal === 'sale' ? r.deal : null;
  const kind = typeof r.kind === 'string' && (KINDS as string[]).includes(r.kind)
    ? r.kind as Kind : null;

  // Комнаты: массив целых от 1 до 20. Строки, дроби и мусор отбрасываются
  // поэлементно, а не роняют весь запрос.
  const rooms: number[] = [];
  if (Array.isArray(r.rooms)) {
    for (const value of r.rooms) {
      const n = typeof value === 'number' ? Math.trunc(value) : NaN;
      if (Number.isFinite(n) && n >= 1 && n <= 20 && !rooms.includes(n)) rooms.push(n);
    }
  }

  const currency = r.currency === 'USD' || r.currency === 'KGS' ? r.currency : null;

  const budget = (value: unknown): number | null => {
    const n = typeof value === 'number' ? value : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  let budgetMin = budget(r.budgetMin);
  let budgetMax = budget(r.budgetMax);
  // Перепутанные местами границы — обычная ошибка разбора: «от 60 до 40».
  // Меняем местами молча, а не отбрасываем: намерение-то понятно.
  if (budgetMin !== null && budgetMax !== null && budgetMin > budgetMax) {
    [budgetMin, budgetMax] = [budgetMax, budgetMin];
  }

  const zone = typeof r.zone === 'string' && r.zone.trim().length > 0
    ? r.zone.trim().slice(0, 120) : null;

  const spec: QuerySpec = { deal, kind, rooms, budgetMin, budgetMax, currency, zone };
  return hasAnyCriterion(spec) ? spec : null;
}

/** Объект каталога — то, из чего собирается выдача. */
export type Candidate = {
  id: string;
  deal_type: 'rent' | 'sale';
  kind: string;
  address: string;
  zone: string | null;
  rooms: number | null;
  price: number;
  currency: string;
};

/** Исход одной проверки: подходит, не подходит, или нечем проверить. */
type Verdict = 'match' | 'miss' | 'unknown';

/** Куда попал объект и почему. */
export type Judged<T> = {
  object: T;
  tier: 'exact' | 'maybe';
  /** Чего не хватило для точного совпадения (для «может подойти»). */
  missing: string | null;
};

export type Classified<T> = {
  exact: Judged<T>[];
  maybe: Judged<T>[];
  /** Сколько отсеяно жёстким несовпадением — чтобы агент знал размер пула. */
  excluded: number;
};

/** Нормализация для сравнения адресов: та же, что у поиска по каталогу. */
function norm(value: string | null | undefined): string {
  return (value ?? '')
    .toLowerCase()
    .replace(/ү/g, 'у').replace(/ө/g, 'о').replace(/ң/g, 'н').replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Разложить объекты на «точно», «может» и отсеянные.
 *
 * ПРАВИЛО ТРЁХ УРОВНЕЙ, взятое у LeoHub и честное: точное совпадение —
 * все условия выполнены; «может подойти» — выполнены все, кроме одного, и
 * это одно НЕ противоречит запросу, а просто не заполнено у объекта
 * (комнатность не указана); отсеяно — есть прямое противоречие или
 * непроверяемых условий больше одного.
 *
 * Разница между «не подходит» и «нечем проверить» принципиальна. Объект с
 * тремя комнатами на запрос «двушка» — не подходит, и показывать его
 * обманом. Объект, у которого комнатность не заполнена, МОЖЕТ оказаться
 * двушкой: его стоит показать отдельным блоком, честно сказав, чего не
 * хватает. Так и делает LeoHub, и это снимает вопрос «почему так мало».
 *
 * Цена и адрес у объекта есть всегда, поэтому непроверяемой бывает только
 * комнатность. Валюту бюджета приводим курсом; если курса нет и валюты
 * разные — бюджет становится непроверяемым, а не подставляется наугад.
 */
export function classify<T extends Candidate>(
  spec: QuerySpec,
  candidates: T[],
  somPerUsd: number | null,
): Classified<T> {
  const exact: Judged<T>[] = [];
  const maybe: Judged<T>[] = [];
  let excluded = 0;

  const zoneKey = spec.zone ? norm(spec.zone) : '';

  for (const c of candidates) {
    const checks: Array<{ name: string; verdict: Verdict }> = [];

    // Сделка и вид обычно отобраны запросом к базе, но проверяем и здесь:
    // классификатор не должен молча верить, что его позвали правильно.
    if (spec.deal !== null) {
      checks.push({ name: 'сделка', verdict: c.deal_type === spec.deal ? 'match' : 'miss' });
    }
    if (spec.kind !== null) {
      checks.push({ name: 'тип', verdict: c.kind === spec.kind ? 'match' : 'miss' });
    }

    if (spec.rooms.length > 0) {
      checks.push({
        name: 'комнатность',
        verdict: c.rooms === null ? 'unknown'
          : spec.rooms.includes(c.rooms) ? 'match' : 'miss',
      });
    }

    if (spec.budgetMin !== null || spec.budgetMax !== null) {
      const want = spec.currency ?? (spec.deal === 'rent' ? 'KGS' : 'USD');
      const price = priceIn(c, want, somPerUsd);
      if (price === null) {
        checks.push({ name: 'бюджет', verdict: 'unknown' });
      } else {
        const okMin = spec.budgetMin === null || price >= spec.budgetMin;
        const okMax = spec.budgetMax === null || price <= spec.budgetMax;
        checks.push({ name: 'бюджет', verdict: okMin && okMax ? 'match' : 'miss' });
      }
    }

    if (zoneKey !== '') {
      const hay = norm(`${c.zone ?? ''} ${c.address}`);
      checks.push({ name: 'район', verdict: hay.includes(zoneKey) ? 'match' : 'miss' });
    }

    const misses = checks.filter((x) => x.verdict === 'miss');
    const unknowns = checks.filter((x) => x.verdict === 'unknown');

    if (misses.length > 0) { excluded++; continue; }
    if (unknowns.length === 0) { exact.push({ object: c, tier: 'exact', missing: null }); continue; }
    if (unknowns.length === 1) {
      maybe.push({ object: c, tier: 'maybe', missing: unknowns[0].name });
      continue;
    }
    // Непроверяемого больше одного — показывать как «может подойти» уже
    // натяжка: это скорее «ничего о нём не знаем».
    excluded++;
  }

  return { exact, maybe, excluded };
}

/** Цена объекта в нужной валюте; при нехватке курса — null, а не выдумка. */
function priceIn(c: Candidate, want: 'USD' | 'KGS', somPerUsd: number | null): number | null {
  if (c.currency === want) return c.price;
  if (!somPerUsd || somPerUsd <= 0) return null;
  if (c.currency === 'USD' && want === 'KGS') return c.price * somPerUsd;
  if (c.currency === 'KGS' && want === 'USD') return c.price / somPerUsd;
  return null;
}
