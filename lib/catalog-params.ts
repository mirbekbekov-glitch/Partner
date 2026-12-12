/**
 * Фильтры публичного каталога.
 *
 * Отдельно от lib/list-params.ts намеренно: там фильтры кабинета, среди них
 * состояние публикации и статус потребности — наружу им нельзя. Общий модуль
 * рано или поздно протащил бы кабинетное поле в публичный запрос.
 *
 * Всё живёт в строке запроса: ссылкой на подборку можно поделиться, а робот
 * поисковика видит те же страницы, что и человек.
 */
import { convert, isMoney, type Money } from './fx';
export const CATALOG_PAGE_SIZE = 12;

export type CatalogSort = 'fresh' | 'cheap' | 'big';

export const SORTS: { key: CatalogSort; column: string; asc: boolean }[] = [
  // «Свежие» — по дате подтверждения, а не по дате публикации: объявление,
  // которое агент подтвердил вчера, полезнее того, что висит с лета.
  { key: 'fresh', column: 'actual_at', asc: false },
  { key: 'cheap', column: 'price', asc: true },
  { key: 'big', column: 'area', asc: false },
];

export type CatalogFilters = {
  deal: 'rent' | 'sale' | 'daily' | null;
  /**
   * Во вкладке «Снять» показывать и краткосрочную сдачу.
   *
   * По умолчанию «Снять» — это аренда от месяца, а короткая живёт в
   * своей вкладке: человек, который ищет жильё на год, не должен
   * разбирать хостелы. Но обратное тоже бывает — «сниму что угодно,
   * хоть на месяц, хоть на два», — и для него галочка в складке.
   */
  anyTerm: boolean;
  kind: string | null;
  region: string | null;
  city: string | null;
  zone: string | null;
  /**
   * Слова поиска: адрес, район, что угодно из текста объявления.
   *
   * Фильтры отвечают на вопрос «какое жильё», поиск — на вопрос «где
   * именно». Человек, который знает улицу, не должен подбирать её
   * списками: он пишет «Киевская» и видит Киевскую.
   */
  q: string | null;
  rooms: number | null;
  /**
   * Площадь в квадратных метрах.
   *
   * Отдельно от цены, потому что отвечает на другой вопрос. Цена — о
   * кошельке, площадь — о том, поместится ли семья или склад. Человек с
   * «трёшкой до ста тысяч» и человек с «не меньше восьмидесяти метров»
   * ищут разное, и второму комнаты не помогают: студия в сорок метров и
   * студия в семьдесят — обе «студии».
   */
  areaMin: number | null;
  areaMax: number | null;
  priceMin: number | null;
  priceMax: number | null;
  sort: CatalogSort;
  page: number;
  /**
   * Валюта показа. Живёт в адресе вместе с остальными фильтрами, а не в
   * cookie: ссылкой на подборку делятся, и получатель должен увидеть те
   * же цены в той же валюте, что отправитель.
   */
  money: Money | null;
};

/* «Посуточно» — третий режим наверху, но не третий вид сделки: в базе
   это аренда с коротким сроком. Разбор о разнице не знает, он только
   сверяет со списком. */
const DEALS = ['rent', 'sale', 'daily'];
export const KINDS = ['flat', 'room', 'house', 'townhouse', 'land', 'commercial', 'garage'];

