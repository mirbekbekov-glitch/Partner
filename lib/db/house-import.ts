import 'server-only';
import { all, batch, now, one, stmt, toJson } from './sql';
import { auditStmt } from './audit';
import { searchText } from './normalize';
import { AGENCY_NAME } from '@/lib/agency';
import { fetchSearchPage, parseListingPage } from '@/lib/market/house-kg';
import { attrsOf } from '@/lib/market/house-attrs';
import { zoneOfPlace } from '@/lib/market/bishkek-places';
import { cityOf, regionOf as regionByCity } from '@/lib/geo';
import { regionOf } from '@/lib/mhouse';

/**
 * Перенос СВОИХ объявлений с house.kg в кабинет.
 *
 * ЗАЧЕМ. На площадке под аккаунтом агентства висело шестьдесят шесть
 * объявлений, а в кабинете лежало пять. Шестьдесят одно объявление
 * существовало только на чужом сайте: подбор их не находил, оценка по
 * ним не считала, в выгрузку они не попадали, и завести их заново
 * означало перепечатать шестьдесят одну карточку руками.
 *
 * ОТКУДА БЕРУТСЯ. Из индекса рынка — тех строк, что собрал проход по
 * дилеру (crawlDealer в lib/market/crawl.ts). Своё там помечено именем
 * агентства, и помечено надёжно: проход идёт по сводной выдаче продавца,
 * а не угадывает по телефону. Отдельного обхода здесь нет намеренно —
 * второй список своих объявлений разошёлся бы с первым.
 *
 * ЧЕГО В ИНДЕКСЕ НЕТ. Описания, снимков и координат: выдача поиска их не
 * показывает. За ними приходится идти на страницу объявления, по одной
 * на объявление, — поэтому перенос и ограничен порцией за прогон.
 *
 * ЧЕРНОВИКИ, А НЕ ПУБЛИКАЦИИ, по тому же инварианту, что и перенос со
 * старого сайта: без активного мандата объект публиковать нельзя, а
 * договоров на площадке нет. Перенос не заводит мандатов и не трогает
 * publication_state. Опубликовать разом шестьдесят одно объявление
 * означало бы ещё и шестьдесят одно сообщение в телеграм-группу.
 *
 * ПЕРЕНОС ТОЛЬКО ЗАВОДИТ, НИКОГДА НЕ ПРАВИТ — тоже как старый. Один раз
 * перенесённая карточка принадлежит агентству: агент уточнил адрес,
 * перезалил снимки, завёл договор. Ночное переписывание тем, что лежит на
 * площадке, стёрло бы эту работу молча.
 */

/** Отметка источника: по ней видно, что карточка приехала, а не заведена. */
export const HOUSE_SOURCE = 'house.kg';

/**
 * Привезено ли объявление с самой площадки.
 *
 * Выгружать такое назад нельзя: на house.kg оно уже стоит, и вторая
 * копия — дубль нашего же объявления. Решение владельца, 21.12.2026.
 *
 * Отдельной функцией, а не сравнением со строкой по месту: спрашивают об
 * этом фид, карточка объекта, список и кнопка «Опубликовать», и все
 * четверо обязаны отвечать одинаково.
 */
export function fromHouse(source: string | null | undefined): boolean {
  return source === HOUSE_SOURCE;
}

/**
 * Опубликованное, привезённое с площадки, — списком идентификаторов.
 *
 * Нужно фиду: витрина колонку `source` не отдаёт и отдавать не должна
 * (см. COLUMNS в lib/db/catalog.ts — это публичный состав), а решать
 * про дубль по приставке «hk-» в идентификаторе значило бы завести
 * второй признак источника рядом с настоящим.
 *
 * Одним запросом на весь фид, а не запросом на объект: фид
 * пересобирается на каждый заход площадки.
 */
export async function importedIds(): Promise<Set<string>> {
  const rows = await all<{ id: string }>(
    `select id from objects
      where source = ? and publication_state = 'published'`,
    HOUSE_SOURCE,
  );
  return new Set(rows.map((r) => r.id));
}

/**
 * Приставка к идентификатору объекта.
 *
 * Идентификатор площадки берётся как есть и становится частью нашего: по
 * нему повторный прогон узнаёт своё, и ему не нужна отдельная колонка
 * связи. Та же мысль, что у переноса со старого сайта, где приставка
 * «site-».
 */
const PREFIX = 'hk-';

/** Сколько страниц объявлений читаем за прогон. */
const PER_RUN = 70;

/** Пауза между запросами к площадке. */
const PAUSE_MS = 1000;

export type HouseImportReport = {
  /** Своих объявлений в индексе рынка. */
  own: number;
  /** Сколько из них уже перенесено раньше. */
  already: number;
  /** Заведено черновиков за этот прогон. */
  imported: number;
  /** Страница объявления не ответила — попробуем в следующий прогон. */
  unreachable: number;
  /** Пропущено, с причинами. */
  skipped: number;
  reasons: Record<string, number>;
  /** На кого записаны черновики. */
  agentId: string | null;
  note?: string;
};

type OwnRow = {
  source_id: string;
  url: string;
  deal_type: 'rent' | 'sale';
  kind: string;
  city: string;
  address: string | null;
  rooms: number | null;
  area: number | null;
  floor: number | null;
  floors_total: number | null;
  price_usd_minor: number | null;
  price_kgs_minor: number | null;
  rent_period: 'month' | 'day' | null;
  place_code: number | null;
};

/**
 * Чей черновик. Как и у переноса со старого сайта: старший
 * администратор — тот, кто в состоянии раздать карточки дальше. Нет
 * администратора — перенос отказывается работать, а не выдумывает
 * автора: карточка без хозяина потерялась бы.
 */
