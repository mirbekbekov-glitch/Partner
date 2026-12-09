import { Suspense } from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import {
  catalogCities, catalogCount, catalogCurrencies, catalogPage,
  catalogRate, catalogZoneCounts, type CatalogDeal,
} from '@/lib/db/catalog';
import { GEO, citiesOf, regionOf, zonesOf } from '@/lib/geo';
import {
  CATALOG_PAGE_SIZE, parseCatalogFilters, catalogHref, sortHref, hasAnyFilter,
  firstPhoto, daysSince, moneySign, priceView,
  SORTS, publicMoney, type CatalogFilters,
} from '@/lib/catalog-params';
import { thumbOf } from '@/lib/photo-url';
import { partnerOffers } from '@/lib/db/cobroke';
import type { Money } from '@/lib/fx';
import { t, spaceName, freshWordIn, LANGS, isLang, type Lang, placeName } from '@/lib/i18n';
import { CatalogHeader } from '../CatalogHeader';
import { HeroArt } from '../HeroArt';
import { FindButton } from '../FindButton';
import { GeoPick, type GeoData } from '../GeoPick';
import { RequestPitch } from '../RequestPitch';
import { CatalogFooter } from '../CatalogFooter';
import { Facade } from '../Facade';
import { FavButton } from '../FavButton';
import { Photo } from '../Photo';
import { CatalogSkeleton } from './CatalogSkeleton';

export const dynamic = 'force-dynamic';

export async function generateMetadata(
  { params }: { params: Promise<{ lang: string }> },
): Promise<Metadata> {
  const { lang } = await params;
  const d = t(isLang(lang) ? lang : 'ru');
  return {
    title: d.siteTitle,
    description: d.siteDescription,
    // Четыре версии одной страницы: без этого поисковик считает их
    // копиями и оставляет в выдаче одну.
    alternates: {
      canonical: `/${lang}`,
      languages: Object.fromEntries(LANGS.map((l) => [l, `/${l}`])),
    },
  };
}

type Row = {
  id: string;
  /** Адрес страницы: слаг, если выдан. Пусто — ссылка по идентификатору. */
  slug: string | null;
  kind: string;
  panoramas: { url: string; room: string; w: number; h: number }[];
  /** Нужен для подписи вида: склад вместо «коммерческой». */
  commercial_type: string | null;
  deal_type: 'rent' | 'sale';
  address: string;
  city: string;
  zone: string | null;
  rooms: number | null;
  area: number | null;
  floor: number | null;
  floors_total: number | null;
  price: number;
  currency: string;
  photos: unknown;
  actual_at: string;
};

