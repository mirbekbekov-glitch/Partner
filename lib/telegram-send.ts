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

/**
 * Закрытая группа команды: то, чего клиентам видеть нельзя.
 *
 * Запасного адреса нет намеренно. leadsChat() по умолчанию ведёт в
 * публичную группу, и рабочая карточка с чужими агентствами ушла бы её
 * подписчикам.
 */
export function teamChat(): string | null {
  return process.env.TELEGRAM_TEAM_CHAT?.trim() || null;
}

export async function sendTelegram(chatId: number | string, text: string): Promise<string | null> {
  return call('sendMessage', { chat_id: chatId, text, disable_notification: false });
}

/**
 * Сообщение с кнопкой «отправить свой номер».
 *
 * Кнопка именно такая — request_contact: номер приходит ОТ TELEGRAM,
 * из учётной записи, а не набирается руками. Человек не ошибётся в
 * цифре, и номер заведомо тот, с которого он пишет.
 *
 * Клавиатура одноразовая и убирается сама: висящая кнопка «отправить
 * номер» после того, как номер уже отправлен, выглядит так, будто его
 * не приняли.
 */
export async function askTelegramPhone(
  chatId: number | string, text: string, button: string,
): Promise<string | null> {
  return call('sendMessage', {
    chat_id: chatId,
    text,
    reply_markup: {
      keyboard: [[{ text: button, request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true,
    },
  });
}

/** Сообщение, убирающее клавиатуру с кнопкой. */
export async function sendTelegramPlain(
  chatId: number | string, text: string,
): Promise<string | null> {
  return call('sendMessage', {
    chat_id: chatId, text, reply_markup: { remove_keyboard: true },
  });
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
  return (await send(method, body)).error;
}

async function send(
  method: string, body: unknown,
): Promise<{ error: string | null; messageId: number | null }> {
  const no = (error: string) => ({ error, messageId: null });
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return no('TELEGRAM_BOT_TOKEN не задан');

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (res.ok) {
      const done = await res.json().catch(() => null) as { result?: { message_id?: number } } | null;
      return { error: null, messageId: done?.result?.message_id ?? null };
    }

    // Описание ошибки от Telegram полезно в журнале, и токен в тексте
    // ответа не встречается — записывать его безопасно.
    const detail = await res.text();
    return no(`Telegram ответил ${res.status}: ${detail.slice(0, 200)}`);
  } catch (e) {
    return no(`не удалось отправить: ${e instanceof Error ? e.message : 'неизвестная ошибка'}`);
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

/** Кнопка под сообщением: подпись и то, что вернётся в callback_query. */
export type Button = { text: string; data: string };

/**
 * Сообщение с кнопками под ним.
 *
 * Кнопки — не украшение: решение по заявке принимается в один тап, в том
 * же чате, где пришло извещение. Открывать ради этого кабинет значит
 * откладывать решение на «потом», а новичок всё это время ждёт.
 *
 * Нажатие приходит обратно обновлением callback_query, и Telegram шлёт
 * такие обновления, ТОЛЬКО если они перечислены в allowed_updates при
 * установке обработчика (lib/db/telegram-webhook.ts). Без этого кнопки
 * нарисуются и будут молчать — отказ тихий, и поймать его можно лишь
 * нажав.
 */
export async function sendTelegramButtons(
  chatId: number | string, text: string, buttons: Button[] | Button[][],
): Promise<string | null> {
  return (await sendTelegramKept(chatId, text, buttons)).error;
}

/** То же, но с номером сообщения: им его потом переписывают на месте. */
export async function sendTelegramKept(
  chatId: number | string, text: string, buttons: Button[] | Button[][],
): Promise<{ error: string | null; messageId: number | null }> {
  return send('sendMessage', { chat_id: chatId, text, reply_markup: keyboard(buttons) });
}

/** Плоский список — одна строка кнопок, вложенный — строка на каждый. */
function keyboard(buttons: Button[] | Button[][]) {
  const rows = (Array.isArray(buttons[0]) ? buttons : [buttons]) as Button[][];
  return {
    inline_keyboard: rows.filter((r) => r.length > 0)
      .map((r) => r.map((b) => ({ text: b.text, callback_data: b.data }))),
  };
}

/** Вопрос, на который ждут ответа: поле ответа открывается само. */
export async function askTelegram(
  chatId: number | string, text: string, hint: string,
): Promise<string | null> {
  return call('sendMessage', {
    chat_id: chatId, text,
    reply_markup: { force_reply: true, input_field_placeholder: hint },
  });
}

/** Сменить кнопки под сообщением, не трогая текст. */
export async function editTelegramButtons(
  chatId: number | string, messageId: number, buttons: Button[] | Button[][],
): Promise<string | null> {
  return call('editMessageReplyMarkup', {
    chat_id: chatId, message_id: messageId, reply_markup: keyboard(buttons),
  });
}

/**
 * Ответ на нажатие.
 *
 * Обязателен, и это не вежливость: пока ответа нет, Telegram крутит
 * часики на кнопке у нажавшего и через несколько секунд показывает ему
 * ошибку — хотя действие могло пройти. Поэтому отвечаем всегда, даже
 * когда решение не состоялось.
 */
export async function answerTelegramCallback(
  callbackId: string, text?: string,
): Promise<string | null> {
  return call('answerCallbackQuery', {
    callback_query_id: callbackId,
    ...(text ? { text, show_alert: false } : {}),
  });
}

/**
 * Переписать уже отправленное сообщение.
 *
 * Нужно сразу после решения: кнопки убираются, а на их месте остаётся,
 * что именно решено и кем. Иначе второй админ нажмёт по тем же кнопкам
 * ещё раз, не зная, что вопрос закрыт.
 */
export async function editTelegramText(
  chatId: number | string, messageId: number, text: string, buttons: Button[] = [],
): Promise<string | null> {
  return call('editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text,
    reply_markup: keyboard(buttons),
  });
}
