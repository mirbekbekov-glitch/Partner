import { claimClashes, findClashes, markClash } from './db/clashes';
import { sendTelegram } from './telegram-send';

/**
 * Найти клиентов, которые звонят двум агентам, и сказать обоим.
 *
 * Не бросает: зовут сразу после записи звонка, а звонок важнее
 * уведомления о нём. Несостоявшееся доберёт расписание.
 */
export async function tellClashes(): Promise<number> {
  let sent = 0;
  try {
    await findClashes();
    for (const c of await claimClashes()) {
      const error = await sendTelegram(c.telegram_id, c.text);
      await markClash(c.id, error);
      if (error) console.error('общий клиент: не доставлено', error);
      else sent++;
    }
  } catch (e) {
    console.error('общий клиент', e);
  }
  return sent;
}
