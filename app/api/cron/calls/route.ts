import { denyCron } from '@/lib/cron-auth';
import { lastCallAt, saveCalls } from '@/lib/db/calls';
import { configShape, fetchCalls, moizvonkiConfig } from '@/lib/moizvonki';

export const dynamic = 'force-dynamic';

/**
 * Добор звонков из МоиЗвонки. Частое расписание, каждые 15 минут.
 *
 * Это СТРАХОВКА, а не основной путь: обычно звонок приносит вебхук
 * call.finish сразу после разговора. Добор нужен ровно потому, что
 * вебхук — доставка без гарантий: сервис мог не дозвониться до нас,
 * выкладка могла совпасть с событием, секрет могли сменить. Без добора
 * такой звонок не появился бы в CRM никогда, и узнать об этом было бы
 * неоткуда.
 *
 * ОКНО С ПЕРЕХЛЁСТОМ. Читается не «всё после последнего звонка», а
 * последние несколько часов целиком. Причин две, и обе не умозрительные:
 *
 *   1. Ссылка на запись разговора появляется у звонка ПОЗЖЕ самого
 *      звонка. Прочитав его один раз, мы запомнили бы запись без ссылки
 *      навсегда.
 *   2. Звонок, начавшийся до прошлого прогона и закончившийся после,
 *      попал бы в щель между окнами.
 *
 * Перечитывать безопасно: запись идёт через уникальный external_id, и
 * повторный звонок дополняет строку, а не создаёт вторую.
 */

/** Перехлёст окна. Три часа с запасом покрывают задержку записи разговора. */
const OVERLAP_MS = 3 * 60 * 60 * 1000;

/**
 * Насколько глубоко читать, когда звонков в базе ещё нет.
 *
 * Семь суток, а не «всё»: первый прогон на пустой базе иначе попытался
 * бы втянуть всю историю аккаунта внутрь одного расписания. Историю
 * глубже можно добрать руками, дёрнув маршрут с параметром `days`.
 */
const COLD_START_DAYS = 7;

export async function GET(request: Request) {
  const denied = denyCron(request);
  if (denied) return Response.json({ error: denied }, { status: 401 });

  const settings = moizvonkiConfig();
  if ('error' in settings) {
    // Не настроено — это не поломка расписания. Остальные его дела
    // должны идти дальше, поэтому 200 с внятной причиной.
    return Response.json({ skipped: settings.error });
  }

  // Ручной добор истории: /api/cron/calls?days=90. Ограничен сверху,
  // чтобы случайная опечатка в адресе не превратилась в попытку втянуть
  // десять лет за один прогон.
  const asked = Number(new URL(request.url).searchParams.get('days'));
  const days = Number.isFinite(asked) && asked > 0 ? Math.min(asked, 365) : null;

  const last = await lastCallAt();
  const from = days
    ? Date.now() - days * 24 * 60 * 60 * 1000
    : last
      ? Date.parse(last) - OVERLAP_MS
      : Date.now() - COLD_START_DAYS * 24 * 60 * 60 * 1000;

  // Верхняя граница с запасом вперёд: часы сервиса и наши могут
  // разойтись на минуты, и звонок «из будущего» не должен выпасть.
  const to = Date.now() + 5 * 60 * 1000;

  try {
    const { calls, skipped, truncated } = await fetchCalls(
      settings.config,
      Math.floor(from / 1000),
      Math.floor(to / 1000),
    );

    const { received, created } = await saveCalls(calls);

    return Response.json({
      from: new Date(from).toISOString(),
      received,
      created,
      // Звонки, которые сервис отдал, но записать было нечего: без
      // идентификатора, времени начала или номера. Молчать о них нельзя —
      // иначе потеря выглядит как их отсутствие.
      skipped,
      // Страниц оказалось больше, чем прогон берёт за раз. Следующий
      // продолжит с того же окна, но если это повторяется — историю
      // надо добрать руками с параметром `days`.
      truncated,
    });
  } catch (e) {
    const error = e instanceof Error ? e.message : 'не удалось забрать звонки';

    // Отказ по правам — единственный случай, когда одного текста ошибки
    // мало: сервис говорит «не те данные», но не говорит, какие именно.
    // Поэтому рядом кладём вид настроек (см. configShape) — без ключа,
    // но с тем, по чему видно обрезку, лишний знак и чужую почту.
    const hint = /autho|403/i.test(error) ? { настройки: configShape(settings.config) } : {};

    return Response.json({ error, ...hint }, { status: 502 });
  }
}
