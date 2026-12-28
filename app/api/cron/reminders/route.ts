import {
  claimNotifications, enqueueDueReminders, markNotification,
} from '@/lib/db/notifications';
import { idleRequests, markRequestNudged } from '@/lib/db/requests';
import { markMention, pendingMentions } from '@/lib/db/mentions';
import {
  actualityLetters, hideUnconfirmed, markActualityNudged, staleObjects,
} from '@/lib/db/actuality';
import { sweepAbandonedApplications } from '@/lib/db/moderation';
import { sweepExpired } from '@/lib/db/session';
import { expireMandates } from '@/lib/db/mandates';
import { trackRequirements } from '@/lib/db/track';
import { denyCron } from '@/lib/cron-auth';
// Общая отправка: второй маршрут с расписанием использует её же.
import { sendTelegram, sendTelegramButtons } from '@/lib/telegram-send';

export const dynamic = 'force-dynamic';

/**
 * Рассылка напоминаний о задачах. Вызывается по расписанию.
 *
 * Решение о том, что и кому напомнить, принимает слой доступа
 * (lib/db/notifications.ts), здесь только доставка. Разделение не
 * формальное: решение проверяемо тестами, доставка — нет.
 *
 * Маршрут ходит в базу БЕЗ сессии агента, то есть мимо проверок прав,
 * поэтому он закрыт секретом. Если секрет не задан — маршрут отказывает,
 * а не открывается: незаданный секрет это не «проверка выключена», это
 * ошибка настройки.
 *
 * Здесь же делается остальная работа по расписанию: гашение просроченных
 * мандатов и уборка протухших сессий и ссылок входа. Одно расписание на
 * всё — потому что все три задачи идемпотентны и дешёвы, а отдельное
 * расписание на каждую пришлось бы заводить и помнить.
 */

