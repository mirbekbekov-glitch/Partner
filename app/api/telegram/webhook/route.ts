import { completeTelegramLink } from '@/lib/db/telegram';
import { supportAdminIds } from '@/lib/db/support';
import { explain } from '@/lib/db/report';
import { decideAgent } from '@/lib/db/moderation';
import {
  answerTelegramCallback, askTelegram, askTelegramPhone, copyTelegramMessage, editTelegramText,
  editTelegramButtons, sendTelegram, sendTelegramPlain,
} from '@/lib/telegram-send';
import { rememberBotText, takeBotText } from '@/lib/db/bot-pending';
import { submitRequest } from '@/lib/db/requests';
import { actualFrom, confirmFromBot } from '@/lib/db/actuality';
import { digestMarks, markDigestRead, remindDigestAt } from '@/lib/db/digest';
import { teamDigestMessages } from '@/lib/db/team-digest';
import { refreshTeamDigest } from '@/lib/refresh-team-digest';
import {
  askedDay, askTime, clock, digestAction, digestButtons, laterButtons, momentOf,
  parseTime, timeProblem,
} from '@/lib/digest-buttons';

/**
 * Обработчик бота: сюда Telegram шлёт сообщения.
 *
 * ГЛАВНОЕ ЗДЕСЬ — проверка подлинности. Маршрут открыт в интернет, и
 * привязка Telegram не спрашивает входа: кто угодно мог бы прислать
 * «/start <чужой код>» со своим идентификатором и получить чужие
 * напоминания. Поэтому Telegram при установке обработчика получает
 * секрет и присылает его заголовком с каждым обновлением; без совпадения
 * мы не читаем тело вовсе.
 *
 * Секрет не задан — маршрут ОТКЛЮЧЁН. Открытый обработчик хуже, чем
 * неработающая привязка: неработающую видно сразу, а открытую — никогда.
 *
 * Ответ всегда 200, кроме отказа в подлинности. Telegram на любой другой
 * код повторяет обновление, и ошибка в разборе превратилась бы в
 * бесконечный поток одного и того же сообщения.
 *
 * Бот делает три вещи: привязывает Telegram к кабинету по одноразовому
 * коду, передаёт обращения в поддержку и принимает решения админа по
 * новичкам — кнопкой под извещением. Больше ничего: он служебный, а не
 * собеседник.
 */
export const dynamic = 'force-dynamic';

/** Сравнение за постоянное время: по времени ответа секрет не подбирается. */
function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

type Sender = { id?: number; first_name?: string; last_name?: string; username?: string };

/** Карточка контакта: её присылает кнопка request_contact. */
type Contact = {
  phone_number?: string;
  first_name?: string;
  last_name?: string;
  /** Чей это номер. Своим считается только совпавший с отправителем. */
  user_id?: number;
};

type Message = {
  message_id?: number;
  text?: string;
  caption?: string;
  from?: Sender;
  chat?: { id?: number; type?: string };
  reply_to_message?: { text?: string; caption?: string };
  contact?: Contact;
};

/**
 * Нажатие на кнопку.
 *
 * Приходит, только если 'callback_query' перечислен в allowed_updates при
 * установке обработчика. Забыть про это — значит нарисовать кнопки,
 * которые молчат.
 */
type Callback = {
  id?: string;
  data?: string;
  from?: Sender;
  message?: {
    message_id?: number; chat?: { id?: number };
    reply_markup?: { inline_keyboard?: Array<Array<{ text?: string; callback_data?: string }>> };
  };
};

type Update = { message?: Message; callback_query?: Callback };

/** Что закодировано в кнопке: решение и о ком. */
const DECISION = /^agent:(approve|reject):([0-9a-f-]{36})$/;

/**
 * Метка, по которой ответ администратора находит адресата.
 *
 * Она стоит в тексте сообщения, которое уходит админу, и возвращается
 * оттуда в reply_to_message. Это и есть вся «память» поддержки: хранить
 * пары «сообщение → человек» в базе не нужно, Telegram приносит их сам.
 *
 * Почему не отправитель пересланного сообщения. У человека, закрывшего
 * ссылку на профиль, пересылка приходит обезличенной — поле с
 * отправителем пустое, и ответить такому обращению нечем. Метка в тексте
 * работает всегда.
 */
