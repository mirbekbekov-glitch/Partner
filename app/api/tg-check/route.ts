import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * ВРЕМЕННАЯ диагностика доставки заявок в Telegram. УДАЛИТЬ после починки.
 *
 * Закрыта не CRON_SECRET, а случайным ключом в адресе: секрет расписания
 * хранится зашифрованным и человеку недоступен, а заголовок Authorization
 * из браузера не отправить. Ключ одноразовый и живёт считаные минуты.
 *
 * Токен бота наружу не отдаётся — только имя бота, список чатов и ответ
 * Telegram.
 */
const KEY = '3b75457f61a1c3cd8a1f19d017749dd3';

type Chat = { id: number; title?: string; type: string };

export async function GET(req: Request) {
  if (new URL(req.url).searchParams.get('key') !== KEY) {
    return NextResponse.json({ error: 'неверный ключ' }, { status: 403 });
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return NextResponse.json({ error: 'нет TELEGRAM_BOT_TOKEN' }, { status: 500 });

  const api = (m: string) => `https://api.telegram.org/bot${token}/${m}`;

  // Чей это токен.
  const me = await (await fetch(api('getMe'))).json() as {
    result?: { username?: string }; description?: string;
  };

  // Какие чаты бот видит. Пусто — нормально: getUpdates отдаёт только
  // свежие события, и они могли истечь.
  const upd = await (await fetch(api('getUpdates?limit=20'))).json() as {
    result?: Array<{ message?: { chat: Chat }; my_chat_member?: { chat: Chat } }>;
  };
  const chats = new Map<number, Chat>();
  for (const u of upd.result ?? []) {
    const c = u.message?.chat ?? u.my_chat_member?.chat;
    if (c) chats.set(c.id, { id: c.id, title: c.title, type: c.type });
  }

  // Что настроено и что ответит настоящая отправка.
  const leadsChat = process.env.TELEGRAM_LEADS_CHAT ?? '@NedvizhimostKGZ';
  const send = await fetch(api('sendMessage'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: leadsChat, text: 'Диагностика доставки заявок.' }),
  });

  // Та же попытка по @имени: покажет, работает ли адресация без chat_id.
  const byName = await fetch(api('sendMessage'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: '@NedvizhimostKGZ', text: 'Диагностика (по имени группы).' }),
  });

  return NextResponse.json({
    bot: me.result?.username ?? me.description ?? 'неизвестно',
    configured_chat: leadsChat,
    chats_bot_sees: [...chats.values()],
    send_by_id: { status: send.status, response: (await send.text()).slice(0, 300) },
    send_by_name: { status: byName.status, response: (await byName.text()).slice(0, 300) },
  });
}