function Search({ lang, f, deal, geo, currencies, money, sharedCount }: {
  lang: Lang; f: CatalogFilters; deal: CatalogDeal; geo: GeoData;
  /** Валюты каталога: одна — подписываем ею поле цены, несколько — нечем. */
  currencies: string[];
  /** Выбранная валюта показа, если курс известен. */
  money: Money | null;
  /** Сколько комнат с подселением в каталоге: нет ни одной — нет вкладки. */
  sharedCount: number;
}) {
  const d = t(lang);
  const up = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);
  // Три вкладки, а не две. Долго их было две — «человек либо покупает,
  // либо снимает», — и это неверно: приехавший на неделю не снимает
  // квартиру в том же смысле, он ищет ночлег, и рядом с квартирами ему
  // нужны хостелы и рабочие места в коворкинге. Это третий поход, а не
  // оттенок второго. «Всё сразу» четвёртой вкладкой по-прежнему нет:
  // это ответ на вопрос, которого никто не задаёт.
  // Подселение — четвёртый поход, по тем же причинам, что и посуточно.
  // Комнату в чужой квартире ищут иначе, чем квартиру целиком: там важны
  // соседи, а не планировка, и человеку, ищущему жильё семье, эти
  // объявления только мешают.
  //
  // Не своё значение сделки, а пара «аренда + комната»: вид жилья для
  // этого уже есть, и заводить рядом второй признак того же — верный
  // способ однажды их развести.
  const shared = f.deal === 'rent' && f.kind === 'room';
  const active: CatalogDeal = f.deal ?? 'sale';

  // Уход с подселения снимает и вид жилья: иначе «снять» после него
  // осталось бы показывать одни комнаты, и человек решил бы, что в
  // аренде больше ничего нет. Свой выбор вида — например, дом — при
  // переходе между обычными вкладками сохраняется.
  const leave = (v: CatalogFilters['deal']) =>
    catalogHref(lang, { ...f, deal: v, kind: shared ? null : f.kind }, 1);

  const tabs: [CatalogFilters['deal'], CatalogDeal, string][] = [
    [null, 'sale', d.tabBuy], ['rent', 'rent', d.tabRent],
    ['daily', 'daily', d.tabDaily],
  ];
  return (
    <div className="console">
      {/* Вкладки вместо выпадающего списка «Сделка»: купить и снять — это
          два разных похода человека, а не значение поля. Ссылками, а не
          кнопками: выбранная вкладка должна быть в адресе, чтобы ссылкой
          на «аренду в Асанбае» можно было поделиться. */}
      <div className="tabs">
        {tabs.map(([v, key, label]) => (
          <Link key={label} href={leave(v)}
                className="tab"
                aria-current={!shared && active === key ? 'true' : undefined}>
            {label}
          </Link>
        ))}
        {/* Вкладка стоит, только когда за ней что-то есть. Пустая обманет
            человека ровно так же, как район без объектов, — о чём в
            счётчике районов сказано отдельно. Появится сама, как только
            заведут первую комнату. */}
        {sharedCount > 0 ? (
          <Link href={catalogHref(lang, { ...f, deal: 'rent', kind: 'room' }, 1)}
                className="tab" aria-current={shared ? 'true' : undefined}>
            {d.tabShared}
          </Link>
        ) : null}
      </div>

      <form method="get">
        {/* Сортировка и вкладка живут в ссылках, но при новом поиске их
            надо сохранить. */}
        {f.sort !== 'fresh' ? <input type="hidden" name="sort" value={f.sort} /> : null}
        {f.deal ? <input type="hidden" name="deal" value={f.deal} /> : null}
        <div className="row">
          {/* Где искать: регион, город, район — три связанных поля, и
              все три списками, без строки ввода. Строкой человек пишет
              «джал», «Джал-23» и «Jal», а в карточке стоит «Джал», и три
              написания из четырёх не находили ничего. Районов у города
              четыре десятка, и набрать «ас» быстрее, чем искать
              «Асанбай» глазами.

              Город показывается, только когда их больше одного: выбор из
              одного пункта ничего не решает, а место на пульте занимает.
              При этом спрятать город в складку «ещё» нельзя — когда
              городов несколько, это первое, что человек выбирает, а не
              уточнение к поиску. */}
          <GeoPick value={{ region: f.region, city: f.city, zone: f.zone }}
                   regions={geo.regions} citiesOf={geo.cities} zonesOf={geo.zones}
                   counts={geo.counts}
                   regionLabel={d.regionLabel} cityLabel={d.cityLabel}
                   zoneLabel={d.zoneLabel} anyLabel={d.anyKind}
                   searchHint={d.zoneSearch} emptyHint={d.zoneNone} />
          <div className="cell">
            <label htmlFor="kind">{d.kind}</label>
            <select id="kind" name="kind" defaultValue={f.kind ?? ''}>
              <option value="">{d.anyKind}</option>
              {Object.entries(d.kinds).map(([k, name]) => (
                <option key={k} value={k}>{up(name)}</option>
              ))}
            </select>
          </div>
          <div className="cell">
            <label htmlFor="rooms">{d.rooms}</label>
            <select id="rooms" name="rooms" defaultValue={f.rooms ?? ''}>
              <option value="">{d.anyRooms}</option>
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <div className="cell">
            {/* Валюта в подписи, а не в подсказке: подсказка исчезает,
                как только человек начинает набирать, и ровно тогда
                вопрос «это доллары или сомы» и возникает. */}
            {/* Валюта поля — выбранная человеком, если выбор возможен;
                иначе единственная валюта каталога. Поле без валюты
                оставляет гадать, вводить 800 или 70 000. */}
            <label htmlFor="to">
              {d.priceTo}
              {money ? `, ${moneySign(lang, money)}`
                : currencies.length === 1 ? `, ${moneySign(lang, currencies[0]!)}` : ''}
            </label>
            <input id="to" name="to" type="number" min={0} step={1000} placeholder={d.priceHint}
                   inputMode="numeric" defaultValue={f.priceMax ?? ''} />
          </div>
          <FindButton lang={lang} deal={deal} />
        </div>

        {/* Нижняя граница цены нужна меньшинству, но нужна всерьёз.
            Складкой, а не полем на пульте: длинный пульт пугает. */}
        <details className="more" open={f.priceMin != null}>
          <summary>{d.moreFilters}</summary>
          <div className="row sub">
            <div className="cell">
              <label htmlFor="from">{d.priceFrom}</label>
              <input id="from" name="from" type="number" min={0} step={1000}
                     inputMode="numeric" defaultValue={f.priceMin ?? ''} />
            </div>
            {/* Только в «Снять». В покупке срока нет вовсе, а в
                посуточной галочка «и краткосрочную тоже» означала бы
                то, что уже выбрано вкладкой. */}
            {active === 'rent' ? (
              <div className="cell cell-wide">
                <label className="consent" htmlFor="term">
                  <input id="term" name="term" type="checkbox" value="any"
                         defaultChecked={f.anyTerm} />
                  <span>
                    {d.alsoShort}
                    <small>{d.alsoShortHint}</small>
                  </span>
                </label>
              </div>
            ) : null}
          </div>
        </details>
      </form>
    </div>
  );
}

