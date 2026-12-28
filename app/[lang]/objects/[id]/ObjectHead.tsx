import {
  BadgeCheck, Building, CalendarDays, Coins, DoorOpen, Layers, MapPin, Ruler, type LucideIcon,
} from 'lucide-react';
import { FavButton } from '../../../FavButton';
import { ShareButton } from '../../../ShareButton';
import type { CatalogItem } from '@/lib/db/catalog';
import { daysSince, priceView } from '@/lib/catalog-params';
import type { Money } from '@/lib/fx';
import { freshWordIn, LOCALE, spaceName, t, type Lang } from '@/lib/i18n';

/** Дробь по-русски и по-кыргызски пишется через запятую. */
const areaIn = (lang: Lang, area: number) =>
  `${lang === 'ru' || lang === 'ky' ? String(area).replace('.', ',') : area} ${t(lang).sqm}`;

/** Дата по правилам языка: 18.11.2026, 11/18/2026, 2026/11/18.
 *  Короткая форма, а не «18 нояб. 2026 г.»: длинная не помещалась в
 *  плитку и ломалась на две строки. */
const dateIn = (lang: Lang, iso: string) =>
  new Intl.DateTimeFormat(LOCALE[lang], { dateStyle: 'short' }).format(new Date(iso));

/**
 * Как назвать объект в заголовке, вкладке и пересланной ссылке.
 *
 * Ориентир, если он есть. Когда у объекта не заполнено ничего, кроме
 * города, местом становится сам город, и двадцать разных помещений
 * назывались одним словом «Бишкек». Тогда называем то, что сдаётся.
 */
export function objectName(lang: Lang, o: CatalogItem): string {
  const place = o.address.trim();
  if (place && place !== (o.city.trim() || 'Бишкек')) return place;
  const kind = spaceName(lang, o) === t(lang).kinds.commercial ? t(lang).commercialPlace : spaceName(lang, o);
  const what = kind.charAt(0).toUpperCase() + kind.slice(1);
  return o.area ? `${what}, ${areaIn(lang, o.area)}` : what;
}

/** Верхний лист страницы: что это, где, почём и главные цифры. */
export function ObjectHead({ lang, o, money, rate, asOf, share, partner }: {
  lang: Lang; o: CatalogItem; money: Money | null; rate: number | null;
  /** День курса, по которому пересчитано. */
  asOf: string | null;
  /** Строка для «Поделиться». */
  share: string;
  /** Условие партнёру; пусто всем, кроме вошедшего агента. */
  partner: string | null;
}) {
  const d = t(lang);
  const name = objectName(lang, o);
  const price = priceView(lang, o.price, o.currency, money, rate);
  // За метр сравнивают то, что покупают, и помещения под дело. У жилья в
  // аренду такой цены никто не называет, а участок меряют сотками.
  const perMeter = o.area && o.kind !== 'land' && (o.deal_type === 'sale' || o.kind === 'commercial')
    ? priceView(lang, Math.round(o.price / o.area), o.currency, money, rate).main : null;
  // Город и район — если их ещё нет в заголовке.
  const where = [o.city.trim(), o.zone?.trim()].filter((v) => v && v !== name).join(', ');

  const specs: Array<{ icon: LucideIcon; hue: string; label: string; value: string }> = [
    ...(o.area ? [{ icon: Ruler, hue: 'blue', label: d.areaLabel, value: areaIn(lang, o.area) }] : []),
    ...(o.rooms ? [{ icon: DoorOpen, hue: 'violet', label: d.roomsLabel, value: String(o.rooms) }] : []),
    ...(o.floor ? [{
      icon: Layers, hue: 'cyan', label: d.floorLabel,
      value: `${o.floor}${o.floors_total ? ` ${d.floorOf} ${o.floors_total}` : ''}`,
    }] : []),
    ...(perMeter ? [{ icon: Coins, hue: 'green', label: d.perMeter, value: perMeter }] : []),
    // Дата публикации в базе необязательна. Если её нет, показывается дата
    // актуальности: она есть всегда, и это ближайшее по смыслу.
    { icon: CalendarDays, hue: 'amber', label: d.published, value: dateIn(lang, o.published_at ?? o.actual_at) },
  ];

  return (
    <section className="sheet ohead">
      <div className="ohead-top">
        <p className="ohead-tags">
          <span className="otag" data-hue={o.deal_type === 'sale' ? 'green' : 'blue'}>
            {o.deal_type === 'sale' ? d.sale : d.rent}
          </span>
          <span className="otag"><Building size={15} aria-hidden="true" />{spaceName(lang, o)}</span>
        </p>
        {/* Сохранить и поделиться — наверху, а не внизу страницы:
            объявление пересылают и откладывают в первые секунды, ещё до
            того, как дочитают описание. */}
        <div className="dhead-act">
          <FavButton lang={lang} id={o.id} />
          <ShareButton lang={lang} title={share} />
        </div>
      </div>

      <h1>{name}</h1>
      {where ? <p className="ohead-where"><MapPin size={18} aria-hidden="true" />{where}</p> : null}

      {/* В заголовке вкладки и в разметке для поисковика цена остаётся
          ИСХОДНОЙ — см. generateMetadata. Пересчёт живёт только здесь, на
          экране, и только с пометкой. */}
      <div className="oprice">
        <div>
          <p className="price-big num">
            {price.main}
            {o.deal_type === 'rent' ? <small>{d.perMonth}</small> : null}
          </p>
          {price.note ? (
            <p className="price-orig">
              {price.note} {d.priceFromAd}
              {asOf ? <span className="key">{d.rateNote(dateIn(lang, asOf))}</span> : null}
            </p>
          ) : null}
          {/* Доля партнёра — здесь же, у цены: агент пришёл за одним
              числом и не должен искать его по странице. */}
          {partner ? <p className="cobroke" title={d.partnerOnlyAgents}>{partner}</p> : null}
        </div>
        <p className="ofresh">
          <BadgeCheck size={24} aria-hidden="true" />
          <span>{d.confirmedPrice}<small>{freshWordIn(lang, daysSince(o.actual_at))}</small></span>
        </p>
      </div>

      {/* Честная подпись под снимками: с кадров стёрли предметы. Свет и
          баланс белого квартиру не меняют и пометки не требуют — иначе
          ярлык висел бы на каждом объявлении и перестал бы читаться. */}
      {o.retouched ? <p className="retouch">{d.retouched}</p> : null}

      <dl className="ospecs">
        {specs.map((s) => (
          <div className="ospec" key={s.label} data-hue={s.hue}>
            <s.icon size={24} aria-hidden="true" />
            <div><dt>{s.label}</dt><dd className="num">{s.value}</dd></div>
          </div>
        ))}
      </dl>
    </section>
  );
}
