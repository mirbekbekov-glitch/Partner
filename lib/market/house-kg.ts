/**
 * Чтение публичных объявлений house.kg: аналоги для оценки рынка.
 *
 * ЗАЧЕМ. Оценка «по рынку» без рынка — выдумка. Своя база мала: по связке
 * «район + комнаты + площадь» в ней найдётся два объекта, а на двух
 * средней цены не бывает. Аналоги берутся там, где их тысячи.
 *
 * ОТКУДА ИМЕННО. Со страниц ПОИСКА — тех самых, что открывает человек в
 * браузере. Внутренний /api/ площадки закрыт в её robots.txt, и мы туда
 * не ходим: запрет площадки — её право, а не препятствие, которое надо
 * обойти. Одна страница поиска отдаёт сорок карточек, и в каждой уже есть
 * всё, что нужно оценке. Ходить за каждым объявлением отдельно значило бы
 * сорокакратный трафик ради тех же чисел.
 *
 * ЧТО ЭТОТ МОДУЛЬ НЕ ДЕЛАЕТ. Не ходит в базу и не знает о ней. Поэтому
 * разбор проверяется на сохранённом снимке настоящей страницы
 * (tests/fixtures/house-kg-search.html) без сети и без базы.
 */


import { attrsOf, type HouseAttrs } from './house-attrs';

/** Сделка, как она называется во всей базе. */
export type DealType = 'rent' | 'sale';

/** Тип объекта, как он называется во всей базе. */
export type Kind = 'flat' | 'room' | 'house' | 'land' | 'commercial' | 'garage';

/**
 * Разделы площадки. ТОЛЬКО ПРОВЕРЕННЫЕ ЖИВЫМИ ЗАПРОСАМИ.
 *
 * Каждый адрес здесь открывался и отдавал список с ожидаемым заголовком
 * («Аренда комнат в Бишкеке» и так далее). Угаданных адресов тут нет
 * сознательно: раздел, вписанный наугад, молча не работает.
 *
 * Коммерции тут сперва не было: по напрашивающимся именам площадка
 * отвечала 404, и я честно записал, что адреса не знаю. Настоящий нашёлся
 * не угадыванием, а из хлебных крошек реального объявления —
 * «kommercheskaia» через «ia», а не «kommercheskuyu». Так же можно найти
 * и остальные, если понадобятся.
 */
export const SECTIONS: ReadonlyArray<{ deal: DealType; kind: Kind; path: string }> = [
  { deal: 'sale', kind: 'flat', path: 'kupit-kvartiru' },
  { deal: 'rent', kind: 'flat', path: 'snyat-kvartiru' },
  { deal: 'sale', kind: 'room', path: 'kupit-komnatu' },
  { deal: 'rent', kind: 'room', path: 'snyat-komnatu' },
  { deal: 'sale', kind: 'house', path: 'kupit-dom' },
  { deal: 'rent', kind: 'house', path: 'snyat-dom' },
  { deal: 'sale', kind: 'land', path: 'kupit-uchastok' },
  { deal: 'sale', kind: 'commercial', path: 'kupit-kommercheskaia-nedvijimost' },
  { deal: 'rent', kind: 'commercial', path: 'snyat-kommercheskaia-nedvijimost' },
];

/**
 * Города площадки: её собственный код.
 *
 * Бишкеком дело не ограничивается, и это выяснилось неприятным путём. В
 * индексе не нашлось НИ ОДНОГО нашего объявления, хотя у агентства на
 * площадке их десятки. Оказалось, что большинство — загородные: Бостери,
 * Сары-Ой, Кашка-Суу. Обход читал только Бишкек и пройти мимо них не мог
 * физически.
 *
 * Коды взяты не перебором и не наугад, а из хлебных крошек самих
 * объявлений: там стоит ссылка на раздел с town=…. Каждый проверен —
 * выдача отдаёт заголовок с нужным названием («Продажа домов в
 * с. Сары-Ой»).
 *
 * Список пополняется тем же способом: открыть своё объявление в новом
 * месте и взять код из его хлебных крошек.
 */
export const TOWNS: Readonly<Record<string, number>> = {
  'Бишкек': 2,
  'с. Бостери': 329,
  'с. Сары-Ой': 426,
  'с. Кашка-Суу': 173,
};

