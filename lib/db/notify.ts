import 'server-only';
import { batch } from './sql';
import { auditStmt } from './audit';
import { requireAdmin } from './session';
import { Conflict, Invalid } from './errors';
import { leadsChat, sendTelegram } from '../telegram-send';

/** Телеграм режет сообщение на 4096 символах. Свой предел ниже: столько
    в объявлении и не пишут, а в журнале оно лежит целиком. */
const MAX_CHARS = 2000;

/**
 * Ручное сообщение от бота в группу агентства.
 *
 * requireAdmin() стоит первой строкой, и это единственная защита: страница
 * прячет ссылку от обычного агента, но адрес набирается руками, а серверное
 * действие вызывается и вовсе мимо страницы. Доступ только админу, потому
 * что отправку видят сразу все, кто в группе, и отменить её нельзя.
 *
 * В журнал идёт и кто отправил, и что именно: у неотменяемого действия
 * должен оставаться след. Запись ПОСЛЕ удачной доставки — журнал отвечает
 * на «что в группе увидели», а не на «что пытались послать».
 */
export async function sendGroupMessage(text: string): Promise<void> {
  const admin = await requireAdmin();

  const body = text.trim();
  if (!body) throw new Invalid('Впишите текст сообщения.');
  if (body.length > MAX_CHARS) {
    throw new Invalid(`Сообщение длиннее ${MAX_CHARS} символов — сократите.`);
  }

  // Причину неудачи показываем админу как есть: «токен не задан» и
  // «Telegram ответил 400» лечатся по-разному, а общая фраза об этом
  // молчит. Conflict, а не Error: слой отчётов пропускает наружу текст
  // своих ошибок, а неизвестную подменяет общей фразой.
  const failure = await sendTelegram(leadsChat(), body);
  if (failure) throw new Conflict(`Сообщение не ушло. ${failure}`);

  await batch([
    auditStmt('telegram_group', leadsChat(), 'insert', admin.id, { text: body }),
  ]);
}
