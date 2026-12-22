import { Suspense } from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import {
  catalogCities, catalogCount, catalogCurrencies, catalogKindCounts, catalogPage,
  catalogRate, catalogTrust, catalogZoneCounts, trustWorthShowing, type CatalogDeal,
} from '@/lib/db/catalog';
import { GEO, citiesOf, regionOf, zonesOf } from '@/lib/geo';
import {
  CATALOG_PAGE_SIZE, parseCatalogFilters, catalogHref, sortHref, hasAnyFilter, viewHref,
  firstPhoto, daysSince, moneySign, priceView,
  SORTS, publicMoney, type CatalogFilters,
} from '@/lib/catalog-params';
import { cardOf, isOwnPhoto } from '@/lib/photo-url';
import { partnerOffers } from '@/lib/db/cobroke';
import type { Money } from '@/lib/fx';
import { t, spaceName, freshWordIn, LANGS, isLang, type Lang, placeName } from '@/lib/i18n';
import { CatalogHeader } from '../CatalogHeader';
import { CatalogCapture } from '../CatalogCapture';
import { HeroArt } from '../HeroArt';
import { FindButton } from '../FindButton';
import { SearchConsole } from './SearchConsole';
import { consoleData } from './console-data';
import { RequestPitch } from '../RequestPitch';
import { CatalogFooter } from '../CatalogFooter';
import { Facade } from '../Facade';
import { FavButton } from '../FavButton';
import { Photo } from '../Photo';
import { CatalogSkeleton } from './CatalogSkeleton';
import { agencySchema, jsonLd } from '@/lib/agency-schema';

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

  /* Отбор одним объектом — и для выдачи, и для счёта в соседней
     вкладке. Два списка полей рядом расходятся молча: площадь уже
     уехала в запрос карты и не уехала в запрос каталога, а счёт соседней
     вкладки не знал ни площади, ни поиска и обещал объекты, которых по
     этому запросу там нет. Разойтись теперь нечему. */
  const picked = {
    q: f.q,
    kind: f.kind,
    city: f.city,
    cities: regionCities,
    zone: f.zone,
    rooms: f.rooms,
    areaMin: f.areaMin,
    areaMax: f.areaMax,
    priceMin: f.priceMin,
    priceMax: f.priceMax,
    money,
    rate,
  };

  try {
    const page = await catalogPage({
      ...picked,
      deal,
      term: f.anyTerm && deal === 'rent' ? 'any' : null,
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
  const otherCount = failed || rows.length > 0 ? 0
    : await catalogCount({ ...picked, deal: other }).catch(() => 0);

  // Есть ли вообще подселение — от этого зависит, показывать ли вкладку.
  // Считается БЕЗ прочих фильтров: вкладка говорит, есть ли такая полка в
  // каталоге, а не сколько на ней осталось после отбора по цене. Иначе
  // она пропадала бы при сужении поиска, и человек решил бы, что раздел
  // убрали. Сбой — ноль: пропавшая вкладка хуже лишней только тогда,
  // когда за ней что-то есть, а при сбое мы этого не знаем.
  const { sharedCount, currencies, cities, manyCities, zoneCounts, geo } =
    await consoleData(lang, f, deal, regionCities, failed);

  // Строкой над выдачей — самые населённые районы: это быстрый путь,
  // а не полный список, полный живёт в поле «Район» на пульте.
  const zones = zoneCounts.slice(0, 8).map((z) => z.zone);

  // Виды со счётчиками и числа доверия. Оба запроса — к той же витрине и
  // оба необязательные: каталог без них остаётся каталогом, поэтому сбой
  // гасится нулём, а не страницей ошибки.
  const [kindCounts, trust] = await Promise.all([
    catalogKindCounts({ ...picked, deal }).catch(() => []),
    catalogTrust().catch(() => null),
  ]);

  // Вид с прописной: в словаре он часть фразы («сдаётся квартира»), а в
  // чипсе стоит сам по себе, и строчная буква читается как обрывок.
  const bigFirst = (s: string) => s.charAt(0).toLocaleUpperCase(lang) + s.slice(1);

  // Условия человека словами — те же, что уйдут агентам скрытыми полями.
  const capture = [
    f.kind ? bigFirst(spaceName(lang, { kind: f.kind } as Row)) : null,
    f.rooms ? `${f.rooms} ${d.roomsShort}` : null,
    f.zone ?? f.city ?? null,
    f.priceMax ? `${d.priceTo} ${f.priceMax.toLocaleString('ru-RU')} ${money ?? 'USD'}` : null,
  ].filter((x): x is string => Boolean(x));

  const sortLabel: Record<string, string> = {
    fresh: d.sortFresh, cheap: d.sortCheap, big: d.sortBig,
  };

  // Снимок первого экрана — настоящий объект из этой же выдачи, а не
  // картинка для настроения: рядом с ним стоят его цена и дата проверки, и
  // нажатие открывает его. Сначала ищем снимок из своего хранилища: он
  // полного размера и не пропадёт вместе с чужим сайтом. Снимка нет ни у
  // кого — на его месте остаётся рисунок лестницы.
  const withPhoto = rows.filter((o) => firstPhoto(o.photos));
  const shown = withPhoto.find((o) => isOwnPhoto(firstPhoto(o.photos)!)) ?? withPhoto[0] ?? null;
  const shownFresh = shown ? freshWordIn(lang, daysSince(shown.actual_at)) : '';

  return (
    <div className="look">
      {/* Разметка агентства: кто стоит за каталогом. Из неё поисковик и
          AI-поиск собирают карточку «Liberterra» — см. lib/agency-schema.ts. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(agencySchema()) }} />
      <CatalogHeader lang={lang} money={money} />

      <div className="wrap">
      <section className="hero">
        <div className="hero-in">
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
        <div className="hero-pic">
          {shown ? (
            <>
              <Photo src={firstPhoto(shown.photos)!} fallback={<HeroArt />} eager />
              <Link className="hero-obj" href={`/${lang}/objects/${shown.slug ?? shown.id}`}>
                <b className="num">
                  {priceView(lang, shown.price, shown.currency, money, rate).main}
                  {shown.deal_type === 'rent' ? (
                    <small>{deal === 'daily' ? d.perDay : d.perMonth}</small>
                  ) : null}
                </b>
                <span>
                  {shown.address}{shown.area ? `, ${shown.area} ${d.sqm}` : ''}
                </span>
                <span className="hero-ok"><Check />{d.confirmedBy} {shownFresh}</span>
              </Link>
            </>
          ) : <HeroArt />}
        </div>
      </section>
      </div>

      {/* ЧЕМ ЭТА БАЗА ОТЛИЧАЕТСЯ ОТ ДОСКИ ОБЪЯВЛЕНИЙ — числами.
          «Проверенные объекты» в заголовке не отвечает на вопрос «кем и
          когда»; четыре пересчитываемых числа отвечают. Они могут и
          упасть — тогда упадут на виду, и это цена честного числа. */}
      {trustWorthShowing(trust) && trust ? (
        <section className="trust">
          <div className="wrap trust-in">
            <div><b className="mono">{trust.total}</b><span>{d.trustTotal}</span></div>
            <div>
              <b className="mono">{Math.round((trust.confirmed / trust.total) * 100)}%</b>
              <span>{d.trustConfirmed}</span>
            </div>
            <div><b className="mono">{trust.agents}</b><span>{d.trustAgents}</span></div>
            <div><b className="mono">{trust.fresh}</b><span>{d.trustFresh}</span></div>
          </div>
        </section>
      ) : null}

      <div className="wrap">
        <SearchConsole lang={lang} f={f} deal={deal} geo={geo} currencies={currencies}
                       money={money} sharedCount={sharedCount}
                       action={`/${lang}`}
                       hrefFor={(next) => catalogHref(lang, next, 1)} />

        {/* Виды со счётчиком: сколько останется после нажатия. Фильтр
            без числа — обещание, которое проверяется только нажатием, и
            человек, попавший в пустоту, уходит с мыслью «у них ничего
            нет». Вид, которого в выдаче нет, не предлагается вовсе. */}
        {kindCounts.length > 1 ? (
          <div className="zonerow kindrow">
            <Link href={catalogHref(lang, { ...f, kind: null }, 1)} className="zone"
                  aria-current={!f.kind ? 'true' : undefined}>
              {d.chipAll} <b className="mono">{total}</b>
            </Link>
            {kindCounts.slice(0, 6).map((k) => (
              <Link key={k.kind} href={catalogHref(lang, { ...f, kind: k.kind }, 1)}
                    className="zone" aria-current={f.kind === k.kind ? 'true' : undefined}>
                {bigFirst(spaceName(lang, { kind: k.kind } as Row))} <b className="mono">{k.n}</b>
              </Link>
            ))}
          </div>
        ) : null}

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
          {/* Список и карта — два взгляда на одну выдачу, и переключать
              их надо здесь, посреди поиска, а не ссылкой в шапке, где
              отбор теряется. Ссылки, а не кнопка: вид уезжает в адрес,
              и отправленная коллеге страница откроется той же. */}
          <div className="views">
            <span className="view on" aria-current="true">{d.viewList}</span>
            <Link className="view" href={viewHref(lang, f, 'map')}>{d.viewMap}</Link>
          </div>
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
              <p className="ask">{d.captureLead}</p>
              {/* Условия человека — рядом с полем телефона, а не в его
                  памяти: он должен видеть, что именно уйдёт агентам. */}
              {capture.length > 0 ? (
                <div className="capture-sum">
                  {capture.map((c) => <span key={c} className="zone zone-flat">{c}</span>)}
                </div>
              ) : null}
              <CatalogCapture
                picked={{
                  deal,
                  space_type: f.kind,
                  rooms: f.rooms,
                  city: f.city,
                  district: f.zone,
                  budget: f.priceMax ? String(f.priceMax) : null,
                  budget_currency: money ?? 'USD',
                }}
                labels={{
                  phone: d.capturePhone, go: d.captureGo,
                  sent: d.captureSent, fail: d.captureFail,
                }}
              />
              <Link href={`/${lang}/request`} className="ask-more">{d.emptyAskGo}</Link>
            </div>
          ) : (
            rows.map((o, i) => {
              // В списке — уменьшенный кадр. Карточка показывает снимок размером
              // с ладонь, а на странице каталога их десяток: полные
              // снимки стоили бы посетителю мегабайты за то, чего он не
              // увидит. На странице самого объекта берётся полный.
              const photo = cardOf(firstPhoto(o.photos) ?? '') || null;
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
                    <span className="addr" title={o.address}>{o.address}</span>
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
                      {manyCities && o.city.trim() ? <span className="fact">{o.city}</span> : null}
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
    </div>
  );
}
