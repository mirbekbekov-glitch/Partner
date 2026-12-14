/**
 * Поля объявления из текста поста Threads: цена, комнаты, площадь, этаж,
 * район, телефон, мебель, кто пишет.
 *
 * Модуль ЧИСТЫЙ и без импортов, как и classify.ts: его проверяет
 * tests/check-threads-parse.mjs обычным node, на настоящих постах из
 * Threads, без базы и без сети.
 *
 * Что он решает и чего НЕ решает. classify.ts отвечает на вопрос «наш ли
 * это пост и какая сделка». Этот модуль — на вопрос «что в нём сказано»:
 * агенту, открывшему очередь, нужна не простыня текста, а строка «2 комн.,
 * 53 м², 5/10, 89 000 $, Аю Гранд, 0500…». Поэтому здесь нет решений —
 * только найденное. Чего в тексте нет, того нет и здесь (null), и
 * догадок вместо пустоты тоже нет: неверная цена в строке хуже пустой.
 *
 * Поля считаются при показе, из сохранённого текста, а не хранятся
 * колонками. Так улучшение разбора сразу видно на старых постах, и база
 * от этого модуля не зависит вовсе.
 */

export type Currency = 'USD' | 'KGS';

export type PostFields = {
  /** Цена объекта или аренды, целым числом в своей валюте. */
  price: number | null;
  currency: Currency | null;
  /** Для аренды: за месяц или за сутки. */
  period: 'month' | 'day' | null;
  /** Залог / депозит — отдельно, чтобы не принять его за цену. */
  deposit: number | null;
  /** Комнат. 0 — студия. */
  rooms: number | null;
  /** Площадь, м². */
  area: number | null;
  /** Участок, соток. */
  sotka: number | null;
  floor: number | null;
  floors: number | null;
  /** Город, если назван. */
  city: string | null;
  /** Район или ориентир, как в словаре. */
  district: string | null;
  /** Жилой комплекс, если назван. */
  complex: string | null;
  /** Телефоны в виде +996XXXXXXXXX, без повторов. */
  phones: string[];
  /** С мебелью — true, без — false, не сказано — null. */
  furnished: boolean | null;
  /** Кто пишет: хозяин или агентство. */
  seller: 'owner' | 'agency' | null;
};

/** Нижний регистр, ё → е, неразрывные пробелы и переносы — в пробел. */
function norm(text: string): string {
  return text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[  \r\n\t]+/g, ' ')
    .replace(/²/g, '2')
    .replace(/ +/g, ' ');
}

/* ------------------------------ цена ------------------------------ */

/**
 * Число в записи объявлений: «145 000», «89.000», «5.632.000», «64. 000»,
 * «1,2 млн», «65к», «40 тыс», «500».
 *
 * Точка и пробел внутри числа — разделители тысяч, а не дробь: в
 * объявлениях о квартирах копеек не бывает. Дробь допускаем только перед
 * «млн» и «тыс» («1,2 млн»).
 */
const NUM = String.raw`\d{1,3}(?:[ .]\s?\d{3})+|\d+(?:[.,]\d+)?`;
// Граница слова — явной проверкой, а не \b: в JS \b не видит кириллицу.
const MULT = String.raw`\s?(млн|миллион\S*|тыс\S*|миң|к(?![а-я])|k(?![a-z]))?`;

function toNumber(raw: string, mult: string | undefined): number | null {
  let n: number;
  if (/^\d{1,3}(?:[ .]\s?\d{3})+$/.test(raw)) n = Number(raw.replace(/[ .]/g, ''));
  else n = Number(raw.replace(',', '.'));
  if (!Number.isFinite(n)) return null;

  const m = (mult ?? '').trim();
  if (m.startsWith('млн') || m.startsWith('миллион')) n *= 1_000_000;
  else if (m.startsWith('тыс') || m === 'миң' || m === 'к' || m === 'k') n *= 1_000;
  return Math.round(n);
}

const USD = String.raw`(\$|usd|у\.?\s?е\.?|долл\S*|доллар\S*)`;
const KGS = String.raw`(сом\S*|kgs|кгс|с\.)`;

type PriceHit = { value: number; currency: Currency; at: number; end: number };

