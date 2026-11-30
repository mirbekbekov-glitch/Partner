import { denyCron } from '@/lib/cron-auth';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/** Временный маршрут для получения chat_id группы.
 *  Вызвать: GET /api/tg-updates?secret=<CRON_SECRET>
 *  После получения chat_id — удалить этот файл. */
export async function GET(req: Request) {
  const deny = denyCron(req);
  if (deny) return deny;

  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return NextResponse.json({ error: 'нет TELEGRAM_BOT_TOKEN' }, { status: 500 });

  const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates?limit=20`);
  const data = await res.json() as { ok: boolean; result: Array<{
    message?: { chat: { id: number; title?: string; type: string } };
    my_chat_member?: { chat: { id: number; title?: string; type: string } };
  }> };

  if (!data.ok) return NextResponse.json(data, { status: 502 });

  // Вернуть только уникальные chats без чувствительных данных
  const chats = new Map<number, { id: number; title?: string; type: string }>();
  for (const upd of data.result) {
    const chat = upd.message?.chat ?? upd.my_chat_member?.chat;
    if (chat) chats.set(chat.id, { id: chat.id, title: chat.title, type: chat.type });
  }

  return NextResponse.json({ chats: [...chats.values()] });
}
