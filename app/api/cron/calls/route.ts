import { denyCron } from '@/lib/cron-auth';
import {
  callsToTranscribe, firstCallAt, lastCallAt, oldestWithoutRaw, saveCalls, saveTranscript,
  transcribeLeft,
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
 * Сколько времени прогон тратит на расшифровку и сколько записей берёт.
 *
 * РАНЬШЕ БЫЛО «пять за прогон» и только записи с 8 декабря. Теперь
 * расшифровывается вся история — тридцать три тысячи записей, тысяча
 * часов разговоров. По пять за четверть часа это заняло бы два месяца.
 *
 * Поэтому не счёт, а БЮДЖЕТ ВРЕМЕНИ. Сколько записей успеется, зависит
 * от их длины: минутный разговор модель разбирает за секунды, получасовой
 * — дольше. Фиксированное число пришлось бы ставить по самой длинной
 * записи, то есть почти всегда простаивать.
 *
 * Двадцать секунд — с запасом под предел Worker'а: у прогона есть и
 * другие дела, и упереться в предел на расшифровке значит не доделать
 * их. Потолок в сорок записей — страховка от обратного случая: если
 * записи окажутся совсем короткими, прогон не превратится в сотню
 * обращений к модели за один раз.
 */
const TRANSCRIBE_BUDGET_MS = 20_000;
const TRANSCRIBE_MAX_PER_RUN = 40;

/**
 * Сколько записей разбирать разом.
 *
 * Расшифровка — это ожидание: скачать запись, дождаться модель. Пока
 * ждём одну, можно ждать ещё две. Больше трёх не берём: каждая держит
 * в памяти свою запись целиком, а предел памяти Worker'а общий.
 */
const TRANSCRIBE_AT_ONCE = 3;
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
  const pending = await callsToTranscribe(TRANSCRIBE_MAX_PER_RUN);
  if (pending.length === 0) return null;

  const начало = Date.now();
  let сделано = 0;
  let отказов = 0;

  // Порциями по три, и после каждой проверяем время. Проверка между
  // порциями, а не внутри: начатую запись доводим до конца, иначе она
  // останется без текста и без причины и попадётся снова следующему
  // прогону — заплатим дважды за одно и то же.
  for (let i = 0; i < pending.length; i += TRANSCRIBE_AT_ONCE) {
    if (Date.now() - начало > TRANSCRIBE_BUDGET_MS) break;

    const порция = pending.slice(i, i + TRANSCRIBE_AT_ONCE);
    const итоги = await Promise.all(порция.map(async (call) => {
      const result = await transcribeRecording(call.url);
      await saveTranscript(call.id, result);
      return result;
    }));

    for (const result of итоги) {
      if ('text' in result) сделано++;
      else отказов++;
    }
  }

  return { сделано, отказов, осталось: await transcribeLeft() };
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
