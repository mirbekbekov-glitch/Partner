import 'server-only';
import { requireAdmin } from './session';
import { Invalid } from './errors';
import { siteUrl } from '../site';

/**
 * Обработчик бота: куда он нацелен и как его перенацелить.
 *
 * Зачем это на сайте, а не командой из терминала. Перенацелить обработчик
 * может только тот, кто знает ОБА секрета — токен бота и
 * TELEGRAM_WEBHOOK_SECRET. Второй лежит в Cloudflare зашифрованным и
 * обратно не читается никем, включая владельца: платформа отдаёт только
 * имена секретов. Значит снаружи команду не собрать в принципе, а
 * единственный, у кого на руках оба значения, — сам Worker.
 *
 * Поэтому перевод живёт здесь. Секреты наружу не выходят: страница
 * получает только имя бота и адрес обработчика, а это и так видно в
 * Telegram.
 *
 * Повод был прямой: площадка держала двух ботов, и обработчик остался на
 * прежнем, когда всё остальное переехало.
 */

/** Путь обработчика. Один на обе стороны: и показ, и установку. */
const HOOK_PATH = '/api/telegram/webhook';

type Answer = { ok: boolean; result?: unknown; description?: string };

/**
 * Запрос к Telegram.
 *
 * Токен уходит в адрес — так устроен их интерфейс, выбора нет. Поэтому
 * текст ошибки наружу отдаётся как есть ТОЛЬКО из поля description:
 * адрес с токеном в сообщение не попадает никогда.
 */
async function ask(method: string, body?: unknown): Promise<Answer> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Invalid('TELEGRAM_BOT_TOKEN не задан на Worker.');

  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });

  return await res.json() as Answer;
}

export type HookStatus = {
  /** Имя бота, которому принадлежит токен. Не секрет: видно в любом чате. */
  bot: string | null;
  /** Куда Telegram сейчас шлёт обновления. Пусто — обработчик не назначен. */
  url: string | null;
  /** Сюда же, на этот сайт? */
  here: boolean;
  /** Необработанных обновлений в очереди. */
  pending: number | null;
  /** Последняя жалоба Telegram на доставку, если была. */
  lastError: string | null;
  /** Задан ли секрет: без него маршрут отвечает 503 и тела не читает. */
  secretSet: boolean;
  /**
   * Доходят ли до нас нажатия на кнопки.
   *
   * Отдельным полем, потому что отказ здесь тихий: обработчик нацелен
   * сюда, сообщения идут, а нажатия Telegram просто не присылает — и
   * понять это можно, только нажав. Решения админа по новичкам приходят
   * именно нажатием, так что без этого кнопки под извещением немые.
   */
  buttons: boolean;
};

/**
 * Что сейчас с обработчиком. Только чтение, БЕЗ проверки прав.
 *
 * Отдельно от hookStatus потому, что спрашивают это двое: страница
 * админа, у которой есть сессия, и расписание, у которого сессии нет
 * вовсе. Второй вызов тот же самый, и копия его здесь означала бы, что
 * однажды страница и тревога начнут говорить разное об одном и том же.
 *
 * Снаружи не вызывать: ворота стоят у hookStatus, а маршруты расписания
 * закрыты своим секретом.
 */
export async function readHook(): Promise<HookStatus> {
  const me = await ask('getMe');
  const info = await ask('getWebhookInfo');

  const bot = me.ok && me.result && typeof me.result === 'object'
    ? (me.result as { username?: string }).username ?? null
    : null;

  const r = (info.ok && info.result && typeof info.result === 'object'
    ? info.result
    : {}) as {
      url?: string; pending_update_count?: number; last_error_message?: string;
      allowed_updates?: string[];
    };

  const url = r.url || null;

  return {
    bot,
    url,
    here: url === siteUrl(HOOK_PATH),
    pending: typeof r.pending_update_count === 'number' ? r.pending_update_count : null,
    lastError: r.last_error_message || null,
    secretSet: Boolean(process.env.TELEGRAM_WEBHOOK_SECRET),
    // Поля нет — значит, у Telegram набор по умолчанию, а в него нажатия
    // входят. Пустого списка Telegram не возвращает вовсе.
    buttons: !Array.isArray(r.allowed_updates)
      || r.allowed_updates.includes('callback_query'),
  };
}

/** То же, но для страницы админа: за воротами. */
export async function hookStatus(): Promise<HookStatus> {
  await requireAdmin();
  return readHook();
}

/**
 * Перенацелить обработчик на этот сайт.
 *
 * Без секрета не делаем ВООБЩЕ: маршрут обработчика без него отвечает 503
 * и тела не читает, так что назначение привело бы к молчаливо
 * неработающей привязке — а Telegram при этом считал бы, что доставляет
 * исправно, и копил бы ошибки в очереди.
 */
export async function pointHookHere(): Promise<HookStatus> {
  await requireAdmin();

  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret) {
    throw new Invalid(
      'TELEGRAM_WEBHOOK_SECRET не задан на Worker — обработчик без него всё равно отвечает отказом.',
    );
  }

  const done = await ask('setWebhook', {
    url: siteUrl(HOOK_PATH),
    secret_token: secret,
    // Прежняя очередь принадлежит прежнему боту: его обновления этому
    // обработчику не нужны и разбирать их нечем.
    drop_pending_updates: true,
    // Сообщения и нажатия на кнопки. Второе — не про удобство: решение
    // админа по новичку приходит именно нажатием, и без этой строки
    // кнопки под извещением нарисуются, но будут молчать. Отказ тихий:
    // Telegram просто не присылает обновление, в журнале пусто.
    allowed_updates: ['message', 'callback_query'],
  });

  if (!done.ok) {
    throw new Invalid(`Telegram отказал: ${done.description ?? 'без объяснения'}`);
  }

  return await hookStatus();
}