export async function GET(request: Request) {
  const denied = denyCron(request);
  if (denied) {
    return Response.json({ error: denied }, { status: 401 });
  }

  // Истёкшие мандаты. Инвариант 1 держится датой, а дата сама себя не
  // проверяет: без этого вызова объект остаётся в каталоге с просроченным
  // договором.
  let expired = 0;
  try {
    expired = await expireMandates();
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'ошибка гашения договоров' },
      { status: 500 },
    );
  }

  // Уборка протухшего. Просроченные строки и так не пускают — проверка по
  // сроку стоит в запросе, — но без уборки таблицы растут вечно.
  const swept = await sweepExpired().catch(() => ({ sessions: 0, tokens: 0 }));
  const reasonsEarly: Record<string, number> = {};
  let trackError: string | null = null;

  // Отслеживание заявок: новый подходящий объект становится задачей. Это
  // ДО постановки напоминаний в очередь — тогда заведённая сейчас задача
  // уйдёт в бот тем же прогоном, а не завтрашним. Отслеживание не роняет
  // рассылку: не сработало — агент всё равно получит старые напоминания.
  let tracked = { requirements: 0, tasks: 0 };
  try {
    tracked = await trackRequirements();
  } catch (e) {
    reasonsEarly['отслеживание сорвалось'] = 1;
    trackError = e instanceof Error ? e.message : String(e);
  }

  // 1. Решаем, о чём напоминать. Идемпотентно: повторный вызов расписания
  //    дубликатов не создаёт.
  let queued = 0;
  try {
    queued = await enqueueDueReminders();
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'ошибка постановки в очередь' },
      { status: 500 },
    );
  }

  // 2. Забираем пачку. Статус «в отправке» ставится при выдаче, поэтому
  //    одновременный второй вызов те же записи не возьмёт.
  let rows: Array<{
    id: string; channel: string | null; body: string; telegram_id: number | null;
  }> = [];
  try {
    rows = await claimNotifications(50);
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'ошибка выдачи' },
      { status: 500 },
    );
  }

  let sent = 0;
  let failed = 0;
  const reasons: Record<string, number> = { ...reasonsEarly };

  for (const row of rows) {
    let error: string | null;

    if (row.channel === 'telegram' && row.telegram_id) {
      error = await sendTelegram(row.telegram_id, row.body);
    } else {
      error = 'канал доставки не определён';
    }

    if (error) {
      failed++;
      reasons[error] = (reasons[error] ?? 0) + 1;
    } else {
      sent++;
    }

    // Отчитываемся по каждой записи отдельно: падение на середине не теряет
    // уже отправленное и не отправляет повторно.
    await markNotification(row.id, error === null, error);
  }

  /* Отметки коллег, которые не ушли сразу. Обычно их нет: отметка
     отправляется в том же запросе, где её поставили. Сюда попадает то,
     на чём Telegram ответил ошибкой, — и попадает не навсегда: после
     трёх попыток строка замолкает, чтобы не долбить сломанный адрес
     вечно. */
  let mentioned = 0;
  let mentionFailed = 0;
  try {
    for (const m of await pendingMentions(50)) {
      const error = await sendTelegram(m.telegram_id, m.body);
      await markMention(m.activity_id, m.agent_id, error === null, error);
      if (error) {
        mentionFailed++;
        reasons[error] = (reasons[error] ?? 0) + 1;
      } else {
        mentioned++;
      }
    }
  } catch (e) {
    reasons[e instanceof Error ? e.message : 'отметки не разосланы'] =
      (reasons['отметки не разосланы'] ?? 0) + 1;
  }

  // Застоявшиеся заявки. Своей очереди у них нет — она жёстко привязана к
  // активностям, — но доставка общая: тот же sendTelegram, что и выше.
  // Второй копии отправки здесь не появилось, и появляться ей незачем.
  let nudged = 0;
  let nudgeFailed = 0;

  try {
    for (const nudge of await idleRequests()) {
      const error = await sendTelegram(nudge.telegram_id, nudge.body);
      if (error) {
        nudgeFailed++;
        reasons[error] = (reasons[error] ?? 0) + 1;
        // Отметку НЕ ставим: неудачная отправка не должна закрывать
        // заявку от следующего прогона.
        continue;
      }
      await markRequestNudged(nudge.request_id);
      nudged++;
    }
  } catch (e) {
    reasons[e instanceof Error ? e.message : 'заявки не проверены'] =
      (reasons['заявки не проверены'] ?? 0) + 1;
  }

  // Брошенные заявки: человек вошёл, увидел анкету и не вернулся. Это не
  // очередь на рассмотрение — админ их не видел ни разу, извещение по
  // незаполненной анкете не уходит. Суточное расписание здесь потому, что
  // спешить некуда: порог — месяц.
  let abandoned = 0;
  try {
    abandoned = await sweepAbandonedApplications();
  } catch (e) {
    reasons[e instanceof Error ? e.message : 'брошенные заявки не убраны'] =
      (reasons['брошенные заявки не убраны'] ?? 0) + 1;
  }

  // Актуальность объявлений. Порядок здесь несущий: сперва СНЯТИЕ, потом
  // напоминания. Объект, доживший до снятия, уходит с витрины и в выборку
  // напоминаний уже не попадает — иначе агент получил бы в один прогон и
  // «подтвердите», и «снято».
  let hidden = 0;
  let aged = 0;
  let agedFailed = 0;

  try {
    // Снятие уже произошло и не зависит от доставки: сообщение —
    // извещение, а не часть действия. Поэтому его неудача ничего не
    // откатывает и попадает только в причины. Одно на агента.
    const gone = await hideUnconfirmed();
    hidden = gone.length;
    const lost = new Map<number, string[]>();
    for (const g of gone) {
      if (g.telegram_id) lost.set(g.telegram_id, [...(lost.get(g.telegram_id) ?? []), g.address]);
    }
    for (const [telegramId, addresses] of lost) {
      const error = await sendTelegram(telegramId, [
        'Снято с сайта:',
        ...addresses.slice(0, 30).map((a) => `• ${a}`),
        '',
        'Неделю после напоминания не было подтверждения. '
        + 'Объявления остались в кабинете: подтвердите и опубликуйте заново.',
      ].join('\n'));
      if (error) reasons[error] = (reasons[error] ?? 0) + 1;
    }
  } catch (e) {
    reasons[e instanceof Error ? e.message : 'снятие неподтверждённых сорвалось'] =
      (reasons['снятие неподтверждённых сорвалось'] ?? 0) + 1;
  }

  try {
    for (const letter of actualityLetters(await staleObjects())) {
      const error = await sendTelegramButtons(letter.telegram_id, letter.body, letter.buttons);
      if (error) {
        agedFailed += letter.object_ids.length;
        reasons[error] = (reasons[error] ?? 0) + 1;
        // Отметку НЕ ставим: без доставленного напоминания объект не
        // должен попасть под снятие — оно считается именно от отметки.
        continue;
      }
      for (const id of letter.object_ids) await markActualityNudged(id);
      aged += letter.object_ids.length;
    }
  } catch (e) {
    reasons[e instanceof Error ? e.message : 'актуальность не проверена'] =
      (reasons['актуальность не проверена'] ?? 0) + 1;
  }

  return Response.json({
    expired_mandates: expired,
    swept,
    tracked,
    track_error: trackError,
    queued,
    claimed: rows.length,
    sent,
    failed,
    nudged,
    nudge_failed: nudgeFailed,
    mentions_sent: mentioned,
    mentions_failed: mentionFailed,
    abandoned_applications: abandoned,
    hidden_unconfirmed: hidden,
    actuality_nudged: aged,
    actuality_failed: agedFailed,
    reasons,
  });
}