/** Все суммы с валютой в тексте, по порядку. */
function priceHits(t: string): PriceHit[] {
  const hits: PriceHit[] = [];
  // Валюта после числа: «145 000$», «6000 сом», «40 тыс сом».
  const after = new RegExp(`(${NUM})${MULT}\\s?(${USD}|${KGS})`, 'g');
  for (const m of t.matchAll(after)) {
    const value = toNumber(m[1], m[2]);
    if (value === null) continue;
    const currency: Currency = new RegExp(`^${USD}$`).test(m[3]) ? 'USD' : 'KGS';
    hits.push({ value, currency, at: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
  }
  // Знак доллара перед числом: «$61000», «$ 500».
  const before = new RegExp(`\\$\\s?(${NUM})${MULT}`, 'g');
  for (const m of t.matchAll(before)) {
    const value = toNumber(m[1], m[2]);
    if (value === null) continue;
    const at = m.index ?? 0;
    if (hits.some((h) => Math.abs(h.at - at) < 3)) continue;
    hits.push({ value, currency: 'USD', at, end: at + m[0].length });
  }
  return hits.sort((a, b) => a.at - b.at);
}

/** Цена за квадратный метр — это не цена объекта. */
function perMeter(t: string, end: number): boolean {
  return /^\s?(\/|за|в)\s?(м2|м\b|кв|квадрат|сотк)/.test(t.slice(end, end + 12));
}

/** Перед суммой слово про залог. */
function isDeposit(t: string, at: number): boolean {
  return /(депозит|залог|предоплат)/.test(t.slice(Math.max(0, at - 30), at));
}

/** Перед суммой слово «цена» — такая сумма главнее остальных. */
function afterPriceWord(t: string, at: number): boolean {
  return /(цена|стоимость|баасы|баа|прайс|price)[^0-9]{0,12}$/.test(t.slice(Math.max(0, at - 20), at));
}

function findPrice(t: string): Pick<PostFields, 'price' | 'currency' | 'deposit'> {
  const hits = priceHits(t);
  let deposit: number | null = null;
  const candidates: PriceHit[] = [];

  for (const h of hits) {
    if (perMeter(t, h.end)) continue;
    if (isDeposit(t, h.at)) { deposit ??= h.value; continue; }
    // Год постройки и прочие малые числа с «с.» ловить незачем.
    if (h.value < 10) continue;
    candidates.push(h);
  }

  // «цена: 5.632.000 сом (64. 000 )» — берём сумму, названную ценой; без
  // слова «цена» — первую сумму в тексте: объявление начинается с главного.
  const main = candidates.find((h) => afterPriceWord(t, h.at)) ?? candidates[0];
  if (main) return { price: main.value, currency: main.currency, deposit };

  // Цена без валюты: «Цена: 179000». Валюту угадывать не будем.
  const bare = t.match(new RegExp(`(?:цена|стоимость|баасы)\\s?:?\\s?(${NUM})${MULT}`));
  if (bare) {
    const value = toNumber(bare[1], bare[2]);
    if (value !== null && value >= 100) return { price: value, currency: null, deposit };
  }
  return { price: null, currency: null, deposit };
}

function findPeriod(t: string): PostFields['period'] {
  if (/(посуточн|сутк|за ночь|суточн|күнүмдүк|күнүнө|почасов)/.test(t)) return 'day';
  if (/(в месяц|\/\s?мес|за месяц|ежемесячн|айына|айлык|в мес(?![а-я])|долгий срок|длительный срок|долгосроч)/.test(t)) return 'month';
  return null;
}

/* --------------------------- комнаты, площадь ---------------------------- */

const WORD_ROOMS: [RegExp, number][] = [
  [/однокомнат|однушк|бир бөлмө/, 1],
  [/двухкомнат|двушк|эки бөлмө/, 2],
  [/трехкомнат|трешк|үч бөлмө/, 3],
  [/четырехкомнат|төрт бөлмө/, 4],
];

function findRooms(t: string): number | null {
  // «3х ком», «1ком», «2-комнатная», «2-комн.», «3 комнатная», «2 бөлмөлүү».
  // «1 и 2х комнатную» — первое число: ищут от меньшего.
  const pair = t.match(/(?<![\d/])(\d)\s?(?:и|или|,|-)\s?\d\s?-?\s?(?:х|x)?\s?-?\s?(?:комн|ком(?![а-я])|бөлмө)/);
  if (pair) return Number(pair[1]);
  const m = t.match(/(?<![\d/])(\d{1,2})\s?-?\s?(?:х|x)?\s?-?\s?(?:ком(?![а-я])|ком\.|комн|бөлмө|к\.\s?кв|кк(?![а-я]))/);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 12) return n;
  }
  for (const [re, n] of WORD_ROOMS) if (re.test(t)) return n;
  if (/студи/.test(t)) return 0;
  return null;
}

