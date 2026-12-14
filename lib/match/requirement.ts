/**
 * Насколько объект отвечает потребности клиента.
 *
 * Один модуль на две задачи, и это главное решение здесь. Отслеживание
 * спрашивает «заводить ли агенту задачу» — ему нужен голый да/нет.
 * Автоподбор спрашивает «что предложить и почему» — ему нужен разбор по
 * пунктам. Будь это два модуля, они разошлись бы в первый же месяц, и
 * агент видел бы в подборе объект, о котором трек промолчал. Поэтому
 * разбор один (judge), а да/нет — его следствие.
 *
 * ПРАВИЛО КОНСЕРВАТИВНОЕ, и это осознанно. Ложное совпадение — это
 * задача агенту о неподходящем объекте, то есть спам, от которого
 * отслеживание быстро выключат. Пропуск — тихая потеря одного объекта,
 * который агент и так увидел бы в общем списке. Поэтому нехватка данных
 * толкуется ПРОТИВ совпадения: незаполненная комнатность — это
 * «неизвестно», а неизвестное для уведомления хуже явного несовпадения.
 *
 * Бюджет и цена сравниваются в ДОЛЛАРАХ, к которым приводится и та, и
 * другая сторона. Доллар взят опорой не из любви к нему, а потому что
 * в нём назначена большая часть цен на этом рынке: приводя к сому, мы
 * гоняли бы через курс чаще и накапливали бы округление там, где его
 * можно не накапливать.
 *
 * Нет курса, а хоть одна сторона в сомах — сравнивать нечем, и это
 * «неизвестно», а не «подходит». Выдать непроверенное за совпадение
 * значило бы соврать ровно в том месте, ради которого подбор и затеян.
 */

/** Условие, по которому сравниваем. Незаданное условие не сравнивается. */
export type Criterion = 'budget' | 'rooms' | 'zone' | 'kind' | 'space' | 'area';

export const CRITERION_LABEL: Record<Criterion, string> = {
  budget: 'бюджет',
  rooms: 'комнаты',
  zone: 'район',
  kind: 'тип',
  space: 'вид помещения',
  area: 'площадь',
};

export type Requirement = {
  deal_type: 'rent' | 'sale';
  /** Бюджет в валюте budgetCurrency, а не всегда в долларах. */
  budgetMin: number | null;
  budgetMax: number | null;
  budgetCurrency: string;
  zones: string[];
  rooms: number[];
  kinds: string[];
  /**
   * Виды коммерции, которые подойдут: офис, магазин, склад.
   *
   * Отдельно от kinds, потому что это условие внутри одного типа. Тип
   * «коммерческая» сошёлся у склада и у салона красоты одинаково, и
   * подбор цветочному магазину приносил ангары за городом.
   */
  subkinds?: string[];
  areaMin: number | null;
  areaMax: number | null;
};

export type MatchObject = {
  deal_type: 'rent' | 'sale';
  kind: string;
  /** Вид коммерции объекта; у жилья его нет. */
  subkind?: string | null;
  address: string;
  zone: string | null;
  rooms: number | null;
  area: number | null;
  price: number;
  currency: string;
};

export type Verdict = {
  /** Условие задано, и объект ему отвечает. */
  fits: Criterion[];
  /** Условие задано, и объект ему НЕ отвечает. */
  misses: Criterion[];
  /** Условие задано, но судить не по чему: у объекта нет данных. */
  unknown: Criterion[];
  /**
   * Промахи, которые стоит показать агенту: мимо, но рядом. Всегда
   * подмножество misses.
   */
  near: Criterion[];
};

/**
 * Что считается «мимо, но рядом»: пятнадцать процентов и одна комната.
 *
 * Число одно на весь модуль, потому что иначе их стало бы три — своё у
 * бюджета, своё у площади, своё в подписи, — и разошлись бы они в первый
 * же месяц.
 *
 * Район и тип в «рядом» не попадают никогда: другой район — это другой
 * район, а гараж не «почти квартира». Растянуть их означало бы
 * предлагать агенту заведомо не то, и он перестал бы читать список.
 */
const NEAR = 0.15;

