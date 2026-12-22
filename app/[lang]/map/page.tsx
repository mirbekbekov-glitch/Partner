import type { Metadata } from 'next';
import Link from 'next/link';
import { catalogPoints, catalogRate, type CatalogDeal } from '@/lib/db/catalog';
import { tileSource } from '@/lib/map-tiles';
import { catalogHref, parseCatalogFilters, viewHref } from '@/lib/catalog-params';
import { citiesOf } from '@/lib/geo';
import { t, LANGS, type Lang } from '@/lib/i18n';
import type { Money } from '@/lib/fx';
import { CatalogHeader } from '../../CatalogHeader';
import { CatalogMap } from '../../CatalogMap';
import { SearchConsole } from '../SearchConsole';
import { consoleData } from '../console-data';

/**
 * Каталог на карте.
 *
 * Отдельной страницей, а не вкладкой внутри каталога: карта занимает
 * весь экран и живёт по своим правилам — её двигают, и выдача меняется
 * от движения, а не от нажатия «Найти». Смешав их в одной странице, мы
 * получили бы экран, который ведёт себя по-разному в зависимости от
 * невидимого состояния.
 *
 * Первая выборка приходит с сервера: карта открывается уже с булавками,
 * а не моргает пустотой, пока браузер сходит за данными. Дальше её
 * перечитывает сама карта, по рамке.
 *
 * Фильтры те же, что в каталоге, и приходят теми же параметрами ссылки:
 * ссылкой на «аренду в Асанбае на карте» можно поделиться.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(
  { params }: { params: Promise<{ lang: string }> },
): Promise<Metadata> {
  const { lang: raw } = await params;
  const lang = (LANGS as readonly string[]).includes(raw) ? raw as Lang : 'ru';
  const d = t(lang);
  return {
    title: d.mapTitle,
    description: d.mapLead,
    alternates: {
      canonical: `/${lang}/map`,
      languages: Object.fromEntries(LANGS.map((l) => [l, `/${l}/map`])),
    },
  };
}

export default async function MapPage({
  params, searchParams,
}: {
  params: Promise<{ lang: Lang }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { lang } = await params;
  const d = t(lang);
  const f = parseCatalogFilters(await searchParams);
  /* Без выбора в ссылке — продажа, как в каталоге списком.
   *
   * Раньше карта без выбора показывала всё подряд, продажу с арендой, а
   * пульт над ней в это же время подсвечивал «Купить» и считал только
   * продажу: кнопка «Найти 8» стояла над списком «14 объектов». И при
   * переходе «Списком → На карте» набор молча менялся. Теперь вкладка,
   * счётчик и булавки говорят об одном и том же, а аренда открывается
   * вкладкой «Снять». */
  const deal: CatalogDeal = f.deal ?? 'sale';

  /* Валюта на карте — ОДНА, и по умолчанию доллар.
   *
   * В каталоге выбор валюты необязателен: объявления идут списком, и
   * цена в своей валюте рядом с заголовком читается нормально. На карте
   * цены стоят булавка к булавке, и «55» рядом с «4 800» про соседние
   * квартиры выглядят как два разных рынка. Поэтому здесь выбор есть
   * всегда, и доллар взят по умолчанию: в нём назначено большинство цен
   * продажи, значит меньше пересчётов и меньше приблизительных чисел.
   *
   * Курс берётся через витрину — тем же входом, что и у каталога:
   * публичной части полагается один источник, и проверка границы это
   * стережёт. Нет курса — нет и выбора валюты: пересчитывать нечем, и
   * обещать единую валюту было бы враньём. */
  const somPerUsd = (await catalogRate().catch(() => null))?.som_per_unit ?? null;
  const money: Money | null = somPerUsd ? (f.money ?? 'USD') : null;

  // Первая выборка — без рамки: границ карты сервер ещё не знает, и
  // придумывать их нельзя. Карта сама подгонит масштаб под пришедшее.
  let found = { points: [], total: 0, shown: 0 } as Awaited<
    ReturnType<typeof catalogPoints>
  >;
  let failed = false;

  try {
    found = await catalogPoints({
      deal,
      term: f.anyTerm && deal === 'rent' ? 'any' : null,
      kind: f.kind,
      city: f.city,
      cities: f.region && !f.city ? citiesOf(f.region) : null,
      zone: f.zone,
      rooms: f.rooms,
      q: f.q,
      areaMin: f.areaMin,
      areaMax: f.areaMax,
      priceMin: f.priceMin,
      priceMax: f.priceMax,
    });
  } catch {
    failed = true;
  }

  // Те же параметры уходят карте: она допишет к ним границы и позовёт
  // маршрут. Собираем здесь, чтобы карта не разбирала фильтры заново.
  const query = new URLSearchParams();
  query.set('deal', deal);
  if (f.anyTerm && deal === 'rent') query.set('term', 'any');
  if (f.kind) query.set('kind', f.kind);
  if (f.region) query.set('region', f.region);
  if (f.city) query.set('city', f.city);
  if (f.zone) query.set('zone', f.zone);
  if (f.rooms) query.set('rooms', String(f.rooms));
  if (f.q) query.set('q', f.q);
  if (f.areaMin != null) query.set('area_from', String(f.areaMin));
  if (f.areaMax != null) query.set('area_to', String(f.areaMax));
  if (f.priceMin != null) query.set('from', String(f.priceMin));
  if (f.priceMax != null) query.set('to', String(f.priceMax));

  /* Тот же пульт, что в каталоге, и те же имена полей: человек,
     перешедший с карты в список, не должен терять отбор. Карта ищет у
     себя — поэтому форма и вкладки ведут на карту, а не в каталог. */
  const { sharedCount, currencies, geo } = await consoleData(
    lang, f, deal, f.region && !f.city ? citiesOf(f.region) : null, failed,
  );

  const mapHref = (next: typeof f) => {
    const p = new URLSearchParams(catalogHref(lang, next, 1).split('?')[1] ?? '');
    p.delete('page');
    p.delete('sort');
    const q = p.toString();
    return q ? `/${lang}/map?${q}` : `/${lang}/map`;
  };

  return (
    <div className="look">
      <CatalogHeader lang={lang} />
      {failed ? null : (
        <div className="wrap map-console">
          <div className="views">
            <Link className="view" href={viewHref(lang, f, 'list')}>{d.viewList}</Link>
            <span className="view on" aria-current="true">{d.viewMap}</span>
          </div>
          <SearchConsole lang={lang} f={f} deal={deal} geo={geo}
                         currencies={currencies} money={money}
                         sharedCount={sharedCount}
                         action={`/${lang}/map`} hrefFor={mapHref} />
        </div>
      )}
      {failed ? (
        <div className="wrap"><p className="error">{d.catalogDown}</p></div>
      ) : (
        <CatalogMap
          lang={lang}
          points={found.points}
          total={found.total}
          shown={found.shown}
          money={money}
          somPerUsd={somPerUsd}
          query={query.toString()}
          tiles={tileSource()}
        />
      )}
    </div>
  );
}