function findArea(t: string): number | null {
  // «Площадь: 82 м2, кухня: 20 м2» — берём площадь, а не кухню: сначала
  // число после слова «площадь», потом первое число с м2 не после «кухня».
  const labelled = t.match(/площад\S*\s?:?\s?(\d{2,4}(?:[.,]\d)?)\s?(?:м|кв)/);
  if (labelled) return Number(labelled[1].replace(',', '.'));

  for (const m of t.matchAll(/(\d{2,4}(?:[.,]\d)?)\s?(?:м2|кв\.?\s?м|м\.?\s?кв|квадрат)/g)) {
    const before = t.slice(Math.max(0, (m.index ?? 0) - 12), m.index ?? 0);
    if (/(кухн|жилая)/.test(before)) continue;
    const n = Number(m[1].replace(',', '.'));
    // Цена за метр («$1 400/м²») сюда не попадёт: число перед «м2» в ней
    // стоит после «$», а таких площадей не бывает.
    if (n >= 8 && n <= 2000) return n;
  }
  return null;
}

function findSotka(t: string): number | null {
  const m = t.match(/(\d{1,3}(?:[.,]\d)?)\s?(?:соток|сотк|сотых|сот(?![а-я]))/);
  return m ? Number(m[1].replace(',', '.')) : null;
}

function findFloor(t: string): Pick<PostFields, 'floor' | 'floors'> {
  // «Этаж: 5 из 10», «этаж 12 из 13», «3 этаж из 8», «12/13 этаж».
  let m = t.match(/этаж\S*\s?:?\s?(\d{1,2})\s?(?:этаж\S*\s?)?(?:из|\/)\s?(\d{1,2})/)
    ?? t.match(/(\d{1,2})\s?(?:этаж\S*\s?)?(?:из|\/)\s?(\d{1,2})\s?этаж/);
  if (!m) {
    // Голая дробь «1/4», «6/18», «9/ 10»: только если этаж не выше
    // этажности. «Токомбаева 15/12» и «28/2» — номера домов, не этажи.
    for (const d of t.matchAll(/(?<![\d/])(\d{1,2})\s?\/\s?(\d{1,2})(?![\d/])/g)) {
      const before = t.slice(Math.max(0, (d.index ?? 0) - 14), d.index ?? 0);
      if (/[а-я]{4,}\s$/.test(before) && !/(этаж|серия|ремонт|угловая|кв\.?)\s$/.test(before)) continue;
      const a = Number(d[1]); const b = Number(d[2]);
      if (a >= 1 && b >= 2 && a <= b && b <= 40) { m = d; break; }
    }
  }
  if (!m) return { floor: null, floors: null };
  const floor = Number(m[1]); const floors = Number(m[2]);
  if (floor < 0 || floors < 1 || floor > floors || floors > 60) return { floor: null, floors: null };
  return { floor, floors };
}

/* --------------------------------- место --------------------------------- */

const CITIES: [RegExp, string][] = [
  [/бишкек|бишкеке/, 'Бишкек'],
  [/(?<![а-я])ош(?![а-я])|(?<![а-я])оше(?![а-я])|г\.\s?ош/, 'Ош'],
  [/чолпон-ат/, 'Чолпон-Ата'],
  [/каракол/, 'Каракол'],
  [/токмок/, 'Токмок'],
  [/(?<![а-я])кант(?![а-я])/, 'Кант'],
  [/кара-балт/, 'Кара-Балта'],
  [/джалал-абад|жалал-абад/, 'Джалал-Абад'],
  [/нарын/, 'Нарын'],
  [/(?<![а-я])талас/, 'Талас'],
  [/сокулук/, 'Сокулук'],
];