const MARKER = /support_user_id:(\d+)/;

/** Имя обратившегося — для шапки обращения. */
function nameOf(user: Sender | undefined): string {
  const name = [user?.first_name, user?.last_name].filter(Boolean).join(' ').trim();
  return name || 'без имени';
}

/**
 * Ответ администратора человеку.
 *
 * Возвращает false, если это не ответ на обращение: тогда сообщение
 * разбирается дальше обычным порядком.
 */
async function answerFromAdmin(message: Message, adminChat: number): Promise<boolean> {
  const quoted = message.reply_to_message;
  if (!quoted) return false;

  const found = MARKER.exec(String(quoted.text ?? quoted.caption ?? ''));
  if (!found) return false;

  const recipient = Number(found[1]);
  const messageId = message.message_id;
  if (!Number.isFinite(recipient) || typeof messageId !== 'number') return false;

  // Ответ уходит копией: человек должен увидеть сообщение от бота, а не
  // пересылку из личного чата администратора.
  const failed = await copyTelegramMessage(recipient, adminChat, messageId);

  await sendTelegram(
    adminChat,
    failed
      ? '⚠️ Ответ не доставлен. Возможно, человек заблокировал бота.'
      : '✅ Ответ отправлен.',
  );

  return true;
}

/**
 * Обращение человека — администраторам.
 *
 * Шапка и само сообщение идут двумя сообщениями, а не одним. Обращение
 * копируется как есть, со снимками и голосовыми, а метка для ответа
 * обязана быть в тексте — соединить это в одном сообщении нельзя.
 */
async function askSupport(message: Message, from: number, chat: number): Promise<void> {
  const admins = await supportAdminIds();

  if (!admins.length) {
    // Честно: обращение никуда не ушло. Молчаливое «принято» хуже отказа.
    await sendTelegram(chat, 'Поддержка сейчас недоступна. Напишите нам позже или через кабинет Liberterra.');
    return;
  }

  const user = message.from;
  const head = [
    '🆘 Обращение в поддержку',
    `Имя: ${nameOf(user)}`,
    `Ник: ${user?.username ? '@' + user.username : 'не указан'}`,
    `support_user_id:${from}`,
    '',
    'Ответьте на ЭТО сообщение — ответ уйдёт человеку в бот.',
  ].join('\n');

  let delivered = 0;
  for (const admin of admins) {
    if (await sendTelegram(admin, head)) continue;
    if (typeof message.message_id === 'number') {
      await copyTelegramMessage(admin, chat, message.message_id);
    }
    delivered++;
  }

  if (!delivered) {
    await sendTelegram(chat, '⚠️ Сообщение не отправлено. Попробуйте ещё раз немного позже.');
    return;
  }

  /* И СРАЗУ ПРОСИМ НОМЕР.
     Переписка в боте жива, пока человек в неё заходит. Закроет — и связи
     с ним нет: Telegram номера боту не отдаёт, ника у человека может не
     быть, а имя «Эже» ничего не ищет. Так и вышло 25 декабря: написала,
     а позвонить некому.

     Просим здесь же, а не потом: отвечать будут не мгновенно, и минута
     сразу после отправки — единственная, когда человек ещё смотрит в
     экран.

     Кнопкой, а не «напишите номер в ответ»: Telegram отдаёт номер из
     учётной записи, человек не ошибётся в цифре, и номер заведомо тот,
     с которого он пишет. */
  await rememberBotText(from, String(message.text ?? message.caption ?? ''), nameOf(user));
  await askTelegramPhone(
    chat,
    '✅ Сообщение отправлено администратору Liberterra. Ответ придёт сюда, в бот.\n\n'
    + 'Оставьте номер — если не дождётесь ответа здесь, вам позвонят.',
    '📱 Отправить мой номер',
  );
}

