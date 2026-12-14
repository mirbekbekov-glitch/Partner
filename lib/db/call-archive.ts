import 'server-only';
import { env } from 'cloudflare:workers';
import { all, now, one, run } from './sql';

/**
 * Свой архив записей разговоров.
 *
 * ЗАЧЕМ. Ссылка в `recording_url` ведёт к провайдеру телефонии. Это
 * чужой сервер, и он живёт своей жизнью: записи 2024 года лежали у
 * SunPBX, SunPBX кончился, и девять тысяч разговоров теперь не
 * открываются — остались строчки без звука. То же случится с МоиЗвонки
 * и Билайном, когда сменится телефония или кончится тариф.
 *
 * Поэтому запись копируется к нам в R2. Семьсот часов живых записей —
 * около четырёх гигабайт, то есть копейки в месяц за хранение. Цена
 * потери несопоставима: разговор, в котором собственник назвал цену,
 * восстановить неоткуда.
 *
 * ССЫЛКА ПРОВАЙДЕРА НЕ СТИРАЕТСЯ. Пока копия есть — отдаём копию; нет
 * копии или она не читается — идём к провайдеру, как раньше. Замена
 * одного другим сделала бы перенос необратимым, а он идёт по тридцати
 * тысячам записей, и ошибиться в нём есть где.
 */

/** Отдельное ведро, не то, где снимки: снимки отдаются по /photos/ всем. */
function bucket(): R2Bucket {
  const binding = (env as unknown as { CALLS?: R2Bucket }).CALLS;
  if (!binding) {
    throw new Error(
      'Нет привязки R2 «CALLS». Она описана в cloudflare.config.ts и требует '
      + 'включённого на аккаунте R2.',
    );
  }
  return binding;
}

/**
 * Ключ в ведре: год и месяц, потом сам звонок.
 *
 * Раскладка по месяцам — не украшение: тридцать тысяч объектов в одной
 * папке листаются в консоли неделю, а по месяцу видно, что перенос дошёл
 * до такого-то года.
 */
function keyFor(id: string, startedAt: string): string {
  return `calls/${startedAt.slice(0, 7)}/${id}.mp3`;
}

/** Звонки, у которых есть запись у провайдера и нет копии у нас. */
export async function recordingsToCopy(limit: number): Promise<
  { id: string; url: string; started_at: string }[]
> {
  return all(
    // ТОЛЬКО НАША ТЕЛЕФОНИЯ. В базе три поставщика записей: МоиЗвонки
    // (наши), Билайн (звонки прежнего агентства) и SunPBX, который уже
    // не отвечает. Переносим свои: чужие записи хранить у себя незачем,
    // а мёртвые — нечего. Ссылки на те и другие остаются, и маршрут
    // по-прежнему пробует их у провайдера.
    //
    // Свежие вперёд: их слушают, и провайдер их хранит меньше всего
    // времени — у записи месячной давности шансов дожить до переноса
    // меньше, чем у вчерашней.
    `select id, recording_url as url, started_at
       from calls
      where recording_url like '%moizvonki%'
        and recording_key is null
      order by started_at desc
      limit ?`,
    limit,
  );
}

/** Сколько записей ещё не перенесено. */
export async function copyLeft(): Promise<number> {
  const row = await one<{ n: number }>(
    `select count(*) as n from calls
      where recording_url like '%moizvonki%' and recording_key is null`,
  );
  return row?.n ?? 0;
}

/**
 * Одна запись к нам.
 *
 * Провайдер, который больше не отвечает, — это не поломка переноса:
 * SunPBX отдаёт отказ на каждую из девяти тысяч своих записей, и падать
 * на каждой значило бы не перенести ничего. Поэтому неудача возвращается
 * словом, а прогон идёт дальше.
 */
export async function copyRecording(
  call: { id: string; url: string; started_at: string },
): Promise<{ ok: true; bytes: number } | { ok: false; why: string }> {
  let bytes: ArrayBuffer;
  try {
    const response = await fetch(call.url);
    if (!response.ok) return { ok: false, why: `провайдер ответил ${response.status}` };
    bytes = await response.arrayBuffer();
  } catch (e) {
    return { ok: false, why: e instanceof Error ? e.message : 'запись не скачалась' };
  }

  // Пустой файл — не запись. Записать его ключом значило бы навсегда
  // закрыть этому звонку дорогу к провайдеру, у которого запись, может
  // быть, ещё появится.
  if (bytes.byteLength === 0) return { ok: false, why: 'пустой файл' };

  const key = keyFor(call.id, call.started_at);
  await bucket().put(key, bytes, {
    httpMetadata: { contentType: 'audio/mpeg' },
  });

  await run(
    'update calls set recording_key = ?, updated_at = ? where id = ?',
    key, now(), call.id,
  );

  return { ok: true, bytes: bytes.byteLength };
}

/** Копия для отдачи. null — копии нет, маршрут идёт к провайдеру. */
export async function archivedRecording(key: string, range: string | null) {
  // Range передаётся хранилищу, а не режется нами: перемотка в
  // проигрывателе — это и есть запрос куска, и отвечать на него целым
  // файлом значит её отключить.
  const parsed = parseRange(range);
  return bucket().get(key, parsed ? { range: parsed } : undefined);
}

/** `bytes=0-1023` в то, что понимает R2. Чужое и кривое — как будто его нет. */
function parseRange(header: string | null): { offset: number; length?: number } | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return null;
  const from = m[1] === '' ? null : Number(m[1]);
  const to = m[2] === '' ? null : Number(m[2]);
  if (from === null) return null;
  if (to === null) return { offset: from };
  if (to < from) return null;
  return { offset: from, length: to - from + 1 };
}
