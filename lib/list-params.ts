import { whenDate } from './when';
/**
 * Разбор фильтров из строки запроса.
 *
 * Фильтры живут в URL, а не в состоянии компонента: так ссылку можно
 * отправить коллеге, а перезагрузка страницы не сбрасывает подбор условий.
 */
export const PAGE_SIZE = 20;

/**
 * Сколько строк берёт выгрузка в CSV.
 *
 * Не «все»: ответ Worker'а собирается в памяти. Было пять тысяч, и файл
 * молча обрезался, когда база их переросла. Теперь список длиннее предела
 * выгрузка не отдаёт вовсе и говорит об этом: см. tooLong.
 */
export const EXPORT_LIMIT = 20_000;

/**
 * Источник объекта в кабинете: чьи объекты показывать.
 *
 * Живёт только в CRM. В публичном каталоге такой возможности нет и быть не
 * должно: каталогом пользуются не только агенты, и внутреннее устройство
 * агентства их не касается.
 *
 * «Свои» — где ответственный я. Ответственный — listing-агент активного
 * мандата, а у черновика без мандата — тот, кто его завёл.
 */
export type Source = 'me' | 'org' | 'other' | string | null;

export type Dir = 'asc' | 'desc';

export type Filters = {
  deal: 'rent' | 'sale' | null;
  /** Колонка сортировки. Проверяется не здесь, а белым списком запроса. */
  sort: string | null;
  dir: Dir;
  role: string | null;
  /** Откуда пришёл клиент: код из lib/lead-source.ts или 'none'. */
  lead: string | null;
  /** Вкладка списка заявок. Проверяется страницей, здесь только переносится. */
  tab: string | null;
  src: Source;
  /** Срез «давно не подтверждали актуальность». */
  stale: boolean;
  /** Срез «расходится с house.kg». */
  house: boolean;
  zone: string | null;
  state: string | null;
  status: string | null;
  /** Этап воронки: приходит ссылкой из колонки доски. Проверяется не
   *  здесь, а белым списком запроса — список этапов живёт там. */
  stage: string | null;
  /** Исход предложения собственника. Своё поле, а не статус заявки:
   *  у собственника нет «квалифицирована», у заявки нет «сдали сами». */
  outcome: string | null;
  q: string | null;
  /** Пункт фильтра видов недвижимости, не сам вид: см. KIND_FILTER. */
  kind: string | null;
  /**
   * Числовые условия. Отдельными полями, а не словами в строке поиска:
   * «75» не говорит, квадратные это метры, тысячи сомов или дом номер 75,
   * и угадывать здесь значило бы иногда угадывать неверно.
   *
   * Валюта у бюджета своя: в работе и сомы и доллары, и «600» без валюты
   * сравнивало бы одно с другим.
   */
  budgetFrom: number | null;
  budgetTo: number | null;
  cur: 'KGS' | 'USD';
  areaFrom: number | null;
  areaTo: number | null;
  rooms: number | null;
  /** Чего не записано у потребности: см. GAP_FILTER. */
  gap: string | null;
  /** Потребности без движения: см. QUIET_FILTER. */
  quiet: string | null;
  /** Контакты: только те, у кого есть потребность в работе. */
  open: boolean;
  page: number;
};

const DEALS = ['rent', 'sale'];
const STATES = ['draft', 'published', 'withdrawn'];
/**
 * Что принимается в поле «статус» у потребностей.
 *
 * ПОСЛЕДНИЕ ДВА — НЕ СТАТУСЫ, а этапы при статусе «отвал»: седьмого
 * значения CHECK статуса не знает. В отборе они ведут себя как статусы,
 * и список обязан их пропускать. Забыл — и отбор молча отдаёт всё
 * подряд, потому что неизвестное значение здесь не ошибка, а null.
 * Ровно так «отказ от сотрудничества» и не работал после выкладки:
 * пункт в выпадающем списке был, а отбора по нему не было.
 */
const REQ_STATUSES = [
  'new', 'qualified', 'in_showings', 'in_deal', 'closed', 'lost',
  'refused', 'self_found',
];

/** Исходы предложений собственников: своё измерение, своё поле. */
const OFFER_OUTCOMES = ['won', 'lost', 'self_found', 'refused', 'open'];

/**
 * «Не заполнено» — те же четыре условия, что названы в карточке и на
 * доске (missingTerms): по ним ищет подбор. «any» — нет хотя бы одного.
 */
export const GAP_FILTER: Record<string, string> = {
  any: 'чего-то не хватает',
  budget: 'нет бюджета',
  zone: 'нет района',
  area: 'нет площади',
  kind: 'нет типа',
};

/** «Забытые»: больше месяца ни звонка, ни записи, ни задачи. */
export const QUIET_FILTER: Record<string, string> = {
  1: 'молчим больше месяца',
  hot: 'забыты после КП',
};

const pick = (v: string | undefined, allowed: string[]) =>
  v && allowed.includes(v) ? v : null;

/**
 * Число из строки запроса — или null.
 *
 * Пустое поле, пробел и «абв» одинаково значат «условия нет». Ноль
 * значит ноль и проходит: бюджет «до 0» бессмыслен, но площадь от 0 —
 * нет, и выбрасывать ноль заодно со мусором было бы самовольно.
 */