/**
 * Человек прислал свой номер.
 *
 * Заявка заводится в ту же ленту, куда падают обращения с сайта: там
 * уже есть и список, и «взять в работу», и напоминание о незабранной.
 * Заводить что-то своё значило бы завести второе место, в которое никто
 * не смотрит.
 *
 * ВЛАДЕЛЬЦА НЕ СТАВИМ. Заявка ничья, пока агент не возьмёт её сам, —
 * ровно как заявка с сайта. Приписать её администратору было бы тем же,
 * чем был перенос с house.kg: чужая работа под чужим именем.
 *
 * Направление (снять, купить, сдать) не угадываем: бот его не знает, а
 * заявка без направления в ленте нормальна — агент спросит по телефону.
 */
async function takePhone(message: Message, from: number, chat: number): Promise<void> {
  const contact = message.contact;
  const phone = (contact?.phone_number ?? '').trim();

  /* ЧУЖУЮ КАРТОЧКУ НЕ БЕРЁМ. Пересланный контакт друга — это номер
     человека, который нам ничего не писал и согласия не давал. */
  if (contact?.user_id !== from) {
    await sendTelegramPlain(
      chat,
      'Это чужой контакт. Нажмите кнопку «Отправить мой номер» — она пришлёт ваш.',
    );
    return;
  }

  if (!phone) {
    await sendTelegramPlain(chat, 'Номер не пришёл. Попробуйте ещё раз.');
    return;
  }

  const saved = await takeBotText(from);
  const fromCard = [contact?.first_name, contact?.last_name]
    .filter(Boolean).join(' ').trim();
  const name = saved.name ?? (fromCard || null);

  try {
    await submitRequest({
      phone,
      name: name ?? undefined,
      wishes: saved.text ?? undefined,
      source: 'telegram-бот',
    });
  } catch {
    // Молчать нельзя: человек нажал кнопку и ждёт, что его записали.
    await sendTelegramPlain(
      chat,
      'Номер не записался. Напишите его сюда сообщением — администратор увидит.',
    );
    return;
  }

  await sendTelegramPlain(chat, '✅ Записали. Если не ответим здесь — позвоним.');

  for (const admin of await supportAdminIds()) {
    await sendTelegram(admin, [
      `📱 ${name ?? 'Без имени'} оставил(а) номер: ${phone}`,
      saved.text ? `Обращение: ${saved.text}` : null,
      'Заявка в кабинете: Входящее → Заявки клиентов.',
    ].filter(Boolean).join('\n'));
  }
}

/**
 * Кнопки сводок: агент отметил прочтение или отложил, администратор просит
 * обновить.
 *
 * Возвращает false, если нажата другая кнопка.
 */
async function handleDigestButton(callback: Callback): Promise<boolean> {
  const id = callback.id;
  const from = callback.from?.id;
  const action = digestAction(String(callback.data ?? ''));
  if (!action || !id || typeof from !== 'number') return false;

  const chat = callback.message?.chat?.id;
  const messageId = callback.message?.message_id;
  const { day } = action;

  /** Кнопки под сводкой — по тому, что уже отмечено. */
  const redraw = async (buttons?: ReturnType<typeof digestButtons>) => {
    if (typeof chat !== 'number' || typeof messageId !== 'number') return;
    await editTelegramButtons(chat, messageId,
      buttons ?? digestButtons(day, await digestMarks(from, day) ?? {}));
  };

  try {
    if (action.kind === 'refresh') {
      // Право — по списку получателей: он собран из нынешних администраторов.
      const mine = (await teamDigestMessages(day)).some((m) => m.chat_id === from);
      if (!mine) {
        await answerTelegramCallback(id, 'Сводку по команде видит только администратор');
        return true;
      }
      await refreshTeamDigest(day);
      await answerTelegramCallback(id, 'Обновлено');
      return true;
    }

    if (!await digestMarks(from, day)) {
      await answerTelegramCallback(id, 'Этот Telegram не привязан к кабинету');
      return true;
    }

    if (action.kind === 'back') {
      await answerTelegramCallback(id);
      await redraw();
      return true;
    }

    if (action.kind === 'later' || action.kind === 'other' || action.kind === 'at') {
      const at = action.kind === 'at' ? momentOf(day, action.time) : null;
      // Для меню проверяем только день: время ещё не выбрано.
      const problem = timeProblem(at ?? momentOf(day, '23:59'), day, new Date());
      if (problem) {
        await answerTelegramCallback(id, problem);
        return true;
      }
      if (action.kind === 'later') {
        await answerTelegramCallback(id);
        await redraw(laterButtons(day, new Date()));
      } else if (action.kind === 'other') {
        await answerTelegramCallback(id);
        await redraw();
        if (typeof chat === 'number') await askTelegram(chat, askTime(day), 'например 14:30');
      } else if (at) {
        await remindDigestAt(from, day, at);
        await answerTelegramCallback(id, `Напомню в ${clock(at)}`);
        await redraw();
        await refreshTeamDigest(day);
      }
      return true;
    }

    const read = await markDigestRead(from, day);
    if (!read) return true;
    await answerTelegramCallback(id, read.first
      ? 'Отмечено. Хорошего дня!' : `Уже отмечено в ${clock(read.at)}`);
    if (read.first) {
      await redraw();
      await refreshTeamDigest(day);
    }
  } catch (e) {
    await answerTelegramCallback(id, explain(e));
  }
  return true;
}

