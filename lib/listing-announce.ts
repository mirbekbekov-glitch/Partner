import type { ObjectView } from './db/objects';
import { sendTelegram, sendTelegramPhoto } from './telegram-send';
import { fromMinor } from './db/money';
import { publicMoney } from './catalog-params';
import { spaceName } from './i18n';
import { siteUrl } from './site';

/**
 * Объявление уходит в Telegram-группу при публикации.
 *
 * Зачем. Группа — витрина площадки, и до сих пор туда попадали только
 * заявки. Объявление агент выкладывал на сайт, а в группу переносил
 * руками или не переносил вовсе: лишний шаг, про который забывают, и
 * видно это становится не сразу.
 *
 * Со снимком, а не текстом. Объявление без картинки в ленте
 * недвижимости пролистывают. Снимок берётся первый — тот же, что в
 * каталоге стоит на карточке.
 *
 * Чужие ссылки на снимки НЕ отправляются. Часть объявлений пришла с
 * ссылками на Google Drive, и те уже отваливались: Telegram забирает
 * картинку со своей стороны, а по мёртвой ссылке получит отказ и не
 * отправит НИЧЕГО. Поэтому для чужого снимка уходит текст — объявление
 * в группе окажется в любом случае.
 *
 * Отправку не ждут и ошибку не поднимают: публикация уже состоялась, и
 * отменять её из-за недоставленного сообщения нельзя. Но неудача
 * ЗАПИСЫВАЕТСЯ — иначе молчащая группа не отличима от отсутствия новых
 * объявлений.
 */

/** Наш ли это снимок: чужие ссылки Telegram может не открыть. */
function ownPhoto(url: string): boolean {
  return url.startsWith('/photos/');
}

/** Подпись под снимком. Telegram режет её на 1024 знаках — держимся короче. */
export function buildListingMessage(o: ObjectView): string {
  const price = fromMinor(o.price_minor) ?? 0;
  const what = spaceName('ru', o);
  const deal = o.deal_type === 'rent' ? 'Аренда' : 'Продажа';

  const lines: string[] = [`🏢 ${deal}: ${what}`, ''];

  const size: string[] = [];
  if (o.rooms) size.push(`${o.rooms} ком.`);
  if (o.area) size.push(`${o.area} м²`);
  if (o.floor && o.floors_total) size.push(`${o.floor}/${o.floors_total} этаж`);
  else if (o.floor) size.push(`${o.floor} этаж`);
  if (size.length) lines.push(size.join(' · '));

  const where = [o.district, o.city].filter(Boolean).join(', ');
  if (where) lines.push(`📍 ${where}`);

  lines.push(`💰 ${publicMoney('ru', price, o.currency)}`);
  lines.push('', siteUrl(`/ru/objects/${o.id}`));

  return lines.join('\n');
}

/**
 * Отправить объявление в группу. Возвращает причину отказа или null.
 *
 * Группа та же, что у заявок: витрина одна, и разводить их по разным
 * адресам значит завести вторую настройку, про которую забудут.
 */
export async function announceListing(o: ObjectView): Promise<string | null> {
  const chat = process.env.TELEGRAM_LEADS_CHAT ?? '@NedvizhimostKGZ';
  const caption = buildListingMessage(o);
  const photo = o.photos.find(ownPhoto);

  if (!photo) return await sendTelegram(chat, caption);

  const failed = await sendTelegramPhoto(chat, siteUrl(photo), caption);
  if (!failed) return null;

  // Снимок не ушёл — отправляем текстом. У Telegram предел 5 МБ на
  // картинку ПО ССЫЛКЕ, а снимки с телефона бывают и тяжелее; бывает и
  // просто отказ на их стороне. Без этого запасного пути тяжёлый снимок
  // означал бы, что объявления в группе нет вообще — то есть худший
  // исход вместо чуть менее заметного.
  //
  // Строки отсюда попадают в журнал как есть, поэтому они САМООПИСАТЕЛЬНЫ:
  // «ушло текстом» и «не ушло» — разные события, и записать второе вместо
  // первого значит поднять тревогу там, где объявление на месте.
  const textFailed = await sendTelegram(chat, caption);
  return textFailed
    ? `не ушло в группу — снимком: ${failed}; текстом: ${textFailed}`
    : `ушло в группу текстом, снимок не принят — ${failed}`;
}