function norm(value: string | null | undefined): string {
  return (value ?? '')
    .toLowerCase()
    .replace(/ү/g, 'у').replace(/ө/g, 'о').replace(/ң/g, 'н').replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Сумма в долларах; нет курса для чужой валюты — null.
 *
 * Одна функция на обе стороны: и на цену объекта, и на бюджет
 * потребности. Будь их две, однажды они разошлись бы в округлении, и
 * объект ценой ровно в бюджет оказывался бы то внутри, то снаружи.
 */
function usd(value: number, currency: string, somPerUsd: number | null): number | null {
  if (currency === 'USD') return value;
  if (currency === 'KGS') {
    if (!somPerUsd || somPerUsd <= 0) return null;
    return value / somPerUsd;
  }
  return null;
}

/**
 * Границы бюджета в долларах. Пусто — валюта непереводима без курса,
 * и судить о бюджете нечем.
 */
function budgetUsd(
  req: Requirement,
  somPerUsd: number | null,
): { min: number | null; max: number | null } | null {
  const min = req.budgetMin === null
    ? null : usd(req.budgetMin, req.budgetCurrency, somPerUsd);
  const max = req.budgetMax === null
    ? null : usd(req.budgetMax, req.budgetCurrency, somPerUsd);
  if (req.budgetMin !== null && min === null) return null;
  if (req.budgetMax !== null && max === null) return null;
  return { min, max };
}

/** Попадает ли число в границы; null-граница не ограничивает. */
function inRange(v: number, min: number | null, max: number | null): boolean {
  if (min !== null && v < min) return false;
  if (max !== null && v > max) return false;
  return true;
}

/** Промах по границам, но в пределах доли NEAR от нарушенной границы. */
function nearRange(v: number, min: number | null, max: number | null): boolean {
  if (min !== null && v < min) return v >= min * (1 - NEAR);
  if (max !== null && v > max) return v <= max * (1 + NEAR);
  return false;
}

/**
 * Разбор по пунктам: что сошлось, что нет, о чём судить нечем.
 *
 * Тип сделки сюда не входит: он не условие, а стена. Квартиру в аренду
 * не предлагают тому, кто покупает, и показывать это «промахом» значило
 * бы делать вид, что вариант обсуждаем.
 */
export function judge(
  req: Requirement,
  o: MatchObject,
  somPerUsd: number | null,
): Verdict {
  const fits: Criterion[] = [];
  const misses: Criterion[] = [];
  const unknown: Criterion[] = [];
  const near: Criterion[] = [];

  const miss = (c: Criterion, isNear: boolean) => {
    misses.push(c);
    if (isNear) near.push(c);
  };

  if (req.budgetMin !== null || req.budgetMax !== null) {
    const b = budgetUsd(req, somPerUsd);
    const price = usd(o.price, o.currency, somPerUsd);
    // Непереводимой может оказаться любая из двух сторон: сомовый
    // бюджет без курса так же непроверяем, как сомовая цена.
    if (price === null || b === null) unknown.push('budget');
    else if (inRange(price, b.min, b.max)) fits.push('budget');
    else miss('budget', nearRange(price, b.min, b.max));
  }

  if (req.rooms.length > 0) {
    if (o.rooms === null) unknown.push('rooms');
    else if (req.rooms.includes(o.rooms)) fits.push('rooms');
    // Соседняя комнатность — обычный разговор: «трёшку искали, есть
    // хорошая двушка». Через две комнаты это уже другой запрос.
    else miss('rooms', req.rooms.some((r) => Math.abs(r - o.rooms!) === 1));
  }

  if (req.zones.length > 0) {
    // Ищем и по району, и по адресу: район у объекта заполняют не всегда,
    // а улица часто называет место точнее графы.
    const hay = norm(`${o.zone ?? ''} ${o.address}`);
    const hit = req.zones.some((z) => {
      const key = norm(z);
      return key !== '' && hay.includes(key);
    });
    if (hit) fits.push('zone');
    else miss('zone', false);
  }

  if (req.kinds.length > 0) {
    if (req.kinds.includes(o.kind)) fits.push('kind');
    else miss('kind', false);
  }

  // Вид помещения сравнивается, только если клиент его назвал. У
  // объекта вида может не быть — это «не знаем», а не промах: половина
  // коммерческих карточек пришла из Битрикса без него, и промахом они
  // исчезли бы из подбора целиком.
  if ((req.subkinds ?? []).length > 0) {
    if (!o.subkind) unknown.push('space');
    else if (req.subkinds!.includes(o.subkind)) fits.push('space');
    else miss('space', false);
  }

  if (req.areaMin !== null || req.areaMax !== null) {
    if (o.area === null) unknown.push('area');
    else if (inRange(o.area, req.areaMin, req.areaMax)) fits.push('area');
    else miss('area', nearRange(o.area, req.areaMin, req.areaMax));
  }

  return { fits, misses, unknown, near };
}

/**
 * Сужает ли заявка круг: назван ли хоть один признак, кроме типа жилья.
 *
 * Сужают бюджет, район, комнатность и площадь. Тип — НЕ сужает:
 * «квартира в аренду» — это не запрос клиента, а раздел каталога, и под
 * него подходит всё, что в этом разделе лежит.
 *
 * Правило появилось из прогона 7 декабря. Два опубликованных объекта
 * завели 375 задач на четверых агентов: 941 отслеживаемая заявка, и у
 * 178 из них не было названо НИ ОДНОГО условия. Пустая заявка проходила
 * разбор без единого промаха — промахнуться не обо что — и совпадала со
 * всем каталогом. Из тех 375 задач 286 пришли от заявок, которые ничего
 * не сужали.
 *
 * То есть модуль нарушал собственное правило, объявленное наверху:
 * нехватка данных толкуется ПРОТИВ совпадения. Пустая заявка — предел
 * этой нехватки, а выходило наоборот, безусловное «да».
 */
export function requirementNarrows(req: Requirement): boolean {
  return req.budgetMin !== null
    || req.budgetMax !== null
    || req.zones.length > 0
    || req.rooms.length > 0
    || req.areaMin !== null
    || req.areaMax !== null;
}

/**
 * Да/нет для отслеживания: ни одного промаха и ни одной неясности.
 *
 * Следствие разбора, а не отдельное правило, — иначе трек и подбор
 * разошлись бы в оценке одного и того же объекта.
 *
 * Заявка, которая ничего не сужает, не совпадает ни с чем. Задача по ней
 * сказала бы агенту «этот объект подходит вашему клиенту», не зная о
 * клиенте ничего, — а такая задача приходит на КАЖДЫЙ новый объект, и
 * после второй-третьей отслеживание просто выключают.
 */
export function objectMatchesRequirement(
  req: Requirement,
  o: MatchObject,
  somPerUsd: number | null,
): boolean {
  if (o.deal_type !== req.deal_type) return false;
  if (!requirementNarrows(req)) return false;
  const v = judge(req, o, somPerUsd);
  return v.misses.length === 0 && v.unknown.length === 0;
}

/**
 * Чем именно промах, словами: «дороже на 8%», «на комнату меньше».
 *
 * Здесь же, а не на экране, потому что считается из тех же чисел, что и
 * сам вердикт. Разведи их — и подпись однажды разойдётся с решением:
 * строка скажет «дороже на 5%», а в «рядом» объект не попадёт.
 *
 * Только для промахов из near; для прочего — пусто.
 */
export function nearNote(
  req: Requirement,
  o: MatchObject,
  somPerUsd: number | null,
  c: Criterion,
): string {
  if (c === 'budget') {
    const price = usd(o.price, o.currency, somPerUsd);
    const b = budgetUsd(req, somPerUsd);
    if (price === null || b === null) return '';
    if (b.max !== null && price > b.max) return `дороже на ${pct(price, b.max)}`;
    if (b.min !== null && price < b.min) return `дешевле на ${pct(b.min, price)}`;
    return '';
  }

  if (c === 'rooms' && o.rooms !== null) {
    const asked = req.rooms.find((r) => Math.abs(r - o.rooms!) === 1);
    if (asked === undefined) return '';
    return o.rooms < asked ? 'на комнату меньше' : 'на комнату больше';
  }

  if (c === 'area' && o.area !== null) {
    if (req.areaMax !== null && o.area > req.areaMax) {
      return `больше на ${pct(o.area, req.areaMax)}`;
    }
    if (req.areaMin !== null && o.area < req.areaMin) {
      return `меньше на ${pct(req.areaMin, o.area)}`;
    }
  }

  return '';
}

/** Насколько a превышает b, в процентах, округлённо и не ниже единицы. */
function pct(a: number, b: number): string {
  if (b <= 0) return '';
  return `${Math.max(1, Math.round(((a - b) / b) * 100))}%`;
}