/** Галочка подтверждения. */
const Check = () => (
  <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true" className="check-draw">
    <path d="M2.5 7.5 L5.5 10.5 L11.5 3.5" stroke="currentColor" strokeWidth="2.2"
          strokeLinecap="round" strokeLinejoin="round" pathLength={1} />
  </svg>
);

/** Ступенька из знака: шесть квадратов лесенкой. */
const Stair = () => (
  <span className="stair" aria-hidden="true">
    <i /><i /><i /><i /><i /><i />
  </span>
);

/**
 * Каталог сам оборачивает себя скелетоном. Граница Suspense стоит здесь,
 * а не в loading.tsx, потому что loading.tsx накрывал заодно объявления
 * и агентов и ломал им код ответа — см. CatalogSkeleton.tsx.
 */
export default function Catalog(props: {
  params: Promise<{ lang: Lang }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<CatalogSkeleton />}>
      <CatalogBody {...props} />
    </Suspense>
  );
}

async function CatalogBody({
  params,
  searchParams,
}: {
  params: Promise<{ lang: Lang }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { lang } = await params;
  const d = t(lang);
  const f = parseCatalogFilters(await searchParams);
  // Нет параметра — значит покупка: так человек приходит по привычке.
  const deal: CatalogDeal = f.deal ?? 'sale';
  // Только витрина: в ней нет ни комиссии, ни агента, ни собственника.
  // Это свойство не страницы, а модуля — состав колонок задан там одним
  // списком, и дописать в него «ведёт» мимо рецензии нельзя.
  // Регион — свойство города, а не объекта: фильтр по региону
  // разворачивается в список его городов. Город выбран — регион уже не
  // нужен: город точнее.
  const regionCities = f.region && !f.city ? citiesOf(f.region) : null;

  let total = 0;
  let rows: Row[] = [];
  let failed = false;

  // Курс — до выборки: от него зависят и отбор по цене, и порядок.
  // Нет курса — валюта показа не выбирается вовсе, и всё остаётся как
  // было: цены в своей валюте, сравнение по сырым числам.
  const fx = await catalogRate().catch(() => null);
  const rate = fx?.som_per_unit ?? null;
  const money: Money | null = rate ? (f.money ?? 'USD') : null;

  try {
    const page = await catalogPage({
      deal,
      term: f.anyTerm && deal === 'rent' ? 'any' : null,
      kind: f.kind,
      city: f.city,
      cities: regionCities,
      zone: f.zone,
      rooms: f.rooms,
      priceMin: f.priceMin,
      priceMax: f.priceMax,
      money,
      rate,
      sort: f.sort,
      page: f.page,
      pageSize: CATALOG_PAGE_SIZE,
    });
    rows = page.items;
    total = page.total;
  } catch {
    // Каталог должен сказать «не открылся», а не упасть белой страницей:
    // человек пришёл смотреть квартиры, а не читать стек вызовов.
    failed = true;
  }

  // Соброкеридж — отдельным запросом и только вошедшему агенту: клиенту
  // эти деньги не показываются (см. lib/db/cobroke.ts). Сбой здесь не
  // должен ронять каталог: без доли карточка остаётся карточкой.
  const offers = await partnerOffers(rows.map((o) => o.id)).catch(() => new Map());

  const pages = Math.max(1, Math.ceil(total / CATALOG_PAGE_SIZE));

  // Районы, в которых реально есть объекты, по убыванию числа: показывать
  // пустой район — обманывать нажатие. Те же числа идут на карту города.
  // Города нужны даже когда выдача не открылась: пульт должен выглядеть
  // одинаково, иначе при сбое каталога у человека молча пропадёт фильтр.
  // Сколько объектов в ДРУГОЙ вкладке — с теми же фильтрами.
  //
  // Зачем. Человек приходит на «Купить», видит ноль и уходит, хотя в
  // аренде объект есть. Переключать вкладку за него нельзя: он мог прийти
  // по ссылке, и подмена вкладки сделала бы ссылку неповторимой. Поэтому
  // не подмена, а строка «а в другой вкладке сейчас N» с переходом —
  // решает по-прежнему человек, но теперь зная.
  // Куда звать из пустой выдачи. Из покупки — в аренду, из аренды — в
  // покупку, а из посуточной — в обычную аренду: это ближайшая соседняя
  // полка, а не противоположная.
  const other: CatalogDeal = deal === 'sale' ? 'rent'
    : deal === 'daily' ? 'rent' : 'sale';
  const otherCount = failed || rows.length > 0 ? 0 : await catalogCount({
    deal: other, kind: f.kind, city: f.city, zone: f.zone, rooms: f.rooms,
    priceMin: f.priceMin, priceMax: f.priceMax, money, rate,
  }).catch(() => 0);

  // Есть ли вообще подселение — от этого зависит, показывать ли вкладку.
  // Считается БЕЗ прочих фильтров: вкладка говорит, есть ли такая полка в
  // каталоге, а не сколько на ней осталось после отбора по цене. Иначе
  // она пропадала бы при сужении поиска, и человек решил бы, что раздел
  // убрали. Сбой — ноль: пропавшая вкладка хуже лишней только тогда,
  // когда за ней что-то есть, а при сбое мы этого не знаем.
  const sharedCount = await catalogCount({ deal: 'rent', kind: 'room' })
    .catch(() => 0);

  // Валюта для подписи поля «цена до». Одна на весь каталог — подписываем
  // ею; несколько — подписывать нечем, и выбирать за человека нельзя.
  const currencies = failed ? [] : await catalogCurrencies();

  const cities = failed ? [] : await catalogCities();
  const manyCities = cities.length > 1;


  const zoneCounts = failed ? []
    : await catalogZoneCounts(deal, f.city, regionCities,
        f.anyTerm && deal === 'rent' ? 'any' : null);

  // Словарь для пульта: регионы, города каждого региона, районы каждого
  // города. К словарным названиям подмешиваются те, что встретились в
  // самих объявлениях: агент мог написать в карточке посёлок, которого
  // в словаре нет, и потерять такие объекты нельзя.
  //
  // Числа — только у районов: сколько объектов сейчас в районе, видно
  // из выдачи, и это отвечает на вопрос «стоит ли нажимать». У города
  // и региона такого числа нет, и выдумывать его незачем.
  const geoCities: Record<string, string[]> = {};
  for (const r of GEO) geoCities[r.name] = r.cities.map((c) => c.name);
  for (const city of cities) {
    const r = regionOf(city) ?? d.otherPlaces;
    const list = geoCities[r] ?? (geoCities[r] = []);
    if (!list.includes(city)) list.push(city);
  }

  // Районы — для КАЖДОГО города, у которого есть раскладка, а не только
  // для «показанного». Раньше словарь заполнялся одним городом (тем, что
  // сервер угадал, когда он в каталоге один), и стоило в каталоге
  // появиться второму городу, как «показанного» не оставалось — а значит
  // у Бишкека район пропадал, и поле не появлялось, даже когда Бишкек
  // выбирали в списке. Раскладка города от выдачи не зависит: её и кладём
  // заранее, целиком.
  const geoZones: Record<string, string[]> = {};
  for (const region of GEO) {
    for (const c of region.cities) {
      const layout = zonesOf(c.name);
      if (layout.length) geoZones[c.name] = [...layout];
    }
  }

  // К показанному городу подмешиваем районы из самих объявлений (агент мог
  // написать посёлок, которого в раскладке нет) и выбранный район, если
  // его в раскладке не оказалось. Числа объектов по районам тоже про
  // показанный город — других мы не считали.
  const shown = f.city ?? (cities.length === 1 ? cities[0] : null);
  if (shown) {
    const base = geoZones[shown] ?? [];
    const extra = zoneCounts.map((z) => z.zone).filter((z) => !base.includes(z));
    if (f.zone && !base.includes(f.zone) && !extra.includes(f.zone)) extra.push(f.zone);
    geoZones[shown] = [...base, ...extra.sort((a, b) => a.localeCompare(b, 'ru'))];
  }

  const geo = {
    regions: Object.keys(geoCities),
    cities: geoCities,
    zones: geoZones,
    counts: Object.fromEntries(zoneCounts.map((z) => [z.zone, z.n])),
  };

  // Строкой над выдачей — самые населённые районы: это быстрый путь,
  // а не полный список, полный живёт в поле «Район» на пульте.
  const zones = zoneCounts.slice(0, 8).map((z) => z.zone);

  const sortLabel: Record<string, string> = {
    fresh: d.sortFresh, cheap: d.sortCheap, big: d.sortBig,
  };

  return (
    <>
      <CatalogHeader lang={lang} money={money} />

      <section className="hero">
        <HeroArt />
        <div className="hero-in wrap">
          <span className="eyebrow">Liberterra · {placeName(cities, d)}</span>
          <h1>{d.heroTitle} <em>{d.heroEm}</em></h1>

          {/* Единственный абзац первого экрана, и он про действие. Над
              ним стояло ещё описание каталога — оно отодвигало кнопки, а
              на телефоне вместе с числами внизу уводило пульт поиска за
              сгиб. Про состав каталога человек узнаёт из самого
              каталога, он сразу ниже.

              Шаг назван прямо здесь: кнопки говорят, ЧЕГО хочет человек
              («снять или купить», «сдать или продать»), но не говорят,
              ЧТО он сейчас сделает. */}
          <p className="hero-call">{d.heroCall}</p>

          {/* Две стороны рынка, названные словами самого человека:
              «снять или купить» и «сдать или продать». Обе ведут в одну
              форму заявки, каждая — на свою сторону, и теми же словами
              подписана развилка внутри неё: человек видит, что попал
              туда, куда шёл.

              Прежняя подпись «Оставить заявку» называла действие сайта, а
              не намерение человека, и рядом со второй кнопкой пара не
              читалась парой.

              Залита одна. Снять или купить хочет большинство дошедших до
              сайта, объект приносит меньшинство — а когда залиты обе,
              человек выбирает между кнопками вместо того, чтобы делать
              своё. */}
          {/* «Оставить заявку» стоит прямо над развилкой, а не кнопкой в
              шапке рядом с «Агентами». В шапке эти слова называли
              действие, но не показывали, куда нажать: человек читал их у
              логотипа, а выбор стороны был экраном ниже и никак с ними
              не связан. Здесь подпись и две кнопки — один блок: что
              сделать и чем именно это делается. */}
          <div className="hero-go">
            <p className="go-head"><span className="mk" aria-hidden="true" />{d.reqNav}</p>
            <div className="go-row">
              <Link href={`/${lang}/request`} className="go-main">
                {d.heroAsk}
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                  <path d="M3 9h12M10 4l5 5-5 5" stroke="currentColor" strokeWidth="2"
                        strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Link>
              <Link href={`/${lang}/request?side=own`} className="go-side">{d.heroOwn}</Link>
            </div>
            {/* Строка под кнопками снимает то, из-за чего не нажимают:
                сколько это стоит, много ли писать и кто окажется на том
                конце. Цифр здесь нет намеренно — ни срока отклика, ни
                числа агентов: это обещания, за которые кто-то отвечает,
                и первое, что человек вспомнит, если агент перезвонит
                через два часа. «Проверенные» же держится на реестре:
                номер свидетельства виден в карточке агента. */}
            <p className="hero-note">{d.heroNote}</p>
          </div>
        </div>
      </section>

      <div className="wrap">
        <Search lang={lang} f={f} deal={deal} geo={geo} currencies={currencies}
                money={money} sharedCount={sharedCount} />

        {/* Районы строкой: самый частый первый шаг — «покажите, что есть
            в Асанбае». Это ссылки, а не украшение. */}
        {zones.length > 0 ? (
          <div className="zonerow">
            {zones.map((z, i) => (
              <Link key={z} href={catalogHref(lang, { ...f, zone: z }, 1)}
                    className="zone" style={{ '--i': i } as React.CSSProperties}
                    aria-current={f.zone === z ? 'true' : undefined}>
                {z}
              </Link>
            ))}
            {f.zone ? (
              <Link href={catalogHref(lang, { ...f, zone: null }, 1)} className="zone zone-off">
                {d.reset}
              </Link>
            ) : null}
          </div>
        ) : null}

        <div className="strip">
          {/* Подселение названо своим именем, а не «арендой»: вкладка
              отдельная, и заголовок, говорящий об аренде вообще, спорил
              бы с ней. Сделка под ним та же — аренда. */}
          <h2>
            {f.deal === 'rent' && f.kind === 'room' ? d.forShared
              : deal === 'daily' ? d.forDaily
              : deal === 'rent' ? d.forRent : d.forSale}
          </h2>
          <span className="found">{failed ? d.catalogDown : d.objectsCount(total)}</span>
          <div className="sorts">
            {SORTS.map((s) => (
              <Link key={s.key} className="sort" href={sortHref(lang, f, s.key)}
                    aria-current={f.sort === s.key ? 'true' : undefined}>
                {sortLabel[s.key]}
              </Link>
            ))}
          </div>
        </div>

        <div className="grid">
          {failed ? (
            <p className="none error">{d.catalogDown}</p>
          ) : rows.length === 0 ? (
            /* Пустая выдача — развилка, а не тупик. Голая строка «ничего
               нет» читается как неработающий сервис; здесь же сказано,
               что делать дальше, и есть куда нажать. */
            <div className="none-card">
              {/* «Пока нет опубликованных объектов» рядом со строкой «а в
                  другой вкладке сейчас 1» — прямое противоречие: значит
                  объекты есть. Когда дело во вкладке, так и говорим. */}
              <p className="none">
                {hasAnyFilter(f) ? d.nothingFound
                  : otherCount > 0 ? d.emptyTab
                    : d.nothingYet}
              </p>
              {otherCount > 0 ? (
                <p className="other-deal">
                  {d.otherDeal(otherCount)}{' '}
                  <Link href={catalogHref(lang, { ...f, deal: other }, 1)}>
                    {d.otherDealGo} →
                  </Link>
                </p>
              ) : null}
              <p className="ask">{d.emptyAsk}</p>
              <Link href={`/${lang}/request`} className="pitch-go">
                {d.emptyAskGo}
              </Link>
            </div>
          ) : (
            rows.map((o, i) => {
              // В списке — миниатюра. Карточка показывает снимок размером
              // с ладонь, а на странице каталога их десяток: полные
              // снимки стоили бы посетителю мегабайты за то, чего он не
              // увидит. На странице самого объекта берётся полный.
              const photo = thumbOf(firstPhoto(o.photos) ?? '') || null;
              const days = daysSince(o.actual_at);
              const fresh = freshWordIn(lang, days);
              const facade = <Facade o={o} alt={d.drawingAlt} />;
              const kind = spaceName(lang, o);
              return (
                // Сердечко стоит РЯДОМ с карточкой, а не внутри: карточка
                // целиком — ссылка, а кнопка внутри ссылки невалидна и
                // нажатие уводило бы на страницу объекта. Обёртка даёт
                // сердечку точку отсчёта и сама становится ячейкой сетки.
                <div className="item-wrap" key={o.id}>
                <FavButton lang={lang} id={o.id} className="fav-float" />
                {/* Анимируются только карточки первого экрана (первые 8):
                    им достаётся класс .appear и индекс --i для волны. Всё
                    ниже сгиба и на следующих страницах появляется сразу. */}
                <Link className={i < 8 ? 'item appear' : 'item'}
                      href={`/${lang}/objects/${o.slug ?? o.id}`}
                      style={i < 8 ? ({ '--i': i } as React.CSSProperties) : undefined}>
                  <Stair />
                  <div className="pic">
                    {photo ? <Photo src={photo} fallback={facade} /> : facade}
                    {/* На фотографии ровно один бейдж — тип сделки. Второй
                        превращал пёструю фотографию в кашу, а свежесть всё
                        равно повторялась строкой ниже. */}
                    <div className="flags">
                      <span className="flag deal">
                        {o.deal_type === 'sale' ? d.sale : d.rent}
                      </span>
                      {/* Второй бейдж появляется только у объявлений с
                          туром, и это не украшение: тур — причина
                          открыть именно эту карточку. */}
                      {o.panoramas.length > 0 ? (
                        <span className="flag tourflag">{d.tourFlag}</span>
                      ) : null}
                    </div>
                  </div>
                  <div className="info">
                    <span className="price-row">
                      <span className="price num">
                        {priceView(lang, o.price, o.currency, money, rate).main}
                        {/* В посуточной выдаче цена за сутки, а не за
                            месяц: «$450 в месяц» под объявлением на ночь
                            обманывало бы на порядок. Подпись идёт от
                            ВКЛАДКИ, а не от объекта: один и тот же объект
                            сдают и так и так, и цена у него та, которую
                            человек сейчас смотрит. */}
                        {o.deal_type === 'rent' ? (
                          <small>{deal === 'daily' ? d.perDay : d.perMonth}</small>
                        ) : null}
                      </span>
                      {/* Цена из объявления — рядом, мелко, и только
                          когда крупное число получено пересчётом. */}
                      {priceView(lang, o.price, o.currency, money, rate).note ? (
                        <span className="price-orig">
                          {priceView(lang, o.price, o.currency, money, rate).note}
                          {' '}{d.priceFromAd}
                        </span>
                      ) : null}
                      {/* Отметка подтверждения — единственная, за которой есть
                          данные: её держит инвариант 5, а не маркетинг.
                          Галочка, а не точка: «сегодня» рядом с точкой не
                          говорит, что именно произошло сегодня. Полная
                          фраза остаётся для экранного диктора. */}
                      <span className="ok-mark" title={`${d.confirmedBy} ${fresh}`}>
                        <Check />
                        <span aria-hidden="true">{fresh}</span>
                        <span className="sr">{d.confirmedBy} {fresh}</span>
                      </span>
                    </span>
                    <span className="addr">{o.address}</span>
                    {/* Доля партнёра. Её видит только вошедший агент, и
                        подпись об этом обязательна: иначе агент решит,
                        что цифру видят и клиенты, и перестанет её
                        ставить. */}
                    {(() => {
                      const offer = offers.get(o.id);
                      if (!offer) return null;
                      return (
                        <span className="cobroke" title={d.partnerOnlyAgents}>
                          {offer.rate !== null
                            ? d.partnerShare(String(offer.rate).replace('.', ','))
                            : d.partnerHalf}
                          {offer.amount !== null
                            ? ` · ${publicMoney(lang, offer.amount, offer.currency)}`
                            : ''}
                        </span>
                      );
                    })()}
                    <div className="facts">
                      <span className="fact">{kind.charAt(0).toUpperCase() + kind.slice(1)}</span>
                      {/* Город — только когда городов в каталоге несколько.
                          То же правило, что и у фильтра: «Бишкек» на каждой
                          из десяти карточек это десять раз одно и то же
                          слово, которое ничего не различает. А когда
                          городов несколько, без него два одинаковых адреса
                          не различить вовсе. */}
                      {manyCities ? <span className="fact">{o.city}</span> : null}
                      {o.zone ? <span className="fact">{o.zone}</span> : null}
                      {o.rooms ? <span className="fact num">{o.rooms} {d.roomsShort}</span> : null}
                      {o.area ? <span className="fact num">{o.area} {d.sqm}</span> : null}
                      {o.floor ? (
                        <span className="fact num">
                          {d.floorShort} {o.floor}{o.floors_total ? ` ${d.floorOf} ${o.floors_total}` : ''}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </Link>
                </div>
              );
            })
          )}
        </div>

        {pages > 1 ? (
          <div className="pager">
            <span className="key">{d.pageOf(f.page, pages)}</span>
            {f.page > 1 ? <Link href={catalogHref(lang, f, f.page - 1)}>{d.back}</Link> : null}
            {f.page < pages ? <Link href={catalogHref(lang, f, f.page + 1)}>{d.forward}</Link> : null}
          </div>
        ) : null}
      </div>

      <RequestPitch lang={lang} />

      <CatalogFooter lang={lang} />
    </>
  );
}