/**
 * Агент написал своё время в ответ на вопрос бота.
 *
 * Возвращает false, если это не ответ на тот вопрос. Стоит раньше
 * поддержки: иначе «14:30» ушло бы администратору обращением.
 */
async function takeReminderTime(message: Message, from: number, chat: number): Promise<boolean> {
  const day = askedDay(String(message.reply_to_message?.text ?? ''));
  if (!day) return false;

  if (!await digestMarks(from, day)) {
    await sendTelegram(chat, 'Этот Telegram не привязан к кабинету.');
    return true;
  }

  const now = new Date();
  const at = parseTime(String(message.text ?? ''), day, now);
  const problem = at ? timeProblem(at, day, now) : 'Не понял время.';

  if (!at || problem) {
    // Прошлый день переспрашивать незачем: ответ ничего не изменит.
    if (timeProblem(momentOf(day, '23:59'), day, now)) await sendTelegram(chat, String(problem));
    else await askTelegram(chat, `${problem}\n${askTime(day)}`, 'например 14:30');
    return true;
  }

  await remindDigestAt(from, day, at);
  await sendTelegram(chat, `Хорошо, напомню в ${clock(at)}.`);
  await refreshTeamDigest(day);
  return true;
}

/**
 * Решение админа по новичку.
 *
 * Отвечаем Telegram ВСЕГДА — и при удаче, и при отказе: пока ответа нет,
 * у нажавшего крутятся часики, а потом показывается ошибка, даже если
 * решение прошло.
 *
 * Текст под сообщением переписывается на итог, а кнопки убираются. Иначе
 * второй админ нажмёт по ним снова, не зная, что вопрос закрыт.
 */
async function handleCallback(callback: Callback): Promise<void> {
  const id = callback.id;
  const from = callback.from?.id;
  const chat = callback.message?.chat?.id;
  const messageId = callback.message?.message_id;
  const found = DECISION.exec(String(callback.data ?? ''));

  if (!id) return;

  if (!found || typeof from !== 'number') {
    await answerTelegramCallback(id, 'Кнопка не распознана');
    return;
  }

  const [, decision, agentId] = found;

  try {
    const done = await decideAgent(
      agentId, from, decision === 'approve' ? 'approve' : 'reject',
    );
    await answerTelegramCallback(id, done.decision === 'approve' ? 'Одобрен' : 'Отклонён');

    if (typeof chat === 'number' && typeof messageId === 'number') {
      await editTelegramText(chat, messageId, [
        done.decision === 'approve'
          ? `✅ ${done.name} — одобрен.`
          : `🚫 ${done.name} — отклонён.`,
        `Решил: ${done.by}`,
        // Молчать об этом нельзя: админ уверен, что человеку сообщили.
        done.mail_failed
          ? `⚠️ Письмо об открытии доступа НЕ ушло: ${done.mail_failed}. `
            + 'Человек об одобрении не знает — скажите ему сами.'
          : null,
      ].filter(Boolean).join('\n'));
    }
  } catch (e) {
    // Причина нужна нажавшему: «вопрос уже закрыт» и «вы не админ»
    // означают разное, и общая фраза об этом молчит.
    await answerTelegramCallback(id, explain(e));
  }
}

