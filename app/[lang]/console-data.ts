import {
  catalogCities, catalogCount, catalogCurrencies, catalogZoneCounts,
  type CatalogDeal,
} from '@/lib/db/catalog';
import { GEO, regionOf, zonesOf } from '@/lib/geo';
import { t, type Lang } from '@/lib/i18n';
import type { CatalogFilters } from '@/lib/catalog-params';

/**
 * Данные для пульта поиска: словарь мест, валюты, счётчики.
 *
 * Общее для каталога и карты. Собиралось прямо в странице каталога, пока
 * пульт был только там; карте нужен тот же словарь, а переписывать его
 * рядом — верный способ получить два разных справочника районов.
 */
export async function consoleData(
  lang: Lang,
  f: CatalogFilters,
  deal: CatalogDeal,
  regionCities: string[] | null,
  failed: boolean,
) {
  const d = t(lang);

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


  return { sharedCount, currencies, cities, manyCities, zoneCounts, geo };
}
