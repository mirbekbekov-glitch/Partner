import { callRecordingUrl } from '@/lib/db/calls';
import { isDbError } from '@/lib/db/errors';

/**
 * Запись разговора — потоком через нас.
 *
 * Прямая ссылка провайдера клиенту НЕ раскрывается, и это главное, зачем
 * маршрут существует. Ссылка МоиЗвонки открывается без авторизации: у
 * неё нет ни срока, ни проверки входа, поэтому она сама себе пароль.
 * Отданная в разметку кабинета, она уходит дальше простым копированием —
 * и разговор клиента слушает кто угодно, уже без всякой CRM.
 *
 * Права спрашивает слой доступа (`callRecordingUrl`), а не этот файл:
 * здесь нет ни запроса в базу, ни своей проверки сессии. Это тот же
 * инвариант, что и во всём проекте, — запросы живут в `lib/db/*`, и
 * право на запись выводится из права на контакт, которому принадлежит
 * номер звонка.
 *
 * Ответ идёт ПОТОКОМ: `response.body` передаётся как есть, не собираясь
 * в памяти. Запись разговора — это минуты звука, а ответ Worker'а
 * собранный целиком однажды упёрся бы в предел памяти; и слушать можно
 * начинать раньше, чем докачалось.
 */
export const dynamic = 'force-dynamic';

function fail(e: unknown): Response {
  if (isDbError(e)) {
    const status = e.code === 'FORBIDDEN' ? 403 : e.code === 'NOT_FOUND' ? 404 : 400;
    return new Response(e.message, {
      status,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }

  console.error('запись разговора не отдалась', e);
  return new Response('Запись не отдалась', {
    status: 500,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const url = await callRecordingUrl(id);

    // Заголовков авторизации здесь нет намеренно: их у провайдера и не
    // предусмотрено — ссылка открыта. Именно поэтому она и не должна
    // покидать сервер.
    const upstream = await fetch(url);

    // Провайдер не отдал запись — это не «нет права» и не «нет звонка»,
    // поэтому и код другой: отказ пришёл не от нас.
    if (!upstream.ok || !upstream.body) {
      return new Response('Запись у телефонии не открылась', {
        status: 502,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }

    return new Response(upstream.body, {
      headers: {
        // Тип — тот, что назвал провайдер: формат записи выбирает он, и
        // навязывать ему свой значило бы однажды отдать ogg как mp3.
        // mpeg по умолчанию: записи приходят mp3, а браузеру нужно хоть
        // что-то, чтобы включить проигрыватель.
        'content-type': upstream.headers.get('content-type') ?? 'audio/mpeg',
        // Разговор клиента не кэшируется НИГДЕ: ни у посредников (private),
        // ни в самом браузере (no-store). Иначе запись остаётся на чужом
        // диске и после того, как доступ к контакту у агента отобрали.
        'cache-control': 'private, no-store',
      },
    });
  } catch (e) {
    return fail(e);
  }
}
