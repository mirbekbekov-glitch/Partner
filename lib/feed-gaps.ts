/**
 * Чего не хватает объявлению для площадок — одно правило на фид, карточку
 * и форму. Без доступа к базе и к серверу: форма считает его в браузере,
 * пока агент заполняет поля.
 */
import {
  BUILDING_TYPE, CATEGORY, COMMERCIAL_TYPE, PARKING_TYPE, RENTAL_TERM,
  ROOM_LOCATION, SERIE, fromList, mhouseCommercial, mhouseTerm, regionOf,
} from './mhouse';

/**
 * Комнатность на языке площадки.
 *
 * У неё это список, а не число: шесть и больше идут одним значением.
 * Свободную планировку мы не храним, поэтому её здесь нет.
 */
export function roomsValue(rooms: number | null): string | null {
  if (rooms === null || rooms < 1) return null;
  return rooms >= 6 ? '6 и более' : String(rooms);
}

/**
 * Что нужно знать об объекте, чтобы судить о его готовности к выгрузке.
 *
 * Описан составом, а не ссылкой на тип витрины: ту же проверку зовёт
 * карточка в кабинете, а у неё свой запрос. Общий состав держит обе
 * стороны на одном наборе полей, и забыть одно из них молча не выйдет.
 */
export type FeedCandidate = {
  kind: string;
  /** Наш точный вид. Значение для справочника площадки выводится из него. */
  subkind?: string | null;
  /** Наш срок аренды в днях. Слово площадки выводится из него. */
  term_days_min?: number | null;
  term_days_max?: number | null;
  deal_type: 'rent' | 'sale';
  city: string;
  description: string | null;
  photos: string[];
  rooms: number | null;
  area: number | null;
  floor: number | null;
  floors_total: number | null;
  latitude: number | null;
  longitude: number | null;
  region: string | null;
  building_type: string | null;
  serie: string | null;
  land_area: number | null;
  rental_term: string | null;
  commercial_type: string | null;
  room_location: string | null;
  parking_type: string | null;
};

/**
 * Чего не хватает объявлению для публикации на площадке.
 *
 * Возвращает список незаполненных обязательных полей. Пустой список —
 * объявление можно выгружать. Тот же список показывается на карточке
 * объекта: агент должен видеть пробел в кабинете, а не узнавать о нём из
 * отчёта площадки через сутки.
 */
/**
 * Вид коммерции для площадки: выведенный из нашего кода или прежний.
 *
 * Наш код — главный. Прежнее значение остаётся запасным путём для
 * объектов, заведённых до subkind: их никто не переписывал, и терять
 * их выгрузку из-за нашей перестройки словаря нельзя.
 *
 * fromList оставлен снаружи — он сверяет результат со справочником
 * площадки, и выдуманное значение до файла не доходит.
 */
export function commercialFor(item: FeedCandidate): string | null {
  return mhouseCommercial(item.subkind) ?? item.commercial_type;
}

/** Срок для площадки: выведенный из наших дней или прежний. Та же логика. */
export function termFor(item: FeedCandidate): string | null {
  return mhouseTerm(item.term_days_min ?? null, item.term_days_max ?? null)
    ?? item.rental_term;
}

export function missingFields(item: FeedCandidate): string[] {
  const miss: string[] = [];
  const category = CATEGORY[item.kind];

  if (!category) return ['вид объекта площадке неизвестен'];
  if (item.latitude === null || item.longitude === null) miss.push('координаты');
  if (!regionOf(item.city, item.region)) miss.push('регион');
  if (!item.description) miss.push('описание');
  if (item.photos.length === 0) miss.push('фото');
  if (item.deal_type === 'rent' && !fromList(RENTAL_TERM, termFor(item))) {
    miss.push('срок аренды');
  }

  if (category === 'квартира') {
    if (!roomsValue(item.rooms)) miss.push('комнат');
    if (!item.area) miss.push('площадь');
    if (item.floor === null) miss.push('этаж');
    if (item.floors_total === null) miss.push('этажей в доме');
    if (!fromList(BUILDING_TYPE, item.building_type)) miss.push('тип дома');
    if (!fromList(SERIE, item.serie)) miss.push('серия');
  }

  if (category === 'дом') {
    if (!roomsValue(item.rooms)) miss.push('комнат');
    if (!item.area) miss.push('площадь');
    if (!item.land_area) miss.push('площадь участка');
  }

  if (category === 'участок' && !item.land_area) miss.push('площадь участка');

  if (category === 'коммерческая недвижимость') {
    if (!fromList(COMMERCIAL_TYPE, commercialFor(item))) miss.push('вид коммерции');
    if (!item.area) miss.push('площадь');
  }

  if (category === 'комната') {
    if (!fromList(ROOM_LOCATION, item.room_location)) miss.push('где комната');
    if (!roomsValue(item.rooms)) miss.push('комнат');
    if (!item.area) miss.push('площадь');
    if (item.floor === null) miss.push('этаж');
    if (item.floors_total === null) miss.push('этажей в доме');
  }

  if (category === 'паркинг/гараж' && !fromList(PARKING_TYPE, item.parking_type)) {
    miss.push('паркинг или гараж');
  }

  return miss;
}