const num = (v: string | undefined) => {
  const parsed = Number.parseFloat((v ?? '').replace(',', '.'));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

export function parseFilters(sp: Record<string, string | string[] | undefined>): Filters {
  const one = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const page = Number.parseInt(one('page') ?? '1', 10);

  return {
    deal: pick(one('deal'), DEALS) as Filters['deal'],
    // Имя колонки сюда проходит любое: разбирать его здесь значило бы
    // держать список колонок в двух местах. Единственный белый список —
    // в запросе, он же и защищает от подстановки в SQL.
    sort: one('sort')?.trim() || null,
    dir: one('dir') === 'asc' ? 'asc' : 'desc',
    role: one('role')?.trim() || null,
    lead: one('lead')?.trim() || null,
    tab: one('tab')?.trim() || null,
    zone: one('zone')?.trim() || null,
    state: pick(one('state'), STATES),
    status: pick(one('status'), REQ_STATUSES),
    stage: one('stage')?.trim() || null,
    outcome: pick(one('outcome'), OFFER_OUTCOMES),
    q: one('q')?.trim() || null,
    kind: one('kind')?.trim() || null,
    budgetFrom: num(one('bmin')),
    budgetTo: num(one('bmax')),
    cur: one('cur') === 'USD' ? 'USD' : 'KGS',
    areaFrom: num(one('amin')),
    areaTo: num(one('amax')),
    rooms: num(one('rooms')),
    gap: pick(one('gap'), Object.keys(GAP_FILTER)),
    quiet: pick(one('quiet'), Object.keys(QUIET_FILTER)),
    open: one('open') === '1',
    src: one('src')?.trim() || null,
    // Срез «давно не подтверждали» живёт в адресе, как и всё остальное:
    // список с ним пересылают коллеге и открывают из закладки.
    stale: one('stale') === '1',
    house: one('house') === '1',
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
}

/** Ссылка с тем же набором фильтров и другой страницей. */
export function pageHref(base: string, f: Filters, page: number) {
  const p = new URLSearchParams();
  if (f.deal) p.set('deal', f.deal);
  if (f.stale) p.set('stale', '1');
  if (f.house) p.set('house', '1');
  if (f.zone) p.set('zone', f.zone);
  if (f.state) p.set('state', f.state);
  if (f.status) p.set('status', f.status);
  if (f.stage) p.set('stage', f.stage);
  if (f.outcome) p.set('outcome', f.outcome);
  if (f.q) p.set('q', f.q);
  if (f.kind) p.set('kind', f.kind);
  if (f.budgetFrom != null) p.set('bmin', String(f.budgetFrom));
  if (f.budgetTo != null) p.set('bmax', String(f.budgetTo));
  if (f.budgetFrom != null || f.budgetTo != null) p.set('cur', f.cur);
  if (f.areaFrom != null) p.set('amin', String(f.areaFrom));
  if (f.areaTo != null) p.set('amax', String(f.areaTo));
  if (f.rooms != null) p.set('rooms', String(f.rooms));
  if (f.gap) p.set('gap', f.gap);
  if (f.quiet) p.set('quiet', f.quiet);
  if (f.open) p.set('open', '1');
  if (f.src) p.set('src', f.src);
  if (f.role) p.set('role', f.role);
  if (f.lead) p.set('lead', f.lead);
  if (f.tab) p.set('tab', f.tab);
  if (f.sort) { p.set('sort', f.sort); p.set('dir', f.dir); }
  if (page > 1) p.set('page', String(page));
  const qs = p.toString();
  return qs ? `${base}?${qs}` : base;
}

/**
 * Валюта так, как её пишут здесь, а не как она значится в справочнике.
 *
 * В таблицах стояло «107 100 KGS». Никто в Бишкеке так не говорит и не
 * пишет: цену называют в сомах и в долларах. Трёхбуквенный код — это
 * язык банковской выписки, и в списке объектов он заставляет читателя
 * переводить про себя на каждой строке.
 *
 * Неизвестный код печатается как есть: выдумать знак валюты, которой не
 * знаешь, хуже, чем показать её код.
 */
export const CURRENCY: Record<string, string> = {
  KGS: 'сом',
  USD: '$',
  EUR: '€',
  RUB: '₽',
};

export const money = (v: number | null, c = 'USD') =>
  v == null ? '—' : `${new Intl.NumberFormat('ru-RU').format(v)} ${CURRENCY[c] ?? c}`;

/**
 * Дата в списках кабинета.
 *
 * Короткая, а не «28 нояб. 2026 г.»: во всех четырёх таблицах дата стоит
 * колонкой, и словесный месяц занимал там на треть больше места, чем
 * цифры, — за счёт соседних колонок, которые из-за этого переносились.
 * В прозе эта функция не используется ни разу: только ячейки таблиц и
 * мелкие подписи.
 */
export const day = (v: string | null) =>
  whenDate(v) || '—';

/**
 * Ссылка на тот же список, отсортированный по колонке.
 *
 * Повторный щелчок по той же колонке переворачивает порядок. Новая колонка
 * начинается с убывания: в CRM первым нужен верх списка — самая дорогая
 * сделка, самый свежий объект, — а не начало алфавита.
 */
export function sortHref(base: string, f: Filters, col: string) {
  const dir: Dir = f.sort === col && f.dir === 'desc' ? 'asc' : 'desc';
  return pageHref(base, { ...f, sort: col, dir, page: 1 }, 1);
}

/**
 * Ссылка на выгрузку с теми же условиями, что и на экране.
 *
 * Номер страницы не переносится намеренно: файл содержит весь список, а не
 * ту страницу, с которой его попросили.
 */
export function exportHref(base: string, f: Filters) {
  return pageHref(`${base}/export`, f, 1);
}
