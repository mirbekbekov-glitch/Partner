import { NextResponse } from 'next/server';
import { callRecording } from '@/lib/db/calls';
import { archivedRecording } from '@/lib/db/call-archive';
import { Forbidden, NotFound } from '@/lib/db/errors';
import { explain } from '@/lib/db/report';

/**
 * Запись разговора: отдаётся потоком через нас.
 *
 * ЗАЧЕМ МАРШРУТ, а не ссылка на провайдера в карточке. Ссылка МоиЗвонки на
 * запись открывается БЕЗ авторизации — значит она работает как пароль: кто
 * её получил, слушает разговор клиента бессрочно и не заходя в кабинет.
 * Попав в разметку страницы, она становится копируемой и пересылаемой, и
 * отозвать её потом нечем. Поэтому наружу уходит только адрес этого
 * маршрута, а адрес провайдера не покидает сервер.
 *
 * Права проверяет слой доступа — те же ворота, что у телефона контакта.
 * Здесь их нет и быть не должно: проверка в маршруте стала бы вторым
 * набором правил для того же человека, и он разошёлся бы с первым.
 */

/**
 * Код ответа по ТИПУ отказа.
 *
 * 403 и 404 различаются намеренно: «вам не открыто» и «записи нет» —
 * разные ответы, и подменять первое вторым значило бы прятать от агента
 * причину, по которой кнопка не играет.
 */
function fail(e: unknown): Response {
  const status = e instanceof Forbidden ? 403 : e instanceof NotFound ? 404 : 400;
  return NextResponse.json({ error: explain(e) }, { status });
}

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const { url, key } = await callRecording(id);
    const range = request.headers.get('range');

    // СНАЧАЛА НАША КОПИЯ. Она не зависит от того, жив ли провайдер и
    // платим ли мы ему: записи SunPBX перестали открываться ровно так —
    // в один день, молча, все сразу.
    //
    // Копия не прочиталась — идём к провайдеру, как раньше. Падать здесь
    // нельзя: у звонка есть рабочая ссылка, и отказать, имея её, значит
    // поломать то, что работало до переноса.
    if (key) {
      const archived = await archivedRecording(key, range).catch(() => null);
      if (archived) {
        const headers: Record<string, string> = {
          'content-type': archived.httpMetadata?.contentType ?? 'audio/mpeg',
          'cache-control': 'private, no-store',
          'content-disposition': `inline; filename="call-${id}.mp3"`,
          'accept-ranges': 'bytes',
          'content-length': String(archived.size),
        };
        // 206 — только когда кусок ПРОСИЛИ. Хранилище возвращает поле
        // range и у целого объекта, и отвечать по нему значило бы слать
        // 206 на обычный запрос: ответ «кусок» без запроса куска
        // некоторые проигрыватели и посредники считают ошибкой.
        if (range && archived.range && 'offset' in archived.range) {
          const from = archived.range.offset ?? 0;
          const length = archived.range.length ?? (archived.size - from);
          headers['content-range'] = `bytes ${from}-${from + length - 1}/${archived.size}`;
          headers['content-length'] = String(length);
        }
        return new Response(archived.body, {
          status: range && archived.range ? 206 : 200,
          headers,
        });
      }
    }

    // Запрос к провайдеру идёт БЕЗ наших ключей: ссылка на запись
    // самодостаточна, а ключ API здесь не нужен и не должен уезжать
    // наружу вместе с запросом за файлом.
    //
    // Запрос куска (Range) передаётся провайдеру как есть, а его ответ
    // возвращается со своим кодом и заголовками. Без этого проигрыватель
    // на карточке играет только с начала: перемотка — это и есть запрос
    // куска, и отвечать на него целым файлом значит её отключить.
    const upstream = await fetch(url, {
      headers: range ? { range } : undefined,
      signal: AbortSignal.timeout(30_000),
    });

    if (!upstream.ok || !upstream.body) {
      // 206 (кусок) сюда не попадает: response.ok истинно для 200–299.
      return NextResponse.json(
        { error: 'Провайдер не отдал запись разговора.' },
        { status: 502 },
      );
    }

    // Тело переливается потоком, а не читается в память: запись часового
    // разговора в Worker целиком не поместится, да и незачем.
    const headers: Record<string, string> = {
      'content-type': upstream.headers.get('content-type') ?? 'audio/mpeg',
      // Записи разговоров не кешируются ни браузером, ни посредниками:
      // кеш — это ещё одна копия того, что мы только что перестали
      // раздавать ссылкой.
      'cache-control': 'private, no-store',
      // Имя файла при сохранении: без него браузер предложит сохранить
      // файл с именем «recording».
      'content-disposition': `inline; filename="call-${id}.mp3"`,
    };

    // Границы куска и признак поддержки перемотки — от провайдера, без
    // пересчёта: считать их самим значит разойтись с телом, которое мы
    // переливаем не глядя.
    for (const name of ['content-range', 'accept-ranges', 'content-length']) {
      const value = upstream.headers.get(name);
      if (value) headers[name] = value;
    }

    return new Response(upstream.body, { status: upstream.status, headers });
  } catch (e) {
    return fail(e);
  }
}
