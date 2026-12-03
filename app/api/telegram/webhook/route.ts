import { completeTelegramLink } from '@/lib/db/telegram';
import { supportAdminIds } from '@/lib/db/support';
import { explain } from '@/lib/db/report';
import { decideAgent } from '@/lib/db/moderation';
import {
  answerTelegramCallback, copyTelegramMessage, editTelegramText, sendTelegram,
} from '@/lib/telegram-send';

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

type Message = {
  message_id?: number;
  text?: string;
  caption?: string;
  from?: Sender;
  chat?: { id?: number; type?: string };
  reply_to_message?: { text?: string; caption?: string };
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
  message?: { message_id?: number; chat?: { id?: number } };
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

  await sendTelegram(
    chat,
    delivered
      ? '✅ Сообщение отправлено администратору Liberterra. Ответ придёт сюда, в бот.'
      : '⚠️ Сообщение не отправлено. Попробуйте ещё раз немного позже.',
  );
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
    await handleCallback(update.callback_query);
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
