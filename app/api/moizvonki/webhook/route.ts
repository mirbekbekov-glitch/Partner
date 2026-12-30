import { saveCalls } from '@/lib/db/calls';
import { toCall } from '@/lib/moizvonki';
import { tellClashes } from '@/lib/tell-clashes';

/**
 * Обработчик МоиЗвонки: сюда сервис шлёт событие call.finish.
 *
 * ПОДЛИННОСТЬ. У МоиЗвонки нет ни подписи события, ни ключа в теле:
 * сервис просто стучит по адресу, который ему назвали при подписке.
 * Поэтому секрет лежит в САМОМ адресе — его знает только тот, кто
 * оформлял подписку, — и сравнивается здесь. Это слабее подписи, и
 * слабее осознанно: другого способа сервис не предлагает. Из этого два
 * правила, которые нельзя ослаблять:
 *
 *   1. Секрет не задан — маршрут ОТКЛЮЧЁН, а не открыт. Открытый
 *      обработчик дал бы любому желающему писать нам звонки.
 *   2. Адрес подписки с секретом нигде не показывается в кабинете и не
 *      попадает в журнал: он и есть пароль.
 *
 * ИДЕМПОТЕНТНОСТЬ. Ничего не проверяется на «уже принимали»: защита —
 * уникальный external_id в слое доступа. Повторная доставка того же
 * события дополняет запись, а не создаёт вторую.
 *
 * Ответ 200 на всё, кроме отказа в подлинности. Сервис на другой код
 * повторяет доставку, и ошибка в разборе одного события превратилась бы
 * в поток повторов того же самого.
 */
export const dynamic = 'force-dynamic';

/** Сравнение за постоянное время: по времени ответа секрет не подбирается. */
function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Тело события → объекты звонков.
 *
 * Форму приходится угадывать, и это признаётся прямо: документация
 * moizvonki.ru недоступна из окружения сборки, а вендорский обработчик
 * события закрыт. Поэтому принимаются все формы, которые встречаются у
 * этого сервиса: JSON-объект звонка, объект с вложенным звонком и
 * form-encoded `request_data` с тем же JSON внутри. Неразобранное не
 * выдумывается — событие отмечается как непонятое.
 *
 * Тело пришло из интернета, поэтому разбор ничего не предполагает о
 * форме: проверку полей делает toCall(), и звонок без идентификатора или
 * времени начала он отвергает сам.
 */
function callsFrom(body: unknown): unknown[] {
  if (!body || typeof body !== 'object') return [];

  const o = body as Record<string, unknown>;

  // Сервис мог прислать пачку.
  if (Array.isArray(o.calls)) return o.calls;
  if (Array.isArray(o.results)) return o.results;

  // Или один звонок во вложенном поле.
  for (const key of ['call', 'data', 'event']) {
    const nested = o[key];
    if (nested && typeof nested === 'object' && !Array.isArray(nested)) return [nested];
  }

  // Или сам объект и есть звонок.
  return [o];
}

export async function POST(request: Request) {
  const secret = process.env.MOIZVONKI_WEBHOOK_SECRET;
  if (!secret) {
    return Response.json(
      { error: 'MOIZVONKI_WEBHOOK_SECRET не задан — обработчик отключён' },
      { status: 503 },
    );
  }

  const sent = new URL(request.url).searchParams.get('secret') ?? '';
  if (!sameSecret(sent, secret)) {
    return Response.json({ error: 'не от МоиЗвонки' }, { status: 401 });
  }

  // Тело читается ОДИН раз: Request отдаёт поток, и повторное чтение
  // после text() уже невозможно. Поэтому сначала текст, потом разбор.
  const raw = await request.text();

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    // Не JSON — пробуем form-encoded, как шлёт часть клиентов сервиса.
    const field = new URLSearchParams(raw).get('request_data');
    if (!field) return Response.json({ saved: 0, reason: 'тело не разобрано' });
    try {
      body = JSON.parse(field);
    } catch {
      return Response.json({ saved: 0, reason: 'request_data не разобран' });
    }
  }

  const calls = callsFrom(body)
    .map((c) => toCall(c))
    .filter((c): c is NonNullable<typeof c> => c !== null);

  if (calls.length === 0) {
    // Событие без пригодного звонка — не ошибка доставки, а нечего
    // записывать. Отвечаем 200, иначе сервис будет повторять вечно.
    return Response.json({ saved: 0, reason: 'в событии нет звонка с идентификатором и временем' });
  }

  try {
    const { received, created } = await saveCalls(calls);
    // Клиент коллеги позвонил сюда — обоим скажем сразу, пока звонок свежий.
    await tellClashes();
    return Response.json({ saved: received, created });
  } catch (e) {
    // Запись не удалась — здесь повтор как раз УМЕСТЕН: событие не
    // потеряно, сервис принесёт его снова. Но и добор по расписанию
    // подберёт этот звонок, так что бесконечного повтора не будет.
    return Response.json(
      { error: e instanceof Error ? e.message : 'не удалось записать звонок' },
      { status: 500 },
    );
  }
}
