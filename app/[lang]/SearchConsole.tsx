import Link from 'next/link';
import { catalogHref, moneySign, type CatalogFilters } from '@/lib/catalog-params';
import type { CatalogDeal } from '@/lib/db/catalog';
import type { Money } from '@/lib/fx';
import { t, type Lang } from '@/lib/i18n';
import { FindButton } from '../FindButton';
import { GeoPick, type GeoData } from '../GeoPick';

/**
 * Пульт поиска: вкладки сделки и поля отбора.
 *
 * Общий для каталога и карты. Вынесен из страницы каталога, когда карте
 * понадобились те же фильтры: второй пульт, написанный рядом, разошёлся
 * бы с первым на первой же правке — и человек, перешедший с карты в
 * список, терял бы часть отбора, не понимая почему.
 *
 * Куда отправлять форму, решает вызывающий: каталог ищет у себя, карта —
 * у себя. Имена полей и разбор общие (lib/catalog-params), поэтому
 * переход между ними сохраняет выбранное.
 */
export function SearchConsole({
  lang, f, deal, geo, currencies, money, sharedCount, action, hrefFor,
}: {
  lang: Lang; f: CatalogFilters; deal: CatalogDeal; geo: GeoData;
  /** Валюты каталога: одна — подписываем ею поле цены, несколько — нечем. */
  currencies: string[];
  /** Выбранная валюта показа, если курс известен. */
  money: Money | null;
  /** Сколько комнат с подселением в каталоге: нет ни одной — нет вкладки. */
  sharedCount: number;
  /** Куда отправлять форму: каталог или карта. */
  action: string;
  /** Адрес вкладки сделки: у карты свой, у каталога свой. */
  hrefFor: (next: CatalogFilters) => string;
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
    hrefFor({ ...f, deal: v, kind: shared ? null : f.kind });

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
          <Link href={hrefFor({ ...f, deal: 'rent', kind: 'room' })}
                className="tab" aria-current={shared ? 'true' : undefined}>
            {d.tabShared}
          </Link>
        ) : null}
      </div>

      <form method="get" action={action}>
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
          {/* Поиск словами — первым полем. Человек, который знает улицу,
              не должен искать её списками: он пишет «Киевская» и видит
              Киевскую. Списки отвечают на «какое жильё», поиск — на
              «где именно». */}
          <div className="cell wide">
            <label htmlFor="q">{d.searchLabel}</label>
            <input id="q" name="q" type="search" defaultValue={f.q ?? ''}
                   placeholder={d.searchHint} autoComplete="off" />
          </div>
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
        <details className="more"
                 open={f.priceMin != null || f.areaMin != null || f.areaMax != null}>
          <summary>{d.moreFilters}</summary>
          <div className="row sub">
            <div className="cell">
              <label htmlFor="from">{d.priceFrom}</label>
              <input id="from" name="from" type="number" min={0} step={1000}
                     inputMode="numeric" defaultValue={f.priceMin ?? ''} />
            </div>
            {/* Площадь — о том, поместится ли, а не о кошельке. Двумя
                полями, а не списком «до 40 / 40–60 / от 60»: готовые
                ступени всегда чуть-чуть не те, что нужны человеку. */}
            <div className="cell">
              <label htmlFor="area_from">{d.areaFrom}</label>
              <input id="area_from" name="area_from" type="number" min={0} step={1}
                     inputMode="numeric" defaultValue={f.areaMin ?? ''} />
            </div>
            <div className="cell">
              <label htmlFor="area_to">{d.areaTo}</label>
              <input id="area_to" name="area_to" type="number" min={0} step={1}
                     inputMode="numeric" defaultValue={f.areaMax ?? ''} />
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