/** Одна карточка со страницы поиска. */
export type MarketCard = {
  /** Идентификатор объявления у площадки: часть адреса после /details/. */
  sourceId: string;
  url: string;
  rooms: number | null;
  area: number | null;
  floor: number | null;
  floorsTotal: number | null;
  /** Цена целыми долларами. Аренда часто идёт только в сомах. */
  priceUsd: number | null;
  /** Цена целыми сомами. Продажа иногда идёт только в долларах. */
  priceKgs: number | null;
  /**
   * За какой срок цена. У продажи — null, у аренды обязателен.
   *
   * Посуточная аренда — ДРУГОЙ РЫНОК: 2 200 сом в сутки и 63 000 сом в
   * месяц стоят в одной выдаче рядом. Смешав их в одной медиане, мы
   * получим число, которого на рынке нет.
   */
  period: 'month' | 'day' | null;
  address: string | null;
  /** Город из первой части адреса: «Бишкек, Медерова 44/2» → «Бишкек». */
  city: string | null;
  /** Кто продаёт — по бейджу И подписи сразу, см. sellerOf(). */
  sellerKind: 'owner' | 'agency' | 'unknown';
  sellerName: string | null;
  views: number | null;
  favorites: number | null;
  /** Площадка пометила объявление поднятым. */
  bumped: boolean;
  /** Что написано на карточке словами: «4 часа назад». */
  bumpedText: string | null;
  /** Собственная метка площадки: «Выше рынка на 74.27%». Чужая оценка. */
  marketNote: string | null;
  /**
   * Вид объекта по заголовку карточки, см. kindOf().
   *
   * В разделах он известен заранее из адреса раздела, и там это поле
   * только подтверждает его. Нужно оно в выдаче одного продавца: там в
   * одном списке лежат квартира, участок и паркинг.
   */
  kind: Kind | null;
  /** Состояние, серия и год — кодами площадки, см. house-attrs.ts. */
  attrs: HouseAttrs;
};

/** Разбор страницы: что получилось и что отброшено, с причинами. */
export type ParseResult = {
  cards: MarketCard[];
  skipped: Record<string, number>;
};

/**
 * Границы правдоподобного курса сома к доллару.
 *
 * Нужны не для точности курса, а чтобы отличить цену от платежа по
 * ипотеке, который стоит в той же карточке («167 514 сом в мес»).
 * Перепутать их значит оценить квартиру в 167 тысяч вместо 23 миллионов,
 * и ошибка эта тихая: число выглядит правдоподобно.
 *
 * Курс держится около 87. Вилка 60–130 переживёт любое его движение и
 * остаётся непроходимой для постороннего числа: у платежа по ипотеке
 * отношение к долларовой цене выходит меньше единицы.
 */
const RATE_MIN = 60;
const RATE_MAX = 130;

/**
 * Запись денежной суммы: «25 935 000» или «514».
 *
 * Группы по три цифры заданы ЯВНО, и это не придирка к форматированию.
 * Раньше число бралось как «любые цифры и пробелы подряд», и в карточке
 * с адресом «Токомбаева 21/6» к цене приклеивалась шестёрка из номера
 * дома: вместо 25 935 000 получалось 625 935 000, отношение к доллару
 * выходило за границы курса, и ВСЯ КАРТОЧКА МОЛЧА ОТБРАСЫВАЛАСЬ. Нашлось
 * это только прогоном разбора по настоящему снимку страницы.
 */
const MONEY = '(\\d{1,3}(?:[\\s\\u00a0\\u202f]\\d{3})+|\\d+)';

/** Границы правдоподобной цены в долларах: отсев опечаток и «1 $». */
const PRICE_MIN_USD = 50;
const PRICE_MAX_USD = 20_000_000;

function countSkip(skipped: Record<string, number>, reason: string): void {
  skipped[reason] = (skipped[reason] ?? 0) + 1;
}

/** Адрес страницы поиска. Страница первая — без параметра, как у них. */
export function searchUrl(path: string, town: number, page = 1): string {
  const base = `https://www.house.kg/${path}?town=${town}`;
  return page > 1 ? `${base}&page=${page}` : base;
}

/**
 * Выдача одного продавца: всё, что он выложил, одним списком.
 *
 * Города здесь НЕ задаются намеренно. Разделы с town= пришлось бы
 * перечислять, и перечисление ровно это и проваливало: 3 декабря 2026
 * обход по нашим четырём городам нашёл 60 объявлений из 66, а шесть
 * оставшихся оказались в с. Кош-Кол, которого в TOWNS нет, и в разделе
 * «паркинг», которого нет в SECTIONS. Сводная выдача отдаёт их все, и
 * новый город в ней появится сам — без правки списка.
 *
 * Вид объекта берётся из карточки (kindOf), а не из адреса раздела: в
 * этой выдаче рядом стоят квартира, участок и паркинг.
 */
export function dealerUrl(deal: DealType, dealer: number, page = 1): string {
  const base = `https://www.house.kg/${deal === 'sale' ? 'kupit' : 'snyat'}?dealer=${dealer}`;
  return page > 1 ? `${base}&page=${page}` : base;
}

