import { AGENCY_NAME } from './agency';
import { SPACE_LABEL, floorLabel } from './request-labels';

/**
 * Карточка заявки для группы.
 *
 * Вид взят у прежнего бота — владелец попросил именно его, и довод
 * простой: в ленте группы такие карточки читаются с одного взгляда.
 * Каждая строка подписана и помечена значком, и поле, которого нет,
 * пишется словом «Не указано», а не исчезает: в ленте, где карточки
 * идут подряд, пропавшая строка сдвигает остальные, и глаз каждый раз
 * ищет заново, где тут бюджет.
 *
 * Одного поля прежней карточки у нас нет и не подделываем:
 *
 *   «Заполнил: Имя (ID: …)» — у прежнего бота заявку набирал агент из
 *   «Заполнил: Имя (ID: …)» — у прежнего бота заявку набирал агент из
 *   Telegram, и это был ЕГО идентификатор. У нас заявку оставляет сам
 *   человек на сайте, и никакого Telegram за ней нет. Вместо выдуманного
 *   «Заполнил» стоит честный источник — сайт.
 *
 * Чистая функция и отдельный файл: её проверяет набор, а отправку —
 * нет. Та же граница, что у объявлений в listing-announce.
 */

export type Lead = {
  phone: string;
  name: string | null;
  /** Чего хочет сам человек: 'rent' — снять, 'buy' — купить. */
  deal: string | null;
  /** Заполнено — заявку оставил собственник: 'rent' сдаёт, 'sale' продаёт. */
  offerDeal: string | null;
  spaceType: string | null;
  rooms: number | null;
  city: string | null;
  district: string | null;
  budget: string | null;
  currency: string;
  /** Пожелание по этажу. Пусто — «Не важно», это одно и то же. */
  floorPref?: string | null;
  wishes: string | null;
  whatsapp: boolean;
  /** Откуда пришёл: метка из ссылки, например `th-k3x9qa`. Пусто — сайт. */
  source?: string | null;
};

/**
 * Откуда пришёл человек — одной строкой для группы.
 *
 * Метка `th-…` ставится в ссылке, которая уходит в ответе под постом в
 * Threads. Агент в группе видит не загадочный код, а слова: «из Threads»
 * — и саму метку, по которой в кабинете находится пост.
 */
function origin(source: string | null | undefined): string {
  const v = (source ?? '').trim();
  if (!v) return 'сайт liberterra.kg';
  return v.startsWith('th-') ? `из Threads, метка ${v}` : `источник ${v}`;
}

/** Заголовок: что человеку нужно. По нему карточку опознают в ленте. */
function heading(lead: Lead): string {
  if (lead.offerDeal === 'sale') return '🏠 ПРОДАЮ НЕДВИЖИМОСТЬ';
  if (lead.offerDeal === 'rent') return '🏠 СДАЮ ЖИЛЬЁ';
  if (lead.deal === 'buy') return '🔍 КУПЛЮ НЕДВИЖИМОСТЬ';
  return '🔍 ИЩУ ЖИЛЬЁ';
}

/**
 * Разделитель тысяч — НЕРАЗРЫВНЫЙ пробел, и это не придирка: Telegram
 * переносит строки по обычному, и «30» могло бы остаться на одной
 * строке, а «000 сом» уехать на другую. Берётся явно, а не как придётся
 * от toLocaleString: невидимый знак, пришедший сам собой, однажды
 * сменится обновлением среды, и проверка упадёт на пустом месте.
 */
const NBSP = '\u00A0';

/** Деньги с пробелами между тысячами и периодом у аренды. */
function money(lead: Lead): string {
  if (!lead.budget) return 'Не указан';

  const amount = Number(lead.budget);
  if (!Number.isFinite(amount) || amount <= 0) return 'Не указан';

  const unit = lead.currency === 'KGS' ? 'сом' : '$';
  // Период только у аренды: у покупки «в месяц» бессмысленно, а у
  // собственника, который сдаёт, это цена, за которую он сдаёт.
  const rent = lead.deal === 'rent' || lead.offerDeal === 'rent';

  const digits = amount.toLocaleString('ru').replace(/\s/g, NBSP);

  return `${digits}${NBSP}${unit}${rent ? '/мес' : ''}`;
}

/**
 * Тип помещения по-русски.
 *
 * В заявке лежит КЛЮЧ, каким его прислала форма: flat, office, warehouse.
 * В карточку он попадал как есть, и в группе стояло «Тип: flat» —
 * внутреннее слово на экране у людей, которые про наши ключи ничего не
 * знают и знать не должны.
 *
 * Словарь берём кабинетный, а не публичный: группа русская, а публичный
 * знает четыре языка и потребовал бы выбирать, на каком писать в чат.
 *
 * Первая буква заглавная: строка стоит после подписи «Тип:», и
 * «квартира» там читается обрывком, а не началом фразы. Незнакомый ключ
 * показываем как есть — это лучше пустоты: агент хотя бы поймёт, что
 * пришло, и скажет нам.
 */
function spaceWord(key: string | null): string {
  if (!key) return 'Не указан';

  const word = SPACE_LABEL[key] ?? key;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** Куда: город и район одной строкой, как в адресе. */
function where(lead: Lead): string {
  const parts = [lead.district, lead.city].filter(Boolean);
  return parts.length ? parts.join(', ') : 'Не указан';
}

export function buildLeadMessage(lead: Lead, bot?: string | null): string {
  const handle = (bot ?? '').trim().replace(/^@/, '');

  return [
    heading(lead),
    `🏠 Тип: ${spaceWord(lead.spaceType)}`,
    `📍 Район: ${where(lead)}`,
    `🛏 Комнат: ${lead.rooms ? String(lead.rooms) : 'Не указано'}`,
    `🏢 Этаж: ${floorLabel(lead.floorPref)}`,
    `💰 Бюджет: ${money(lead)}`,
    `📝 Пожелания: ${lead.wishes || 'Не указано'}`,
    `📞 Контакт: ${lead.phone}${lead.whatsapp ? ' ✅ WhatsApp' : ''}`,
    `👤 Оставил: ${lead.name || 'Без имени'} · ${origin(lead.source)}`,
    handle ? `🔍 ${AGENCY_NAME} | @${handle}` : `🔍 ${AGENCY_NAME}`,
  ].join('\n');
}
