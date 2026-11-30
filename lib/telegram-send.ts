/**
 * Отправка сообщения в Telegram.
 *
 * Вынесено из маршрута напоминаний, когда появился второй маршрут с
 * расписанием. Копия этой функции во втором файле означала бы, что
 * однажды они разойдутся: в одной появится обработка ошибки, в другой
 * нет, и сломается та, про которую забыли.
 *
 * Возвращает строку с причиной или null при успехе. Исключений не
 * бросает: неудачная доставка — обычное дело, и обрывать из-за неё
 * рассылку остальным нельзя.
 */
import { TELEGRAM_GROUP } from './agency';

/**
 * Группа агентства: туда уходят заявки с сайта, объявления об объектах и
 * ручные сообщения из кабинета.
 *
 * Адрес в одном месте намеренно — по той же причине, что и сама эта
 * функция. Он был вписан строкой в маршрут заявок; к этой копии успели
 * добавиться вторая в объявлениях и третья в кабинете, и все три
 * разошлись бы при первой же смене группы.
 *
 * Запасное значение берётся из TELEGRAM_GROUP, а не пишется здесь ещё
 * раз: там оно стоит для ссылки, которую показывают людям, и смена
 * группы должна править одну строку, а не две.
 *
 * Ссылку из этого значения строить НЕЛЬЗЯ. Настройка может задать
 * числовой id (-100…), который Telegram принимает как адресата, но по
 * которому нет страницы t.me. Поэтому видимая ссылка живёт в
 * TELEGRAM_GROUP.url и считается отдельно.
 */
export function leadsChat(): string {
  return process.env.TELEGRAM_LEADS_CHAT ?? TELEGRAM_GROUP.handle;
}

export async function sendTelegram(chatId: number | string, text: string): Promise<string | null> {
  return call('sendMessage', { chat_id: chatId, text, disable_notification: false });
}

/**
 * Снимок с подписью.
 *
 * Объявление без картинки в ленте недвижимости пролистывают, поэтому для
 * него нужен именно sendPhoto. Снимок уходит ССЫЛКОЙ: Telegram забирает
 * его сам, и гонять файл через Worker незачем.
 *
 * Ссылка обязана быть абсолютной и открытой без входа — Telegram ходит за
 * ней со своей стороны, где ни cookie, ни сессии нет.
 */
export async function sendTelegramPhoto(
  chatId: number | string, photo: string, caption: string,
): Promise<string | null> {
  return call('sendPhoto', { chat_id: chatId, photo, caption });
}

async function call(method: string, body: unknown): Promise<string | null> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return 'TELEGRAM_BOT_TOKEN не задан';

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (res.ok) return null;

    // Описание ошибки от Telegram полезно в журнале, и токен в тексте
    // ответа не встречается — записывать его безопасно.
    const detail = await res.text();
    return `Telegram ответил ${res.status}: ${detail.slice(0, 200)}`;
  } catch (e) {
    return `не удалось отправить: ${e instanceof Error ? e.message : 'неизвестная ошибка'}`;
  }
}

/**
 * Перенос сообщения как есть, без подписи «переслано».
 *
 * Нужен поддержке в обе стороны: обращение человека уходит админу, ответ
 * админа возвращается человеку. Именно copyMessage, а не forward, по двум
 * причинам. Пересылка от человека, закрывшего ссылку на свой профиль,
 * приходит обезличенной, и ответить на неё нечем. А ответ администратора,
 * пересланный обратно, показал бы человеку его личный чат — ответ должен
 * выглядеть сообщением от бота, а не приглашением писать админу напрямую.
 *
 * Снимки, голосовые и документы переносятся при этом сами: переносится
 * сообщение целиком, а не его текст.
 */
export async function copyTelegramMessage(
  chatId: number | string, fromChatId: number | string, messageId: number,
): Promise<string | null> {
  return call('copyMessage', {
    chat_id: chatId,
    from_chat_id: fromChatId,
    message_id: messageId,
  });
}
