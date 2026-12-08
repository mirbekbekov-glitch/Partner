import { denyCron } from '@/lib/cron-auth';
import {
  callsToTranscribe, firstCallAt, lastCallAt, oldestWithoutRaw, saveCalls, saveTranscript,
} from '@/lib/db/calls';
import { transcribeRecording } from '@/lib/ai/transcribe';
import { configShape, fetchCalls, moizvonkiConfig, type MoizvonkiConfig } from '@/lib/moizvonki';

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

/**
 * Докуда добирать историю назад и каким шагом.
 *
 * Телефония подключена позже, чем начались разговоры: у сделки в
 * Битриксе звонок от 1 октября с записью есть, а у нас его нет. Своей
 * историей МоиЗвонки делятся по тому же запросу, что и свежими
 * звонками, поэтому догонять её отдельным ключом не нужно.
 *
 * Шагом по неделе и по одному окну за прогон, а не всё сразу: разом это
 * тысячи звонков, не укладывающиеся ни в одно расписание. За сутки
 * прогонов хватает, чтобы дойти до полугода, и это происходит само —
 * без ручного запуска с ключом.
 */
const HISTORY_DAYS = 180;

/**
 * Сколько записей расшифровывать за прогон.
 *
 * Пять, а не все: расшифровка идёт в модель и занимает секунды на
 * разговор, а у расписания есть предел. Пять каждые четверть часа —
 * это около пятисот в сутки, больше, чем агентство наговаривает.
 * Накопившаяся история разойдётся за день-два сама.
 */
const TRANSCRIBE_PER_RUN = 5;

/**
 * С какого момента расшифровывать.
 *
 * Только новые разговоры. Старые уже отслушаны — кто хотел узнать, о чём
 * они, узнал это тогда же; расшифровывать их значит платить за ответ на
 * вопрос, которого никто не задаёт. А история у нас набирается назад до
 * полугода, и без этой границы прогон потратил бы недели на записи,
 * которые никто не откроет.
 *
 * Дата, а не «с момента выкладки»: выкладка бывает каждый день, и
 * вчерашний разговор от этого не становится старым. Сдвинуть границу
 * назад — правка одной строки, и тогда прогон сам доберёт, что за ней.
 */
const TRANSCRIBE_SINCE = '2026-12-08T00:00:00.000Z';
const HISTORY_STEP_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Какое окно перечитать следующим. Два дела по очереди, по одному окну
 * за прогон:
 *
 *   1. Сначала СТАРЫЕ ЗАПИСИ БЕЗ присланного направления — звонки,
 *      записанные до 8 декабря. Пока их не перечитать, направление у
 *      них так и останется неизвестным: из базы его не вывести.
 *   2. Потом вглубь истории, неделя за неделей, до HISTORY_DAYS.
 *
 * null — когда оба дела закончены.
 */
async function nextWindow(): Promise<{ from: number; to: number } | null> {
  const gap = await oldestWithoutRaw();
  if (gap) {
    const at = Date.parse(gap);
    if (Number.isFinite(at)) return { from: at - 60 * 60 * 1000, to: at + 24 * 60 * 60 * 1000 };
  }

  const first = await firstCallAt();
  if (!first) return null;

  const floor = Date.now() - HISTORY_DAYS * 24 * 60 * 60 * 1000;
  const to = Date.parse(first);
  if (!Number.isFinite(to) || to <= floor) return null;

  return { from: Math.max(floor, to - HISTORY_STEP_MS), to };
}

/**
 * Один шаг добора — окно, которое выбрал nextWindow. Возвращает null,
 * когда добирать больше нечего.
 *
 * Ошибку шага наружу не выпускаем: добор истории — дело не срочное, а
 * свежие звонки к этому времени уже записаны, и ронять из-за истории
 * весь прогон значит терять их.
 */
async function backfill(config: MoizvonkiConfig) {
  const window = await nextWindow();
  if (!window) return null;
  const { from, to } = window;

  try {
    const { calls, skipped } = await fetchCalls(
      config,
      Math.floor(from / 1000),
      Math.floor(to / 1000),
    );
    const { created } = await saveCalls(calls);
    return { from: new Date(from).toISOString(), to: new Date(to).toISOString(), created, skipped };
  } catch (e) {
    return { from: new Date(from).toISOString(), error: e instanceof Error ? e.message : 'не вышло' };
  }
}

/**
 * Расшифровка нескольких записей за прогон.
 *
 * Здесь же, а не отдельным расписанием: расшифровывать нечего, пока
 * звонок не записан, и два расписания вокруг одной таблицы разошлись бы
 * во времени без всякой пользы.
 *
 * Неудача одной записи не трогает остальные и не роняет прогон: причина
 * ложится в строку звонка, и больше эту запись не берут.
 */
async function transcribe() {
  const pending = await callsToTranscribe(TRANSCRIBE_PER_RUN, TRANSCRIBE_SINCE);
  if (pending.length === 0) return null;

  let сделано = 0;
  let отказов = 0;

  for (const call of pending) {
    const result = await transcribeRecording(call.url);
    await saveTranscript(call.id, result);
    if ('text' in result) сделано++;
    else отказов++;
  }

  return { сделано, отказов };
}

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
    const { calls, skipped, truncated, unknownDirections } = await fetchCalls(
      settings.config,
      Math.floor(from / 1000),
      Math.floor(to / 1000),
    );

    const { received, created } = await saveCalls(calls);
    const history = days ? null : await backfill(settings.config);
    const transcribed = days ? null : await transcribe();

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
      // Непонятые значения направления — только когда они есть. Пока
      // строка пуста, её не видно; появилась — значит, у сервиса есть
      // значение, которого мы не знаем, и видно, какое именно.
      ...(Object.keys(unknownDirections).length ? { направления: unknownDirections } : {}),
      // Шаг добора истории — пока она не добрана до конца. Когда дошли
      // до края, строки нет: о законченном деле писать нечего.
      ...(history ? { история: history } : {}),
      // Расшифровки — пока есть что расшифровывать.
      ...(transcribed ? { расшифровки: transcribed } : {}),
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
