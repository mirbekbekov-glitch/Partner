import { ObjectCard } from "./components";
import { Hero } from "./Hero";
import { PAGE_SIZE, fetchCatalog, fetchFacets, fetchZoneCounts, parseFilters } from "@/lib/catalog";
import { CityMap } from "./CityMap";
import { DEAL_LABEL, KIND_PLURAL, plural, withParam } from "@/lib/format";
import { t, type Lang } from "@/lib/i18n";

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * Тело каталога.
 *
 * Отрисовывается двумя маршрутами: `/[lang]` для языковых адресов и корнем,
 * который на него перенаправляет. Язык приходит сюда готовым, а `base` —
 * это корень каталога на этом языке: все ссылки фильтров строятся от него,
 * иначе первый же фильтр сбрасывал бы человека на русский.
 */
export async function Catalog({
  lang,
  base,
  params,
}: {
  lang: Lang;
  base: string;
  params: SearchParams;
}) {
  const d = t(lang);
  const filters = parseFilters(params);
  const [page, facets, zoneCounts] = await Promise.all([
    fetchCatalog(filters),
    fetchFacets(),
    fetchZoneCounts(),
  ]);

  const hasFilters =
    filters.q !== null ||
    filters.deal !== null ||
    filters.kind !== null ||
    filters.zone !== null ||
    filters.rooms !== null ||
    filters.priceMin !== null ||
    filters.priceMax !== null;

  const pageHref = (n: number) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      const first = Array.isArray(v) ? v[0] : v;
      if (first && k !== "page") qs.set(k, first);
    }
    if (n > 1) qs.set("page", String(n));
    const query = qs.toString();
    return query ? `${base}?${query}` : base;
  };

  return (
    <>
      <div className="hero-band">
        <div className="wrap">
          <Hero total={page.total} lang={lang} />
        </div>
      </div>

      <div className="wrap">
      {/* Панель поиска «наезжает» на герой — так она на макете, и так она
          первое, что видно: за поиском сюда и приходят. */}
      <div className="searchbox">
      {/* Вкладки подчёркиванием, а не таблетками: это не фильтр среди
          фильтров, а выбор того, зачем человек пришёл. «Всё» справа и
          бледнее — им пользуются реже, чем двумя первыми. */}
      <nav className="deal-tabs" aria-label={d.dealLabel}>
        <a
          href={withParam(params, "deal", "sale", base)}
          aria-current={filters.deal === "sale"}
        >
          {d.tabBuy}
        </a>
        <a
          href={withParam(params, "deal", "rent", base)}
          aria-current={filters.deal === "rent"}
        >
          {d.tabRent}
        </a>
        <a href={withParam(params, "deal", null, base)} aria-current={!filters.deal}>
          {d.tabAll}
        </a>
      </nav>

      {/* Обычная форма с методом GET: фильтры живут в адресе страницы,
          поэтому ссылку можно отправить, а поисковик — проиндексировать.
          Клиентского кода для этого не нужно вовсе. */}
      <form className="filters" method="get" action="/">
        {filters.deal && <input type="hidden" name="deal" value={filters.deal} />}

        {/* Адрес и район одним полем — так его ищет человек: «Джал» это
            район, «Чуй 120» это адрес, и разбирать за него, что именно он
            ввёл, незачем. */}
        <div className="field grow">
          <label htmlFor="q">{d.address}</label>
          <input
            id="q"
            name="q"
            type="search"
            maxLength={60}
            placeholder={d.addressHint}
            defaultValue={filters.q ?? ""}
          />
        </div>

        <div className="field">
          <label htmlFor="kind">{d.kind}</label>
          <select id="kind" name="kind" defaultValue={filters.kind ?? ""}>
            <option value="">{d.anyKind}</option>
            {facets.kinds.map((k) => (
              <option key={k} value={k}>
                {d.kinds[k] ?? KIND_PLURAL[k]}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="rooms">{d.roomsFrom}</label>
          <select id="rooms" name="rooms" defaultValue={filters.rooms ?? ""}>
            <option value="">{d.anyRooms}</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="price_max">{d.priceTo}</label>
          <input
            id="price_max"
            name="price_max"
            type="number"
            min="0"
            step="100"
            inputMode="numeric"
            placeholder="120 000"
            defaultValue={filters.priceMax ?? ""}
          />
        </div>

        {/* Число на кнопке — это сколько сейчас найдено под текущие условия.
            Не обещание, а факт: нажатие ничего к нему не добавит. */}
        <button type="submit">{d.searchCount(page.total)}</button>

        {/* Нижний предел цены и сортировка — редкие поля. В строке они
            занимают место у частых, поэтому сложены; складка раскрыта сама,
            если ими уже пользуются, иначе выбор исчезал бы из виду. */}
        <details className="more" open={filters.priceMin !== null || filters.sort !== "fresh" || filters.zone !== null}>
          <summary>{d.moreFilters}</summary>
          <div className="more-row">
            {/* Выпадающий список районов живёт здесь: район уже набирается в
                поле адреса и выбирается строкой плашек под карточкой. Третий
                способ сделать то же самое в первом ряду только мешал. */}
            <div className="field">
              <label htmlFor="zone">{d.zoneLabel}</label>
              <select id="zone" name="zone" defaultValue={filters.zone ?? ""}>
                <option value="">{d.anyKind}</option>
                {facets.zones.map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="price_min">{d.priceFrom}</label>
              <input
                id="price_min"
                name="price_min"
                type="number"
                min="0"
                step="100"
                inputMode="numeric"
                defaultValue={filters.priceMin ?? ""}
              />
            </div>

            <div className="field">
              <label htmlFor="sort">{d.sortLabel}</label>
              <select id="sort" name="sort" defaultValue={filters.sort}>
                <option value="fresh">{d.sortConfirmed}</option>
                <option value="price_asc">{d.sortPriceUp}</option>
                <option value="price_desc">{d.sortPriceDown}</option>
                <option value="area_desc">{d.sortAreaDown}</option>
              </select>
            </div>

            {hasFilters && (
              <a className="reset" href={base}>
                Сбросить всё
              </a>
            )}
          </div>
        </details>
      </form>
      </div>

      {/* Районы строкой: самый частый вопрос к каталогу — «что есть в
          Центре», и ради него не стоит лезть в выпадающий список. */}
      {facets.zones.length > 0 && (
        <nav className="zonechips" aria-label={d.zonesLabel}>
          {facets.zones.slice(0, 8).map((z) => (
            <a key={z} href={withParam(params, "zone", filters.zone === z ? null : z, base)}
               aria-current={filters.zone === z}>
              {z}
            </a>
          ))}
        </nav>
      )}

      <p className="count">
        {page.total > 0 ? d.objectsCount(page.total) : d.emptyTitle}
        {page.pages > 1 ? ` · ${d.pageOf(page.page, page.pages)}` : null}
      </p>

      {page.items.length === 0 ? (
        <div className="empty">
          <strong>{d.emptyLede}</strong>
          Попробуйте расширить диапазон цены или снять фильтр по району.
          {hasFilters && (
            <>
              {" "}
              <a className="reset" href={base}>
                Показать весь каталог
              </a>
            </>
          )}
        </div>
      ) : (
        <div className="grid">
          {page.items.map((item) => (
            <ObjectCard key={item.id} item={item} lang={lang} base={base} />
          ))}
        </div>
      )}

      {page.pages > 1 && (
        <nav className="pager" aria-label={d.pagesLabel}>
          {page.page > 1 && <a href={pageHref(page.page - 1)}>{d.prevPage}</a>}
          {Array.from({ length: page.pages }, (_, i) => i + 1)
            .filter(
              (n) =>
                n === 1 ||
                n === page.pages ||
                Math.abs(n - page.page) <= 1,
            )
            .map((n, idx, arr) => (
              <span key={n} style={{ display: "contents" }}>
                {idx > 0 && arr[idx - 1] !== n - 1 && <span>…</span>}
                <a href={pageHref(n)} aria-current={n === page.page}>
                  {n}
                </a>
              </span>
            ))}
          {page.page < page.pages && <a href={pageHref(page.page + 1)}>{d.nextPage}</a>}
        </nav>
      )}

      {page.total > PAGE_SIZE && (
        <p className="count">
          Показываем по {PAGE_SIZE} объектов на странице.
        </p>
      )}
      </div>

      {/* Тёмная полоса в конце. Здесь не реклама, а честный ответ на то, чего
          в каталоге нет: половина объектов города в него не попадает, потому
          что собственник ещё не подписал договор. */}
      <CityMap params={params} counts={zoneCounts} current={filters.zone} base={base} lang={lang} />

      <section className="cta-band" id="zayavka">
        <div className="wrap">
          <div>
            <p className="kicker dark">{d.pitchEyebrow}</p>
            <h2>{d.pitchTitle}</h2>
            <p>{d.pitchLede}</p>
            {/* Форма теперь есть, и ведём прямо на неё. Прежний текст честно
                предупреждал, что её нет, — это перестало быть правдой. */}
            <a className="pill" href={`${base}/request`}>{d.pitchButton} →</a>
          </div>
          <ol className="steps">
            <li><b>{d.pitchStep1}</b><span>{d.pitchStep1Note}</span></li>
            <li><b>{d.pitchStep2}</b><span>{d.pitchStep2Note}</span></li>
            <li><b>{d.pitchStep3}</b><span>{d.pitchStep3Note}</span></li>
          </ol>
        </div>
      </section>
    </>
  );
}