/**
 * Вид объекта по заголовку карточки.
 *
 * Заголовок площадки устроен однообразно: «2-комн. кв., 92,6 м², 2 этаж
 * из 9», «Участок, 4,4 сотки», «Коммерческая недвижимость, 280 м²»,
 * «Дом, 6 и более комнат», «Паркинг». Проверено на живой выдаче
 * 3 декабря 2026.
 *
 * Паркинг ложится в 'garage': так он и назван в ограничении таблицы
 * market_listings, заведённом ещё при её создании.
 *
 * Не распознали — null. Обход тогда возьмёт вид раздела, а в выдаче
 * продавца пропустит карточку: записать «квартиру» наугад хуже, чем не
 * записать, потому что по виду считается медиана рынка.
 */
export function kindOf(cardHtml: string): Kind | null {
  const flat = text(cardHtml);
  if (/Коммерческая недвижимость/i.test(flat)) return 'commercial';
  if (word(flat, 'Паркинг|Гараж')) return 'garage';
  if (/\d+-комн\.\s*кв\./i.test(flat) || word(flat, 'Квартира')) return 'flat';
  if (word(flat, 'Участок')) return 'land';
  if (word(flat, 'Комната')) return 'room';
  if (word(flat, 'Дом|Таунхаус')) return 'house';
  return null;
}

/**
 * Целое слово из перечисления — с кириллицей, а не через `\b`.
 *
 * `\b` в JavaScript считает словесными только латиницу, цифры и
 * подчёркивание, поэтому `/\bУчасток\b/` не находит «Участок, 4,4 сотки»
 * вообще: перед «У» граница по этому счёту не стоит. Проверка на это есть
 * в наборе тестов — она же его и выловила.
 *
 * Граница нужна, чтобы «Дом» не срабатывал на «Домофон», а «Комната» —
 * на «Комнаты».
 */
function word(haystack: string, alternatives: string): boolean {
  return new RegExp(
    `(?<![А-Яа-яЁёA-Za-z])(?:${alternatives})(?![А-Яа-яЁёA-Za-z])`,
    'i',
  ).test(haystack);
}

/** Текст без разметки: теги в пробелы, сущности — на место. */
export function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&laquo;/g, '«')
    .replace(/&raquo;/g, '»')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Число из записи вида «23 652 000» — с любыми пробелами внутри. */