async function importOwner(): Promise<string | null> {
  const row = await one<{ id: string }>(
    `select id from agents
      where role = 'admin' and status = 'approved'
      order by created_at limit 1`,
  );
  return row?.id ?? null;
}

/**
 * Срок аренды в днях — из того, за что площадка берёт цену.
 *
 * «В сутки» — посуточная аренда, «в месяц» — долгий срок. Это не
 * домысел: в выдаче посуточные и месячные объявления стоят рядом, и
 * rent_period как раз их и различает. У продажи срока нет.
 *
 * Границы те же, которыми срок читает выгрузка (mhouseTerm): меньше
 * тридцати дней — посуточно, больше ста восьмидесяти — долгий срок.
 */
function termOf(row: OwnRow): { min: number | null; max: number | null } {
  if (row.deal_type !== 'rent') return { min: null, max: null };
  if (row.rent_period === 'day') return { min: 1, max: 29 };
  if (row.rent_period === 'month') return { min: 365, max: null };
  return { min: null, max: null };
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function importOwnListings(): Promise<HouseImportReport> {
  const base: HouseImportReport = {
    own: 0, already: 0, imported: 0, unreachable: 0,
    skipped: 0, reasons: {}, agentId: null,
  };

  // Только живые: снятое с площадки объявление заводить в кабинет
  // незачем, оно кончилось.
  const own = await all<OwnRow>(
    `select source_id, url, deal_type, kind, city, address,
            rooms, area, floor, floors_total,
            price_usd_minor, price_kgs_minor, rent_period, place_code
       from market_listings
      where source = 'house.kg' and seller_name = ? and gone_at is null
      order by first_seen_at`,
    AGENCY_NAME,
  );
  if (own.length === 0) return { ...base, note: 'своих объявлений в индексе рынка нет' };

  const known = new Set(
    (await all<{ id: string }>(
      `select id from objects where id like ?`, `${PREFIX}%`,
    )).map((r) => r.id),
  );

  const queue = own.filter((r) => !known.has(PREFIX + r.source_id));
  const report: HouseImportReport = {
    ...base, own: own.length, already: own.length - queue.length,
  };
  if (queue.length === 0) return report;

  const agentId = await importOwner();
  if (!agentId) {
    return {
      ...report,
      note: 'нет одобренного администратора — заводить черновики не на кого',
    };
  }
  report.agentId = agentId;

  const countSkip = (why: string) => {
    report.skipped++;
    report.reasons[why] = (report.reasons[why] ?? 0) + 1;
  };

  for (const row of queue.slice(0, PER_RUN)) {
    await pause(PAUSE_MS);

    const html = await fetchSearchPage(row.url);
    if (html === null) {
      // НЕ пропуск: площадка могла просто не ответить. Объявление
      // останется в очереди и приедет следующим прогоном.
      report.unreachable++;
      continue;
    }

    const page = parseListingPage(html);

    // Адрес — единственное, без чего карточку заводить нельзя: он
    // обязателен у объекта и по нему же идёт поиск. Остальное агент
    // дозаполнит, и кабинет ему прямо скажет, чего не хватает.
    if (!row.address) {
      countSkip('в объявлении нет адреса');
      continue;
    }

    const usd = row.price_usd_minor;
    const price = usd ?? row.price_kgs_minor;
    if (!price) {
      countSkip('цена не распознана');
      continue;
    }

    const term = termOf(row);
    const at = now();
    const id = PREFIX + row.source_id;
    const city = cityOf(row.city, row.address);
    // Район — по коду места со страницы. Справочник бишкекский, поэтому
    // у других городов поле остаётся пустым.
    const zone = city === 'Бишкек'
      ? zoneOfPlace(attrsOf(html).get(row.source_id)?.place ?? row.place_code) : null;

    await batch([
      stmt(
        `insert into objects (
           id, kind, deal_type, address, city, zone, rooms, area, floor, floors_total,
           price_minor, currency, photos, description,
           latitude, longitude, region, term_days_min, term_days_max,
           source, search_text,
           publication_state, published_at, actual_at,
           created_by_agent_id, created_at, updated_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                 'draft', null, ?, ?, ?, ?)`,
        id, row.kind, row.deal_type, row.address, city, zone,
        row.rooms, row.area, row.floor, row.floors_total,
        price, usd ? 'USD' : 'KGS',
        // Снимки остаются ссылками на хранилище площадки. Это НАШИ
        // снимки — агентство само их туда и загрузило, — но лежат они на
        // чужом сервере, и однажды он их оттуда уберёт. Перенести их в
        // своё хранилище стоит, и это отдельная работа: шестьдесят шесть
        // объявлений — это около тысячи файлов, и тащить их тем же
        // прогоном, который и так ходит по страницам, нельзя.
        toJson(page.images), page.description,
        page.latitude, page.longitude,
        // Регион выводится из города той же функцией, которой его читает
        // выгрузка. Не вывелся — остаётся пустым, и кабинет скажет об
        // этом строкой «не уйдёт на house.kg».
        regionOf(city, null) ?? regionByCity(city),
        term.min, term.max,
        HOUSE_SOURCE, searchText(row.address, city, zone),
        at, agentId, at, at,
      ),
      // В журнале «система»: карточку завёл не агент, а расписание.
      auditStmt('objects', id, 'insert', null, {
        source: HOUSE_SOURCE, url: row.url, address: row.address, price_minor: price,
      }),
    ]);

    report.imported++;
  }

  return report;
}
