import { denyCron } from '@/lib/cron-auth';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/** Временная диагностика Telegram. Вызвать: GET /api/tg-check?secret=<CRON_SECRET>
 *  Удалить после починки. */
export async function GET(req: Request) {
  const deny = denyCron(req);
  if (deny) return deny;

  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return NextResponse.json({ error: 'нет TELEGRAM_BOT_TOKEN' }, { status: 500 });

  const api = (m: string) => `https://api.telegram.org/bot${token}/${m}`;

  // 1. Чей это токен.
  const me = await (await fetch(api('getMe'))).json() as {
    ok: boolean; result?: { username?: string }; description?: string;
  };

  // 2. Какие чаты бот видит.
  const upd = await (await fetch(api('getUpdates?limit=20'))).json() as {
    ok: boolean;
    result?: Array<{ message?: { chat: Chat }; my_chat_member?: { chat: Chat } }>;
  };
  type Chat = { id: number; title?: string; type: string };
  const chats = new Map<number, Chat>();
  for (const u of upd.result ?? []) {
    const c = u.message?.chat ?? u.my_chat_member?.chat;
    if (c) chats.set(c.id, { id: c.id, title: c.title, type: c.type });
  }

  // 3. Что настроено и что ответит реальная отправка.
  const leadsChat = process.env.TELEGRAM_LEADS_CHAT ?? '@NedvizhimostKGZ';
  const send = await fetch(api('sendMessage'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: leadsChat, text: 'Диагностика доставки заявок.' }),
  });

  return NextResponse.json({
    bot: me.result?.username ?? me.description ?? 'неизвестно',
    configured_chat: leadsChat,
    chats_bot_sees: [...chats.values()],
    send_status: send.status,
    send_response: (await send.text()).slice(0, 300),
  });
}