/**
 * Объект ещё в силе: нажата кнопка под напоминанием.
 *
 * Нажатая кнопка исчезает, остальные остаются — видно, что ещё не
 * отвечено. Оставшиеся берутся из самого сообщения: Telegram присылает
 * его вместе с нажатием, и помнить письмо в базе незачем.
 */
async function handleActualButton(callback: Callback): Promise<boolean> {
  const objectId = actualFrom(String(callback.data ?? ''));
  const from = callback.from?.id;
  if (!objectId || !callback.id || typeof from !== 'number') return false;

  try {
    const address = await confirmFromBot(from, objectId);
    await answerTelegramCallback(callback.id, `Подтверждено: ${address}`);
    const chat = callback.message?.chat?.id;
    const messageId = callback.message?.message_id;
    const rows = callback.message?.reply_markup?.inline_keyboard;
    if (typeof chat === 'number' && typeof messageId === 'number' && rows) {
      const left = rows.flat().filter((b) => b.callback_data && b.callback_data !== callback.data);
      await editTelegramButtons(chat, messageId,
        left.map((b) => [{ text: String(b.text ?? ''), data: String(b.callback_data) }]));
    }
  } catch (e) {
    await answerTelegramCallback(callback.id, explain(e));
  }
  return true;
}

export async function POST(request: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret) {
    return Response.json(
      { error: 'TELEGRAM_WEBHOOK_SECRET не задан — обработчик отключён' },
      { status: 503 },
    );
  }

  const sent = request.headers.get('x-telegram-bot-api-secret-token') ?? '';
  if (!sameSecret(sent, secret)) {
    return Response.json({ error: 'не от Telegram' }, { status: 401 });
  }

  let update: Update;
  try {
    update = await request.json() as Update;
  } catch {
    return Response.json({ ok: true });
  }

  if (update.callback_query) {
    if (!await handleDigestButton(update.callback_query)
      && !await handleActualButton(update.callback_query)) {
      await handleCallback(update.callback_query);
    }
    return Response.json({ ok: true });
  }

  const message = update.message;
  const text = (message?.text ?? '').trim();
  const from = message?.from?.id;
  const chat = message?.chat?.id ?? from;

  if (!message || typeof from !== 'number' || typeof chat !== 'number') {
    return Response.json({ ok: true });
  }

  // В группе бот молчит. Обращение в поддержку — разговор один на один, и
  // пересылать админу всё, что пишут в общем чате, нельзя.
  if (message.chat?.type && message.chat.type !== 'private') {
    return Response.json({ ok: true });
  }

  /* Номер — раньше всего остального: карточка контакта не текст, и в
     поддержку её пересылать нечего. */
  if (message.contact) {
    await takePhone(message, from, chat);
    return Response.json({ ok: true });
  }

  if (text && await takeReminderTime(message, from, chat)) {
    return Response.json({ ok: true });
  }

  const start = /^\/start\s+(\S+)$/.exec(text);

  if (start) {
    try {
      await completeTelegramLink(start[1], from);
      await sendTelegram(chat, 'Готово: напоминания о задачах и показах будут приходить сюда.');
    } catch (e) {
      // Причина отказа человеку нужна: истёкший код и чужой Telegram
      // лечатся по-разному.
      await sendTelegram(chat, explain(e));
    }
    return Response.json({ ok: true });
  }

  // Ответ администратора на обращение. Проверяется раньше поддержки:
  // иначе ответ человеку ушёл бы обратно в поддержку как новое обращение.
  const admins = await supportAdminIds();
  if (admins.includes(from)) {
    if (await answerFromAdmin(message, chat)) return Response.json({ ok: true });
    await sendTelegram(
      chat,
      'Чтобы ответить человеку, ответьте на сообщение с его обращением.',
    );
    return Response.json({ ok: true });
  }

  // Команды в поддержку не уходят: «/start» без кода или чужая команда —
  // это не вопрос администратору, а промах по кнопке.
  if (text.startsWith('/')) {
    await sendTelegram(
      chat,
      'Чтобы привязать Telegram, откройте ссылку из кабинета Liberterra. Или просто напишите сюда — сообщение получит администратор.',
    );
    return Response.json({ ok: true });
  }

  await askSupport(message, from, chat);
  return Response.json({ ok: true });
}