/**
 * Районы и ориентиры Бишкека. Список — тот же, что в lib/geo.ts, плюс
 * написания, которыми пользуются в постах. Свой, а не импорт: модуль
 * должен открываться обычным node без сборщика.
 */
const PLACES: [RegExp, string][] = [
  [/(\d{1,2})\s?-?\s?(?:й\s)?(?:мкр|микрорайон|м-н|мкрн)/, 'мкр'],
  [/(?:мкр|микрорайон|м-н)\.?\s?(\d{1,2})(?!\d)/, 'мкр'],
  [/джал-?\s?(\d{2})/, 'Джал'],
  [/золот\S* квадрат/, 'Золотой квадрат'],
  [/филармони/, 'Филармония'],
  [/моссовет/, 'Моссовет'],
  [/южн\S* ворот/, 'Южные ворота'],
  [/ошск\S* рын|ошский базар/, 'Ошский рынок'],
  [/аламедин\S* (?:рын|базар)/, 'Аламедин базар'],
  [/восток-?\s?5/, 'Восток-5'],
  [/асанба/, 'Асанбай'],
  [/тунгуч/, 'Тунгуч'],
  [/кок-?\s?жар/, 'Кок-Жар'],
  [/пишпек/, 'Пишпек'],
  [/политех/, 'Политех'],
  [/магистрал/, 'Магистраль'],
  [/вефа/, 'Вефа'],
  [/мадина/, 'Мадина'],
  [/ак-?\s?орго/, 'Ак-Орго'],
  [/арча-?\s?бешик/, 'Арча-Бешик'],
  [/кара-?\s?жыгач/, 'Кара-Жыгач'],
  [/кызыл-?\s?аскер/, 'Кызыл-Аскер'],
  [/учкун/, 'Учкун'],
  [/маевк/, 'Маевка'],
  [/орто-?\s?сай/, 'Орто-Сай'],
  [/юг-?\s?2/, 'Юг-2'],
  [/чон-?\s?арык/, 'Чон-Арык'],
  [/(?<![а-я])тэц|(?<![а-я])тец(?![а-я])/, 'ТЭЦ'],
  [/бчк/, 'БЧК'],
  [/дордой/, 'Дордой'],
  [/аю\s?гранд/, 'Аю Гранд'],
  [/ауца/, 'АУЦА'],
  [/(?<![а-я])джал/, 'Джал'],
  [/центр\S* город|в центре|(?<![а-я])центр(?![а-я])/, 'Центр'],
];

function findPlace(t: string): Pick<PostFields, 'city' | 'district'> {
  let city: string | null = null;
  for (const [re, name] of CITIES) if (re.test(t)) { city = name; break; }

  let district: string | null = null;
  for (const [re, name] of PLACES) {
    const m = t.match(re);
    if (!m) continue;
    if (name === 'мкр') district = `${m[1]} мкр`;
    else if (name === 'Джал' && m[1]) district = `Джал-${m[1]}`;
    else district = name;
    break;
  }
  // Микрорайон или район Бишкека без названия города — это всё равно Бишкек.
  if (!city && district) city = 'Бишкек';
  return { city, district };
}