function amount(raw: string): number | null {
  const digits = raw.replace(/[\s  ]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  const value = Number(digits);
  return Number.isFinite(value) ? value : null;
}

/**
 * Характеристики объявления: комнаты, площадь, этажи.
 *
 * Площадка рисует одно объявление ДВУМЯ карточками — полной и сжатой, —
 * и поля в них записаны по-разному:
 *
 *   полная:  «2-комн. кв., 92 м², 5 этаж из 10»  — одной строкой-заголовком
 *   сжатая:  «Квартира | 2 комн. | 92 м² | 5/10 этаж» — отдельными полями
 *
 * Читаются обе. Пока читалась только первая, вся аренда теряла заголовок
 * и отбрасывалась: у сжатой карточки строки-заголовка нет вовсе.
 *
 * Участок измеряется сотками, и они переводятся в метры (сотка — ровно
 * 100 м²). Это пересчёт, а не выдумка: без него площадь участка в 8 соток
 * встала бы в один ряд с квартирой в 8 м².
 */
export function specsOf(cardHtml: string): {
  rooms: number | null;
  area: number | null;
  floor: number | null;
  floorsTotal: number | null;
} {
  const t = text(cardHtml);

  const rooms = t.match(/(\d+)\s*-?\s*комн/i);
  const area = t.match(/([\d.,]+)\s*м²/i);
  const sotka = t.match(/([\d.,]+)\s*сот/i);
  // «5 этаж из 10» — полная карточка, «5/10 этаж» — сжатая.
  const floorFull = t.match(/(\d+)\s*этаж\s*из\s*(\d+)/i);
  const floorShort = t.match(/(\d+)\s*\/\s*(\d+)\s*этаж/i);
  const floorOnly = t.match(/(\d+)\s*этаж/i);

  const num = (raw: string | undefined): number | null => {
    if (raw === undefined) return null;
    const v = Number(raw.replace(',', '.'));
    return Number.isFinite(v) && v > 0 ? v : null;
  };

  const metres = num(area?.[1]);
  const sotki = num(sotka?.[1]);

  const floors = floorFull ?? floorShort;

  return {
    rooms: rooms ? Number(rooms[1]) : null,
    area: metres ?? (sotki === null ? null : sotki * 100),
    floor: floors ? Number(floors[1]) : floorOnly ? Number(floorOnly[1]) : null,
    floorsTotal: floors ? Number(floors[2]) : null,
  };
}

/**
 * Цены карточки: сколько, в чём и за какой срок.
 *
 * ПРОДАЖА. В карточке три числа: цена в сомах, цена в долларах и ПЛАТЁЖ
 * ПО ИПОТЕКЕ («167 514 сом в мес»). Платёж отсекается дважды. Во-первых,
 * у него есть срок, а у цены продажи срока не бывает — числа со сроком
 * при продаже не рассматриваются вовсе. Во-вторых, пара валют обязана
 * сойтись по курсу: у платежа отношение к долларовой цене меньше единицы.
 * Двух проверок, а не одной, потому что цена — то место, где тихая ошибка
 * стоит дороже всего: 167 тысяч вместо 23 миллионов выглядят правдоподобно.
 *
 * АРЕНДА. Здесь всё наоборот: срок ОБЯЗАТЕЛЕН, а вторая валюта почти
 * всегда отсутствует — площадка пишет «63 000 ⃀ / мес» и больше ничего.
 * Требовать пару значило бы выбросить аренду целиком, что и происходило,
 * пока разбор не прогнали по живой странице.
 *
 * Объявление аренды без срока отбрасывается. Назначить ему месяц «по
 * умолчанию» нельзя: в той же выдаче лежит посуточная, и ошибка сделала
 * бы комнату за 2 200 в сутки комнатой за 2 200 в месяц.
 */
export function parsePrices(
  cardHtml: string,
  deal: DealType,
): { usd: number | null; kgs: number | null; period: 'month' | 'day' | null } | null {
  const flat = text(cardHtml);

  type Token = { value: number; currency: 'usd' | 'kgs'; period: 'month' | 'day' | null };
  const tokens: Token[] = [];

  // Числа ищутся ПО ТЕКСТОВЫМ УЗЛАМ разметки, а не по всей карточке
  // подряд. Причина конкретная: рядом с ценой стоит счётчик фотографий,
  // и в сплошном тексте «… 30 306 250 ⃀» число «30 306 250» выглядит
  // правильно сгруппированным — ровно так к цене и приклеивалась
  // соседняя цифра. В разметке же счётчик лежит в своём узле, а цена в
  // своём, и приклеиваться нечему.
  //
  // Комментарии разметки убираются заранее: площадка ставит «<!-- -->»
  // прямо внутри цены, между суммой и сроком.
  const clean = cardHtml.replace(/<!--[\s\S]*?-->/g, '');
  const re = new RegExp(
    MONEY + '\\s*(⃀|сом|\\$)\\s*(?:(?:/|в)\\s*(мес[а-я]*|сут[а-я]*))?',
    'gi',
  );

  for (const node of clean.matchAll(/>([^<]{1,80})</g)) {
    const piece = text(node[1]);
    if (!/⃀|сом|\$/.test(piece)) continue;

    for (const m of piece.matchAll(re)) {
      const value = amount(m[1]);
      if (value === null) continue;

      const currency = m[2] === '$' ? 'usd' : 'kgs';
      const periodWord = (m[3] ?? '').toLowerCase();
      const period = periodWord.startsWith('сут') ? 'day'
        : periodWord.startsWith('мес') ? 'month'
        : null;

      tokens.push({ value, currency, period });
    }
  }

  if (deal === 'sale') {
    // Числа со сроком при продаже — это ипотека, а не цена.
    const usd = tokens.filter((t) => t.period === null && t.currency === 'usd');
    const kgs = tokens.filter((t) => t.period === null && t.currency === 'kgs');

    for (const u of usd) {
      if (u.value < PRICE_MIN_USD || u.value > PRICE_MAX_USD) continue;
      for (const k of kgs) {
        const rate = k.value / u.value;
        if (rate >= RATE_MIN && rate <= RATE_MAX) {
          return { usd: u.value, kgs: k.value, period: null };
        }
      }
    }

    // Пара не сошлась — цены нет. Одинокое число при продаже не берём:
    // ровно так и выглядит платёж по ипотеке, если срок не написан.
    return null;
  }

  const withPeriod = tokens.filter((t) => t.period !== null);

  // Часть объявлений аренды срока не пишет вовсе, но называет ОБЕ валюты:
  // «306 250 ⃀ · 3 496 $». Выбрасывать их — терять примерно каждое
  // пятнадцатое, и как раз дорогие дома.
  //
  // Такие считаются месячными, и это ДОПУЩЕНИЕ, проверенное на живых
  // страницах: из 74 объявлений аренды 12 были посуточными, и ВСЕ
  // двенадцать помечены «/ сутки»; из пяти объявлений без срока слова
  // «посуточно» или «сутки» не встретилось ни в одном.
  //
  // Поэтому допущение ограничено дважды: нужна пара валют по курсу (как
  // у продажи — она же отсекает платёж по ипотеке), и в карточке не
  // должно быть ни слова о сутках. Сказано про сутки, но срок не
  // распознан — объявление отбрасывается: лучше потерять одно, чем
  // поставить посуточную цену в месячную медиану.
  if (withPeriod.length === 0) {
    if (/посуточн|сутк/i.test(flat)) return null;

    const usdAny = tokens.filter((t) => t.currency === 'usd');
    const kgsAny = tokens.filter((t) => t.currency === 'kgs');
    for (const u of usdAny) {
      if (u.value < PRICE_MIN_USD || u.value > PRICE_MAX_USD) continue;
      for (const k of kgsAny) {
        const rate = k.value / u.value;
        if (rate >= RATE_MIN && rate <= RATE_MAX) {
          return { usd: u.value, kgs: k.value, period: 'month' };
        }
      }
    }
    return null;
  }

  const period = withPeriod[0].period;
  const sameTerm = withPeriod.filter((t) => t.period === period);
  const usd = sameTerm.find((t) => t.currency === 'usd') ?? null;
  const kgs = sameTerm.find((t) => t.currency === 'kgs') ?? null;

  if (usd === null && kgs === null) return null;
  return { usd: usd?.value ?? null, kgs: kgs?.value ?? null, period };
}

/**
 * Кто продаёт.
 *
 * БЕЙДЖ «Собственник» САМ ПО СЕБЕ НИЧЕГО НЕ ДОКАЗЫВАЕТ. Проверено на
 * живой странице 27 ноября 2026: в одной карточке стоят одновременно
 * бейдж «Собственник» и подпись «От Avangard style», то есть продаёт
 * агентство. Если поверить бейджу, список «объектов от собственника»
 * наполнится агентствами — а это ровно те, кому звонить незачем.
 *
 * Поэтому 'owner' ставится, только когда бейдж есть, а подписи «От …»
 * нет. Есть подпись — это 'agency' с именем. Нет ни того ни другого —
 * 'unknown', и это честный ответ, а не заглушка.
 *
 * ПО ТЕЛЕФОНУ ЗДЕСЬ НЕ УГАДЫВАЮТ, и это стоило отдельной проверки. Было
 * так: в карточке телефон обрезан до «+996 505 …», и если видимый
 * префикс совпадал с нашим, объявление записывалось нашим. Префиксы
 * 500/505/705 — массовые операторские, и обрезок «+996 500 » попадается
 * в разметке у кого угодно. Из одиннадцати объявлений, помеченных так
 * 3 декабря 2026, нашими оказались ТРИ; остальные восемь — чужие, среди
 * них собственник с телефоном +996 706 726 023. Цена ошибки не
 * косметическая: метка уходит в resembleAll(), и оценка сравнивает нашу
 * цену с чужими объявлениями, считая их своими.
 *
 * Свои объявления ищутся не угадыванием, а проходом по дилеру —
 * crawlDealer() в lib/market/crawl.ts.
 */
export function sellerOf(cardHtml: string): {
  kind: 'owner' | 'agency' | 'unknown';
  name: string | null;
} {
  const signature = cardHtml.match(/>[^<]*От\s+([^<]{2,60}?)\s*</);
  if (signature) return { kind: 'agency', name: text(signature[1]) };

  if (/Собственник/.test(cardHtml)) return { kind: 'owner', name: null };

  return { kind: 'unknown', name: null };
}

/**
 * «4 часа назад» → момент времени.
 *
 * Площадка пишет возраст словами и от «сейчас». Храним и слово, и число:
 * когда разбор ошибётся, по слову будет видно, на чём именно.
 *
 * Неизвестная запись возвращает null, а не «сейчас»: выдуманная свежесть
 * подняла бы объявлению оценку актуальности, то есть соврала бы в пользу
 * мёртвого объявления.
 */
export function bumpedAt(label: string, nowMs: number): string | null {
  const t = label.toLowerCase().trim();

  if (/только что|сейчас/.test(t)) return new Date(nowMs).toISOString();

  // «Позавчера» проверяется ДО «вчера» и отдельно от него: подстрока
  // «вчера» сидит внутри слова «позавчера», и порядок здесь — не
  // стилистика. Наоборот было бы на двое суток свежее, чем на самом деле.
  if (/позавчера/.test(t)) return new Date(nowMs - 48 * 3600_000).toISOString();
  if (/вчера/.test(t)) return new Date(nowMs - 24 * 3600_000).toISOString();
  if (/сегодня/.test(t)) return new Date(nowMs).toISOString();

  // Число необязательно: площадка пишет и «3 дня назад», и «месяц назад».
  // Единица без числа означает одну — так это и читается по-русски.
  const m = t.match(/(?:(\d+)\s*)?(минут|час|сутк|дн|день|дня|дней|недел|месяц|год)/);
  if (!m) return null;

  const n = m[1] ? Number(m[1]) : 1;
  const unit = m[2];

  const hours = unit.startsWith('минут') ? n / 60
    : unit.startsWith('час') ? n
    : unit.startsWith('недел') ? n * 24 * 7
    : unit.startsWith('месяц') ? n * 24 * 30
    : unit.startsWith('год') ? n * 24 * 365
    : n * 24;

  return new Date(nowMs - hours * 3600_000).toISOString();
}

/** Адрес карточки → город и остальной адрес. */
export function splitAddress(line: string): { city: string | null; address: string } {
  const parts = line.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return { city: null, address: line.trim() };

  const city = parts[0];
  // Площадка иногда дублирует город: «Бишкек, Бишкек, Токомбаева 21/6».
  const rest = parts.slice(1).filter((p) => p !== city);
  return { city, address: rest.join(', ') || city };
}

/**
 * Разбор страницы поиска.
 *
 * Площадка рисует КАЖДОЕ объявление двумя элементами <article>: полной
 * карточкой и сжатой. Сорок элементов на странице — это двадцать
 * объявлений. Поэтому карточки сперва группируются по идентификатору
 * объявления, и объявление собирается из обеих: цену берём оттуда, где
 * она прочиталась, характеристики — тоже.
 *
 * Пока бралась первая попавшаяся карточка, вторая попадала в «отброшено»
 * как ошибка разбора, хотя это просто другая вёрстка того же самого. А в
 * аренде терялось и объявление целиком.
 *
 * Объявление без цены ОТБРАСЫВАЕТСЯ с причиной, а не попадает в выдачу с
 * нулём: ноль в выборке аналогов сдвинул бы медиану вниз молча.
 */
export function parseSearchPage(html: string, deal: DealType): ParseResult {
  const groups = new Map<string, { path: string; parts: string[] }>();

  for (const match of html.matchAll(/<article\b[\s\S]*?<\/article>/g)) {
    const card = match[0];
    const link = card.match(/href="(\/details\/([^"?#]+))"/);
    if (!link) continue;

    const group = groups.get(link[2]);
    if (group) group.parts.push(card);
    else groups.set(link[2], { path: link[1], parts: [card] });
  }

  const cards: MarketCard[] = [];
  const skipped: Record<string, number> = {};
  const attrs = attrsOf(html);

  for (const [sourceId, group] of groups) {
    // Склейка всех карточек объявления: сигналы и адрес ищем во всех,
    // потому что в полной и сжатой они стоят в разных местах.
    const whole = group.parts.join('\n');

    let prices: ReturnType<typeof parsePrices> = null;
    for (const part of group.parts) {
      prices = parsePrices(part, deal);
      if (prices) break;
    }
    if (!prices) {
      countSkip(skipped, deal === 'rent' ? 'цена или срок аренды не распознаны' : 'цена не распознана');
      continue;
    }

    const addressMatch = whole.match(/aria-label="([^"]+)"/);
    const { city, address } = splitAddress(addressMatch ? text(addressMatch[1]) : '');
    const flat = text(whole);
    const seller = sellerOf(whole);

    const views = flat.match(/просмотров\s*(\d+)/i);
    const favorites = flat.match(/в избранном\s*(\d+)/i);
    const ago = flat.match(/((?:\d+\s*)?(?:минут|час|дн|день|дня|дней|недел|месяц)[а-я]*\s*назад|позавчера|сегодня|вчера)/i);
    const note = flat.match(/(Выше рынка на [\d.,]+\s*%|Ниже рынка на [\d.,]+\s*%|Справедливая цена)/i);

    cards.push({
      sourceId,
      url: `https://www.house.kg${group.path}`,
      ...specsOf(whole),
      priceUsd: prices.usd,
      priceKgs: prices.kgs,
      period: prices.period,
      address: address || null,
      city,
      sellerKind: seller.kind,
      sellerName: seller.name,
      views: views ? Number(views[1]) : null,
      favorites: favorites ? Number(favorites[1]) : null,
      bumped: /aria-label="Поднято"/.test(whole),
      bumpedText: ago ? ago[1] : null,
      marketNote: note ? note[1] : null,
      kind: kindOf(whole),
      attrs: attrs.get(sourceId) ?? { condition: null, serie: null, year: null, place: null },
    });
  }

  return { cards, skipped };
}

/**
 * Сколько ждать ответа площадки на один запрос.
 *
 * Без предела запрос ждал столько, сколько площадка держит соединение.
 * 22 декабря 2026 house.kg с утра отвечал по двадцать–пятьдесят секунд на
 * запрос, а часть запросов не кончалась вовсе, и частое расписание
 * упиралось в свои пятнадцать минут двадцать пять раз за день: дела,
 * стоящие после проверки исчезнувших, не успевали, а глубокое чтение
 * теряло порцию целиком, потому что закладка пишется в конце.
 *
 * Двадцать секунд — с большим запасом: в обычный день страница приходит
 * за одну-две. Не дождались — это «площадка молчит»: выдача вернёт null,
 * страница объявления — неизвестность, и обе ветки уже умеют это
 * переживать.
 */
export const HOUSE_KG_TIMEOUT_MS = 20_000;

/**
 * Загрузка одной страницы поиска.
 *
 * Отдельной функцией, чтобы разбор оставался проверяемым без сети. Ошибка
 * сети и ответ не-200 возвращают null: обход пропустит страницу и пойдёт
 * дальше. Чужая площадка не обязана быть доступной, и её недоступность —
 * не наша авария.
 */
export async function fetchSearchPage(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, {
      headers: {
        // Представляемся браузером: страница рассчитана на него, и
        // отдавать её роботу площадка не обязана.
        'user-agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
          + '(KHTML, like Gecko) Chrome/140.0 Safari/537.36',
        'accept-language': 'ru,ru-RU;q=0.9',
      },
      // Предел покрывает и чтение тела: оборвётся и медленная отдача.
      signal: AbortSignal.timeout(HOUSE_KG_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  }
}

/** Что берётся со страницы самого объявления, а не из выдачи поиска. */
export type ListingPage = {
  /** Когда объявление опубликовано. Главный сигнал «висит давно». */
  postedAt: string | null;
  latitude: number | null;
  longitude: number | null;
  /**
   * Текст объявления и адреса снимков — для переноса СВОИХ объявлений в
   * каталог. Индексу рынка они не нужны: по чужому тексту он ничего не
   * считает, а чужие снимки нам не принадлежат.
   *
   * Поэтому и поля отдельные: обход рынка их просто не читает, а перенос
   * без них завёл бы карточку без описания и без фотографий — то есть
   * ровно такую, которую площадка потом не примет.
   */
  description: string | null;
  images: string[];
};

/**
 * Разбор страницы объявления.
 *
 * ЗАЧЕМ ОТДЕЛЬНО ОТ ВЫДАЧИ. В выдаче поиска даты публикации нет: там
 * написано «4 часа назад», и это когда объявление ПОДНЯЛИ, а не когда
 * подали. Разница решающая: поднятое сегодня объявление может висеть с
 * весны, и именно такой продавец устал продавать сам.
 *
 * Страница объявления отдаёт `datePosted` в своей же разметке для
 * поисковиков — то есть площадка публикует эту дату намеренно.
 *
 * ТЕЛЕФОН ОТСЮДА НЕ БЕРЁТСЯ, хотя соблазн есть. Площадка его прячет
 * («+996 500 …») и открывает по нажатию — это её решение о чужих личных
 * данных, и обходить его ради удобства списка обзвона мы не станем.
 * Агент открывает объявление и нажимает «показать», как сделал бы любой
 * человек.
 */
export function parseListingPage(html: string): ListingPage {
  const empty: ListingPage = {
    postedAt: null, latitude: null, longitude: null,
    description: null, images: [],
  };

  for (const m of html.matchAll(/type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    let data: unknown;
    try {
      data = JSON.parse(m[1]);
    } catch {
      continue;
    }

    const node = data as {
      '@type'?: string;
      datePosted?: string;
      description?: unknown;
      image?: unknown;
      about?: { geo?: { latitude?: number; longitude?: number } };
    };
    if (node['@type'] !== 'RealEstateListing') continue;

    const posted = typeof node.datePosted === 'string' ? node.datePosted : null;
    const geo = node.about?.geo;

    return {
      // Площадка пишет время без часового пояса. Считаем его бишкекским
      // (UTC+6): это её время, и сдвигать его на UTC означало бы
      // состарить объявление на шесть часов ни за что.
      postedAt: posted ? new Date(`${posted}+06:00`).toISOString() : null,
      latitude: typeof geo?.latitude === 'number' ? geo.latitude : null,
      longitude: typeof geo?.longitude === 'number' ? geo.longitude : null,
      description: typeof node.description === 'string'
        // Площадка отдаёт текст с переводами строк вида \r\n. Оставляем
        // \n: карточка показывает текст как есть, и \r в ней превращался
        // бы в лишнюю пустую строку между каждыми двумя.
        ? node.description.replace(/\r\n?/g, '\n').trim() || null
        : null,
      // Только то, что похоже на адрес снимка. Разметку заполняет чужая
      // сторона, и подставлять в <img> что попало оттуда нельзя.
      images: Array.isArray(node.image)
        ? node.image.filter((u): u is string =>
          typeof u === 'string' && /^https:\/\/[^\s"']+$/.test(u))
        : [],
    };
  }

  return empty;
}

/** Что площадка отвечает про отдельное объявление. */
export type ListingStatus = 'live' | 'gone' | 'unknown';

/**
 * Жива ли страница объявления.
 *
 * ЗАЧЕМ СПРАШИВАТЬ ПОИМЁННО. Отсутствие объявления в выдаче поиска
 * доказывает только одно: его нет на прочитанных страницах. Выдача
 * отсортирована по свежести, мы читаем пять страниц, и объявление,
 * которое просто сползло на шестую, из выдачи «исчезает», оставаясь
 * живым. Страница самого объявления на этот вопрос отвечает прямо.
 *
 * ТРИ ОТВЕТА, А НЕ ДВА. 404 и 410 — это «площадка говорит, что
 * объявления больше нет». Таймаут, 403 и 500 не говорят ничего, и
 * путать их с удалением нельзя: сутки чужих неполадок иначе вычистили бы
 * индекс. Неизвестность возвращается как неизвестность, и объявление
 * просто останется в очереди на следующую ночь.
 */
export async function fetchListingStatus(url: string): Promise<ListingStatus> {
  const page = await fetchListing(url);
  return page ? listingVerdict(page.status, page.html) : 'unknown';
}

/** Страница объявления как есть. null — площадка не ответила. */
export async function fetchListing(
  url: string, signal?: AbortSignal,
): Promise<{ status: number; html: string } | null> {
  try {
    const response = await fetch(url, {
      headers: {
        'user-agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
          + '(KHTML, like Gecko) Chrome/140.0 Safari/537.36',
        'accept-language': 'ru,ru-RU;q=0.9',
      },
      redirect: 'follow',
      // Свой предел у вызывающего (сверка объектов ставит его сама), иначе
      // общий: медленный house.kg не должен держать расписание без конца.
      signal: signal ?? AbortSignal.timeout(HOUSE_KG_TIMEOUT_MS),
    });
    return { status: response.status, html: response.ok ? await response.text() : '' };
  } catch {
    return null;
  }
}

/**
 * Что считать ответом «объявления больше нет».
 *
 * Отдельно от запроса, потому что здесь вся тонкость, и она проверена на
 * живых адресах 3 декабря 2026:
 *
 *   • несуществующий адрес → 404;
 *   • СНЯТОЕ объявление → 200 и страница поиска вместо него. Снятое
 *     объявление отдаёт двести, и отличить его можно только по
 *     содержимому: разметки ld+json RealEstateListing на подменённой
 *     странице нет. Это тот же признак, из которого берётся дата
 *     публикации, то есть не догадка, а то, что площадка печатает для
 *     поисковиков сама;
 *   • живое → 200 и разметка на месте.
 *
 * С обновления площадки в декабре 2026 снятое отдаёт и страницу, и
 * разметку — «Объявление неактивно», а в разметке стоит OutOfStock. По
 * одному наличию разметки оно считалось бы живым.
 *
 * Если бы здесь проверялся только код ответа, снятые объявления навсегда
 * оставались бы живыми — и ровно их цены стояли бы в медиане.
 */
export function listingVerdict(status: number, html: string): ListingStatus {
  if (status === 404 || status === 410) return 'gone';
  // Всё прочее не-200 — чужая неполадка, а не ответ про объявление.
  if (status < 200 || status >= 300) return 'unknown';
  if (!html.includes('RealEstateListing')) return 'gone';
  return /schema\.org\/OutOfStock/.test(html) ? 'gone' : 'live';
}

/** Сколько объявлений в разделе по словам самой площадки. */
export const PAGE_SIZE = 20;

/**
 * Число объявлений в разделе: «Найдено 13 635 объявлений».
 *
 * ЗАЧЕМ. Глубокое чтение идёт порциями, и порядок разделов в очереди
 * решает, где глубина наберётся раньше. Считать размер раздела по своему
 * же индексу нельзя: получится круг — что больше прочитано, то и выглядит
 * большим, и то получает ещё. Площадка печатает размер сама, на каждой
 * странице выдачи, включая глубокие. Значит отдельного запроса не нужно.
 *
 * РАЗДЕЛИТЕЛЬ ТЫСЯЧ — НЕРАЗРЫВНЫЙ ПРОБЕЛ (U+00A0), проверено на живой
 * странице: в разметке стоит «13 635». Поэтому из найденного
 * выбрасывается всё, кроме цифр, а не только обычные пробелы.
 *
 * ЦИФРА ПОСЛЕ «Найдено» ОБЯЗАТЕЛЬНА. На той же странице лежат заготовки
 * переводов вида «Найдено {count} объявлений», и без этого требования
 * разбор принял бы заготовку за ответ.
 */
export function foundCount(html: string): number | null {
  const m = html.match(/Найдено\s*(\d[\d   ]*)\s*объявлен/);
  if (!m) return null;
  const digits = m[1].replace(/\D/g, '');
  if (digits === '') return null;
  return Number(digits);
}