const num = (v: string | undefined) => {
  if (!v) return null;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

export function parseCatalogFilters(
  sp: Record<string, string | string[] | undefined>,
): CatalogFilters {
  const one = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const page = Number.parseInt(one('page') ?? '1', 10);
  const pick = (v: string | undefined, allowed: string[]) =>
    v && allowed.includes(v) ? v : null;

  return {
    money: isMoney(one('cur')) ? one('cur') as Money : null,
    deal: pick(one('deal'), DEALS) as CatalogFilters['deal'],
    anyTerm: one('term') === 'any',
    kind: pick(one('kind'), KINDS),
    region: one('region')?.trim() || null,
    city: one('city')?.trim() || null,
    zone: one('zone')?.trim() || null,
    q: one('q')?.trim() || null,
    rooms: num(one('rooms')),
    areaMin: num(one('area_from')),
    areaMax: num(one('area_to')),
    priceMin: num(one('from')),
    priceMax: num(one('to')),
    sort: (SORTS.some((s) => s.key === one('sort')) ? one('sort') : 'fresh') as CatalogSort,
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
}

/** Та же подборка с другой сортировкой. */
/**
 * Тот же отбор, но на карте — и обратно.
 *
 * ЗАЧЕМ ОТДЕЛЬНАЯ ФУНКЦИЯ. Карта и список — два взгляда на одну выдачу,
 * и человек переключается между ними посреди поиска: отобрал двушки до
 * 60 тысяч в Асанбае и хочет увидеть, где они стоят. Ссылка «Карта» в
 * шапке ведёт на чистую карту, то есть стирает отбор, — и человек,
 * нажав её, начинает заново.
 *
 * Страница и сортировка не переносятся: на карте нет ни того, ни
 * другого, а вернувшись в список, человек ждёт начала выдачи, а не
 * седьмой страницы прошлого поиска.
 */
export function viewHref(
  lang: string, f: CatalogFilters, view: 'list' | 'map',
): string {
  const query = catalogHref(lang, f, 1).split('?')[1] ?? '';
  const params = new URLSearchParams(query);
  params.delete('page');
  if (view === 'map') params.delete('sort');
  const rest = params.toString();
  const path = view === 'map' ? `/${lang}/map` : `/${lang}`;
  return rest ? `${path}?${rest}` : path;
}

export function sortHref(lang: string, f: CatalogFilters, sort: CatalogSort) {
  return catalogHref(lang, { ...f, sort }, 1);
}

/** Та же подборка, другая страница. */
export function catalogHref(lang: string, f: CatalogFilters, page: number) {
  const p = new URLSearchParams();
  if (f.money) p.set('cur', f.money);
  if (f.deal) p.set('deal', f.deal);
  // Только в «Снять»: в покупке и в посуточной срок ничего не значит, и
  // параметр, который ни на что не влияет, в ссылке лишний.
  if (f.anyTerm && f.deal === 'rent') p.set('term', 'any');
  if (f.kind) p.set('kind', f.kind);
  if (f.region) p.set('region', f.region);
  if (f.city) p.set('city', f.city);
  if (f.zone) p.set('zone', f.zone);
  if (f.rooms) p.set('rooms', String(f.rooms));
  if (f.q) p.set('q', f.q);
  if (f.areaMin != null) p.set('area_from', String(f.areaMin));
  if (f.areaMax != null) p.set('area_to', String(f.areaMax));
  if (f.priceMin != null) p.set('from', String(f.priceMin));
  if (f.priceMax != null) p.set('to', String(f.priceMax));
  if (f.sort !== 'fresh') p.set('sort', f.sort);
  if (page > 1) p.set('page', String(page));
  const qs = p.toString();
  return qs ? `/${lang}?${qs}` : `/${lang}`;
}

export const hasAnyFilter = (f: CatalogFilters) =>
  Boolean(f.q || f.deal || f.kind || f.region || f.city || f.zone || f.rooms
    || f.areaMin != null || f.areaMax != null
    || f.priceMin != null || f.priceMax != null);

/**
 * Первая фотография объекта. В базе photos — массив объектов {url}, поэтому
 * сюда же стекается защита от мусора: пустого массива, элемента без url и
 * ссылки не по http.
 */
/**
 * Что считается ссылкой на снимок.
 *
 * Кроме чужих адресов принимается собственный путь «/photos/…»: снимки,
 * загруженные в наше хранилище, лежат там, и записывать их абсолютным
 * адресом нельзя — сменится домен, и все объявления покажут пустоту.
 *
 * Всё остальное отбрасывается молча: в этом поле могла оказаться строка
 * из старых данных, и падать из-за неё страница не должна.
 */
function isPhotoUrl(url: unknown): url is string {
  return typeof url === 'string'
    && (/^https?:\/\//i.test(url) || url.startsWith('/photos/'));
}

/**
 * Разворачивает склейку нескольких адресов в одном значении.
 *
 * Импорт со старого сайта записал все снимки объекта ОДНОЙ строкой,
 * соединив адреса вертикальной чертой, вместо массива из пяти строк.
 * Проверка «начинается с http» пропускала такую склейку целиком, и в
 * src уходил несуществующий адрес: пять снимков лежали в базе, а на
 * карточке стояла заглушка.
 *
 * Режем только там, где за чертой начинается НОВЫЙ адрес. Вертикальная
 * черта внутри URL законна, и деление по ней вслепую ломало бы
 * исправные ссылки.
 */
function unglue(url: string): string[] {
  return url.split(/\|(?=https?:\/\/|\/photos\/)/i);
}

/** Все годные адреса снимков, в порядке записи. */
function photoUrls(photos: unknown): string[] {
  if (!Array.isArray(photos)) return [];
  const out: string[] = [];
  for (const p of photos) {
    const raw = typeof p === 'string' ? p : (p as { url?: unknown })?.url;
    if (typeof raw !== 'string') continue;
    for (const url of unglue(raw)) if (isPhotoUrl(url)) out.push(url);
  }
  return out;
}

export function firstPhoto(photos: unknown): string | null {
  return photoUrls(photos)[0] ?? null;
}

export function allPhotos(photos: unknown): string[] {
  return photoUrls(photos);
}

/**
 * Условие поиска по адресу и району для PostgREST .or().
 *
 * Две вещи, которые ломались на живых данных.
 *
 * 1. Запятая. В .or() она разделяет условия, поэтому запрос «Чүй, кв» уезжал
 *    в PostgREST как два куска и возвращал «failed to parse logic tree» —
 *    человек видел пустой каталог вместо своей улицы. Значение берётся в
 *    кавычки, внутри экранируются кавычка и обратная косая.
 *
 * 2. Кыргызские буквы. Адрес в базе «Чүй», а человек набирает «Чуй». ilike
 *    регистр сглаживает, а ү и у — разные буквы, и совпадения не было.
 *    Ищем сразу по нескольким написаниям. Лишние варианты ничего не портят:
 *    они лишь добавляют условия через ИЛИ и никогда не сужают выдачу.
 */
const KG_TO_RU: Record<string, string> = { 'ү': 'у', 'ө': 'о', 'ң': 'н', 'Ү': 'У', 'Ө': 'О', 'Ң': 'Н' };
const RU_TO_KG: Record<string, string> = { 'у': 'ү', 'о': 'ө', 'н': 'ң', 'У': 'Ү', 'О': 'Ө', 'Н': 'Ң' };

const swap = (s: string, map: Record<string, string>) =>
  s.replace(/./gu, (ch) => map[ch] ?? ch);

export function searchVariants(q: string): string[] {
  return [...new Set([q, swap(q, KG_TO_RU), swap(q, RU_TO_KG)])];
}

/**
 * Запрос разбивается на слова, и каждое должно найтись. Подстрочный поиск
 * целиком тут бесполезен: адрес в базе «Чүй 120, кв. 5», а человек набирает
 * «Чуй кв 5» — такой подстроки в адресе нет, и выдача была пустой.
 *
 * Слов берём не больше пяти: это уже точный запрос, а каждое добавляет
 * условия в URL, который PostgREST принимает не бесконечной длины.
 */
export function searchTokens(q: string): string[] {
  return q
    .split(/[\s,;]+/u)
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
    .slice(0, 5);
}

/** Условие для одного слова: адрес или район, во всех написаниях. */
export function tokenFilter(token: string): string {
  const quoted = (v: string) => `"%${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}%"`;
  return searchVariants(token)
    .flatMap((v) => [`address.ilike.${quoted(v)}`, `zone.ilike.${quoted(v)}`])
    .join(',');
}

/**
 * Сколько дней назад агент подтверждал объект. Инвариант 5 держит actual_at
 * в актуальном состоянии, и это единственное, чем публичный каталог может
 * доказать посетителю, что объявление живое.
 */
export function daysSince(iso: string): number {
  const ms = Date.now() - new Date(iso).getTime();
  return Math.max(0, Math.floor(ms / 86400000));
}

/**
 * Цена для публичной части: «85 000 $», «38 000 сом», «85,000 $».
 *
 * В кабинете цена подписана кодом валюты — там это точнее, а посетителю
 * привычнее знак. Разделитель тысяч берётся по языку: англичанин ждёт
 * запятую, и «85 000» он читает хуже, чем «85,000». Пробел неразрывный,
 * иначе число ломается по строкам. Правило дизайн-системы: «1 500 000 сом».
 *
 * Сама по себе НЕ пересчитывает: цену назвал собственник в своей валюте,
 * и подменить её другим числом нельзя. Пересчёт — дело priceView ниже, и
 * он всегда помечен как пересчёт.
 */
const SOM: Record<string, string> = { ru: 'сом', ky: 'сом', en: 'som', zh: '索姆' };

/**
 * Знак валюты без числа — для подписи поля «цена до».
 *
 * Отдельно от publicMoney, потому что задача другая: там цена объекта, и
 * сом пишется словом рядом с числом; здесь нужен один короткий знак в
 * подписи, где числа нет вовсе.
 */
export function moneySign(lang: string, currency: string): string {
  if (currency === 'USD') return '$';
  if (currency === 'KGS') return SOM[lang] ?? 'KGS';
  return currency;
}

export function publicMoney(lang: string, v: number, currency: string): string {
  const locale = lang === 'en' ? 'en-US' : lang === 'zh' ? 'zh-CN' : 'ru-RU';
  const n = new Intl.NumberFormat(locale).format(v).replace(/\u00A0|\s/g, '\u00A0');
  if (currency === 'USD') return `${n}\u00A0$`;
  if (currency === 'KGS') return `${n}\u00A0${SOM[lang] ?? 'KGS'}`;
  return `${n}\u00A0${currency}`;
}

/**
 * Цена для показа в выбранной человеком валюте.
 *
 * Возвращает две строки. `main` — то, что стоит крупно; `note` — цена из
 * объявления, когда `main` получена пересчётом, и пусто, когда пересчёта
 * не было.
 *
 * Почему пересчёт ВСЕГДА помечен. Собственник назвал цену в своей валюте:
 * 55 000 долларов — это обязательство, 4 810 000 сомов по сегодняшнему
 * курсу — нет. Покажи второе как окончательное, и покупатель придёт с
 * сомами на сделку, которая идёт в долларах, а виновато будет агентство.
 * Поэтому у пересчитанного числа стоит «≈», а рядом — то, что написано в
 * объявлении.
 *
 * Нет курса или валюта третья — пересчёта нет, показывается исходная
 * цена. Это не обеднение: цена остаётся верной, просто не в той валюте,
 * которую выбрали.
 */
export function priceView(
  lang: string,
  price: number,
  currency: string,
  money: Money | null,
  somPerUsd: number | null,
): { main: string; note: string | null } {
  const original = publicMoney(lang, price, currency);
  if (!money || currency === money) return { main: original, note: null };

  const converted = convert(price, currency, money, somPerUsd);
  if (converted === null) return { main: original, note: null };

  // Округление до целого: доли сома и цента в цене квартиры — шум, а в
  // пересчитанном числе ещё и ложная точность.
  return {
    main: `≈\u00A0${publicMoney(lang, Math.round(converted), money)}`,
    note: original,
  };
}
