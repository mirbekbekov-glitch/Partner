import { takeNewPullers } from '@/lib/db/feed-log';
import { denyCron } from '@/lib/cron-auth';
import { leadsChat, sendTelegram } from '@/lib/telegram-send';

export const dynamic = 'force-dynamic';

/** Имя фида словами — в сообщении людям, а не 'house_kg'. */
const FEED: Record<string, string> = {
  house_kg: 'house.kg (MHouse)',
  yandex: 'Яндекс.Недвижимость',
};

/**
 * Кто-то новый забрал фид. Суточное расписание.
 *
 * ЗАЧЕМ. Пока площадка не заберёт файл, ни одно объявление на неё не
 * попадёт, — и узнать об этом можно было только заглянув в кабинет.
 * Владелец отправил house.kg ссылку и ждёт; ждать, заглядывая, незачем.
 *
 * ПРО ЧТО СООБЩАЕМ. Про смену ИМЕНИ забравшего, а не про каждый заход.
 * Третьего декабря 2026 владелец отправил ссылку на фид в WhatsApp, и
 * мессенджер пошёл по ней строить превью — а ходит он так всякий раз,
 * когда ссылку кому-то переслали. По заходам группа превратилась бы в
 * шум, на фоне которого приход площадки и потерялся бы.
 *
 * ПЛОЩАДКА ЭТО ИЛИ НЕТ — НЕ НАМ РЕШАТЬ. Имя приходит из User-Agent, и
 * назваться можно как угодно. Сообщение называет имя и прямо говорит, что
 * проверить его мы не можем: решает человек. Угадывать по списку «роботов
 * превью» пришлось бы заново на каждый новый мессенджер, а ошибка в такой
 * догадке — это либо молчание о площадке, либо ложное «она пришла».
 *
 * Раз в сутки, как и обход здоровья: обнаружение в пределах суток, одно
 * сообщение вместо девяноста шести.
 */
export async function GET(request: Request) {
  const denied = denyCron(request);
  if (denied) return Response.json({ error: denied }, { status: 401 });

  const fresh = await takeNewPullers();

  // Молчание — это «ничего не изменилось». Ежедневное «проверено, никто
  // не приходил» читать перестали бы к обеду, и сообщение о приходе
  // площадки потерялось бы на его фоне.
  if (fresh.length === 0) return Response.json({ ok: true, told: [] });

  const told: string[] = [];
  const failed: Record<string, string> = {};

  for (const pull of fresh) {
    const body = [
      `📥 За фидом ${FEED[pull.channel] ?? pull.channel} пришёл кто-то новый`,
      '',
      `Назвался: ${pull.agent?.trim() || 'без имени'}`,
      `Когда: ${new Date(pull.at).toLocaleString('ru-RU', {
        dateStyle: 'short', timeStyle: 'short',
      })}`,
      `Заходов всего: ${pull.pulls}`,
      '',
      'Площадка это или нет — проверить нельзя: имя взято из того, чем'
      + ' забравший сам себя назвал. Робот превью в мессенджере выглядит'
      + ' здесь так же, как площадка.',
    ].join('\n');

    const error = await sendTelegram(leadsChat(), body);
    if (error) failed[pull.channel] = error;
    else told.push(pull.channel);
  }

  // Итог целиком и в ответе маршрута: отметку «сообщили» takeNewPullers
  // уже поставил, и если сообщение не ушло, второй раз оно не уйдёт — о
  // заходе должно остаться видно хотя бы здесь.
  return Response.json({ ok: Object.keys(failed).length === 0, told, failed });
}