function findComplex(raw: string): string | null {
  // «ЖК « Вестсайд»», «Жк Сириус», «Жилой комплекс: Ренессанс», «жк Маэстро сити».
  const m = raw.match(/(?:ЖК|Жк|жк|Жилой комплекс|жилой комплекс)\s*:?\s*(?:ЖК\s*)?[«"“]?\s*([A-ZА-ЯЁa-zа-яё0-9][^«»"“”\n,.;:()+|]{1,30}?)\s*(?:[»"”+|]|[,.;\n()]|\s+(?:от|СК|ск|Застройщик|Автор|Серия|площадь|этаж|\d))/);
  if (!m) return null;
  const name = m[1].trim().replace(/^ЖК\s+/i, '').replace(/[\s"]+$/, '');
  return name.length >= 2 ? name : null;
}

/* -------------------------------- телефон -------------------------------- */

/**
 * Телефоны Кыргызстана: «0505 22 77 88», «0 500 22 22 91», «+996 (704)
 * 33-00-00», «0223002001». Приводим к +996 и девяти цифрам.
 *
 * Девять цифр после кода и первая из них 2–9 — так отсекаются цены и
 * годы, которые тоже бывают длинными цифрами.
 */
function findPhones(raw: string): string[] {
  const out: string[] = [];
  const re = /(?:\+?\s?996|(?<!\d)0)[\s\-()]*(\d(?:[\s\-()]*\d){8})(?!\d)/g;
  for (const m of raw.matchAll(re)) {
    const digits = m[1].replace(/\D/g, '');
    if (digits.length !== 9 || !/^[2-9]/.test(digits)) continue;
    const phone = `+996${digits}`;
    if (!out.includes(phone)) out.push(phone);
  }
  return out;
}

/* ------------------------------ мебель, автор ----------------------------- */

function findFurnished(t: string): boolean | null {
  if (/(без мебели|мебель\s?:\s?пуст|мебели нет|эмеректер жок|пустая квартира)/.test(t)) return false;
  if (/(с мебел|мебель и техник|мебель остается|меблирован|вся мебель|мебель\s?:\s?(частично|полностью)|эмерек менен|со всеми условиями)/.test(t)) return true;
  return null;
}

function findSeller(t: string): PostFields['seller'] {
  if (/(без посредник|собственник|от хозя|от собственника|автор объявления\s?:\s?владелец|ээси|хозяин)/.test(t)) return 'owner';
  if (/((?<![а-я])ан\s|агентств|риелтор|риэлтор|realty|недвижимост\S* кг|автор объявления\s?:\s?агент|комисси)/.test(t)) return 'agency';
  return null;
}

/* ------------------------------------------------------------------------- */

/**
 * Все поля поста. Ничего не найдено — пустые значения, не ошибка.
 *
 * `deal` — итог classify.ts. Нужен для одного: срок («в месяц», «сутки»)
 * бывает только у аренды, а в объявлении о продаже «на длительный срок»
 * говорит про рассрочку, а не про цену за месяц.
 */
export function extractFields(text: string, deal?: string | null): PostFields {
  const raw = text ?? '';
  const t = norm(raw);
  const price = findPrice(t);
  const rent = deal === 'rent_out' || deal === 'rent_want';
  return {
    ...price,
    period: deal && !rent ? null : findPeriod(t),
    rooms: findRooms(t),
    area: findArea(t),
    sotka: findSotka(t),
    ...findFloor(t),
    ...findPlace(t),
    complex: findComplex(raw),
    phones: findPhones(raw),
    furnished: findFurnished(t),
    seller: findSeller(t),
  };
}

/** Короткая строка для кабинета: «2 комн. · 53 м² · 5/10 · 89 000 $ · Аю Гранд». */
export function fieldsLine(f: PostFields): string {
  const parts: string[] = [];
  if (f.rooms !== null) parts.push(f.rooms === 0 ? 'студия' : `${f.rooms} комн.`);
  if (f.area !== null) parts.push(`${f.area} м²`);
  if (f.sotka !== null) parts.push(`${f.sotka} сот.`);
  if (f.floor !== null && f.floors !== null) parts.push(`${f.floor}/${f.floors} эт.`);
  if (f.price !== null) {
    const n = f.price.toLocaleString('ru-RU').replace(/ /g, ' ');
    const cur = f.currency === 'USD' ? ' $' : f.currency === 'KGS' ? ' сом' : '';
    const per = f.period === 'day' ? ' / сутки' : f.period === 'month' ? ' / мес.' : '';
    parts.push(`${n}${cur}${per}`);
  }
  if (f.deposit !== null) parts.push(`залог ${f.deposit.toLocaleString('ru-RU').replace(/ /g, ' ')}`);
  const place = [f.district, f.complex ? `ЖК ${f.complex}` : null].filter(Boolean).join(', ');
  if (place) parts.push(place);
  else if (f.city) parts.push(f.city);
  if (f.furnished === true) parts.push('с мебелью');
  if (f.furnished === false) parts.push('без мебели');
  if (f.seller === 'owner') parts.push('хозяин');
  if (f.seller === 'agency') parts.push('агентство');
  return parts.join(' · ');
}
