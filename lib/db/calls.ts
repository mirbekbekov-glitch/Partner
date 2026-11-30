import 'server-only';
import { all, batch, newId, now, one, stmt } from './sql';
import { normalizePhone } from './normalize';
import { canSeeContact } from './access';
import { NotFound } from './errors';
import { requireAgent } from './session';
import type { Call } from '../moizvonki';

/**
 * Звонки из МоиЗвонки: запись и чтение.
 *
 * Записывают сюда ДВА пути — вебхук call.finish сразу после разговора и
 * добор через calls.list по расписанию. Друг о друге они не знают и знать
 * не должны: вся защита от двойной записи — уникальный external_id и
 * `on conflict do update` ниже. Поэтому повторный приём того же звонка
 * безопасен, и именно поэтому добор может спокойно перечитывать окно,
 * которое вебхук уже принёс: запись о звонке дополняется (у неё позже
 * появляется ссылка на запись разговора), а не дублируется.
 */

/** Звонок в том виде, в каком его показывает карточка. */
export type CallRow = {
  id: string;
  direction: 'in' | 'out' | 'unknown';
  client_phone: string;
  answered: number;
  duration: number | null;
  started_at: string;
  /**
   * Запись разговора ЕСТЬ — но не сама ссылка на неё.
   *
   * Ссылка провайдера открывается без авторизации, то есть работает как
   * пароль: кто её получил, слушает разговор клиента бессрочно и не
   * входя ни в один кабинет. Попав в разметку страницы, она уезжает
   * оттуда копированием — поэтому наружу идёт только признак, а сама
   * запись отдаётся через свой маршрут, который спрашивает права.
   */
  has_recording: number;
  agent_name: string | null;
  user_account: string | null;
};

/**
 * Связи звонка: контакт по номеру, сотрудник по почте.
 *
 * Разрешаются ОПТОМ, двумя запросами на всю порцию, а не по запросу на
 * звонок: добор приносит сотни строк за прогон, и запрос в цикле
 * превратил бы его в сотни обращений к базе.
 */
async function resolve(calls: Call[]): Promise<{
  contactByPhone: Map<string, string>;
  agentByEmail: Map<string, string>;
}> {
  const phones = [...new Set(
    calls.map((c) => normalizePhone(c.clientPhone)).filter(Boolean),
  )];
  const emails = [...new Set(
    calls.map((c) => c.userAccount?.trim().toLowerCase()).filter((e): e is string => !!e),
  )];

  const contactByPhone = new Map<string, string>();
  const agentByEmail = new Map<string, string>();

  if (phones.length > 0) {
    const holes = phones.map(() => '?').join(', ');
    const found = await all<{ contact_id: string; phone_normalized: string }>(
      `select contact_id, phone_normalized from contact_phones
        where phone_normalized in (${holes})`,
      ...phones,
    );
    // Один номер — один контакт: на contact_phones стоит уникальный
    // индекс по phone_normalized, поэтому выбирать между совпадениями
    // не приходится.
    for (const r of found) contactByPhone.set(r.phone_normalized, r.contact_id);
  }

  if (emails.length > 0) {
    const holes = emails.map(() => '?').join(', ');
    const found = await all<{ id: string; email: string }>(
      `select id, email from agents where lower(email) in (${holes})`,
      ...emails,
    );
    for (const r of found) {
      if (r.email) agentByEmail.set(r.email.toLowerCase(), r.id);
    }
  }

  return { contactByPhone, agentByEmail };
}

/**
 * Записать порцию звонков. Возвращает, сколько пришло и сколько новых.
 *
 * «Новых» считается до записи, отдельным запросом: D1 не отдаёт, что
 * сделал `on conflict` с каждой строкой, а в итоге прогона нужно видеть
 * разницу между «сервис отдал сто звонков, все уже были» и «сто новых».
 * Без этого молчащая синхронизация неотличима от работающей.
 *
 * Порядок полей в `do update set` важен: обновляется то, что у звонка
 * МЕНЯЕТСЯ со временем, — длительность, признак ответа, время
 * завершения и ссылка на запись разговора, — и то, что могло появиться
 * позже, то есть связи. Время начала и внешний ключ не трогаются: они
 * у звонка не меняются никогда, а перезапись их означала бы, что
 * идентификатор совпал у двух разных звонков.
 */
export async function saveCalls(calls: Call[]): Promise<{ received: number; created: number }> {
  let created = 0;

  // Порциями, а не всё сразу. У D1 есть предел и на число подставляемых
  // значений в одном запросе (сюда идёт `in (...)` по всей порции), и на
  // размер батча, который выполняется одной транзакцией. Сто строк
  // укладывается в оба с запасом.
  for (let i = 0; i < calls.length; i += 100) {
    created += await saveChunk(calls.slice(i, i + 100));
  }

  return { received: calls.length, created };
}

/** Одна порция: разрешить связи, посчитать новые, записать одной транзакцией. */
async function saveChunk(calls: Call[]): Promise<number> {
  if (calls.length === 0) return 0;

  const { contactByPhone, agentByEmail } = await resolve(calls);

  const ids = calls.map((c) => c.externalId);
  const holes = ids.map(() => '?').join(', ');
  const known = await all<{ external_id: string }>(
    `select external_id from calls where external_id in (${holes})`,
    ...ids,
  );
  const seen = new Set(known.map((r) => r.external_id));
  const created = calls.filter((c) => !seen.has(c.externalId)).length;

  const at = now();

  await batch(calls.map((c) => {
    const normalized = normalizePhone(c.clientPhone);
    const email = c.userAccount?.trim().toLowerCase();

    return stmt(
      `insert into calls (
         id, external_id, direction, client_phone, client_phone_normalized,
         src_phone, agent_id, user_account, contact_id, answered, duration,
         started_at, answered_at, ended_at, recording_url, created_at, updated_at
       ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       on conflict (external_id) do update set
         direction     = excluded.direction,
         src_phone     = excluded.src_phone,
         agent_id      = coalesce(excluded.agent_id, calls.agent_id),
         user_account  = coalesce(excluded.user_account, calls.user_account),
         contact_id    = coalesce(excluded.contact_id, calls.contact_id),
         answered      = excluded.answered,
         duration      = coalesce(excluded.duration, calls.duration),
         answered_at   = coalesce(excluded.answered_at, calls.answered_at),
         ended_at      = coalesce(excluded.ended_at, calls.ended_at),
         recording_url = coalesce(excluded.recording_url, calls.recording_url),
         updated_at    = excluded.updated_at`,
      newId(),
      c.externalId,
      c.direction,
      c.clientPhone,
      normalized,
      c.srcPhone,
      (email && agentByEmail.get(email)) || null,
      c.userAccount,
      contactByPhone.get(normalized) ?? null,
      c.answered ? 1 : 0,
      c.duration,
      c.startedAt,
      c.answeredAt,
      c.endedAt,
      c.recordingUrl,
      at,
      at,
    );
  }));

  return created;
}

/**
 * Момент самого свежего звонка в базе — отсюда продолжает добор.
 *
 * Отдельной таблицы с курсором нет намеренно: курсор, который хранится
 * сам по себе, умеет разойтись с данными — отметка уехала вперёд, звонки
 * не записались, и дыру уже ничем не видно. Здесь курсор ВЫВОДИТСЯ из
 * самих данных, поэтому разойтись ему не с чем.
 */
export async function lastCallAt(): Promise<string | null> {
  const row = await one<{ at: string | null }>('select max(started_at) as at from calls');
  return row?.at ?? null;
}

/**
 * Звонки контакта.
 *
 * Ищутся ПО НОМЕРАМ контакта, а не по сохранённой связи. Это важно:
 * звонок мог прийти раньше, чем в CRM появился контакт с этим номером, —
 * и тогда contact_id у него пуст навсегда, пока кто-нибудь не
 * пересчитает связи руками. Поиск по номеру делает историю звонков
 * полной в тот момент, когда контакт заводят, без всякого пересчёта.
 *
 * Номер с пустой нормализацией (иностранный из одних цифр) в поиск не
 * идёт: пустая строка совпала бы со всеми такими же.
 */
export async function contactCalls(contactId: string, limit = 50): Promise<CallRow[]> {
  return all<CallRow>(
    `select c.id, c.direction, c.client_phone, c.answered, c.duration,
            c.started_at, c.user_account,
            -- Признак, а не ссылка: см. CallRow.has_recording. Пустая
            -- строка здесь тоже «записи нет» — разбор отдаёт null, но
            -- полагаться на это в условии доступа незачем.
            case when c.recording_url is null or c.recording_url = ''
                 then 0 else 1 end as has_recording,
            a.full_name as agent_name
       from calls c
       left join agents a on a.id = c.agent_id
      where c.client_phone_normalized <> ''
        and c.client_phone_normalized in (
              select phone_normalized from contact_phones
               where contact_id = ? and phone_normalized <> ''
            )
      order by c.started_at desc
      limit ?`,
    contactId,
    limit,
  );
}

/**
 * Ссылка на запись разговора — для того маршрута, который отдаёт её потоком.
 *
 * Эта функция существует потому, что ссылка провайдера НЕ защищена ничем:
 * она открывается без авторизации, и значит сама работает как пароль.
 * Отдать её агенту в разметку страницы — значит отдать запись разговора
 * клиента всем, кому агент её переслал, бессрочно и без входа в кабинет.
 * Поэтому ссылка не покидает сервер, а запись идёт потоком через нас.
 *
 * ПРАВО НА ЗАПИСЬ РАВНО ПРАВУ НА КОНТАКТ, и ни на волос шире. Контакт
 * ищется по номеру звонка — ровно так же, как его ищет `contactCalls()`,
 * и это не совпадение, а то же самое правило: что показано на карточке,
 * то и слушается, а что не показано, то не отдаётся. Проверять здесь
 * `calls.contact_id` было бы ошибкой — он пуст у звонка, пришедшего
 * раньше контакта, и такие звонки на карточке как раз видны.
 *
 * Номер принадлежит одному контакту: на `contact_phones.phone_normalized`
 * стоит уникальный индекс, поэтому выбирать между совпадениями не
 * приходится.
 *
 * Отказы НЕРАЗЛИЧИМЫ: нет такого звонка, звонок чужого контакта, звонок
 * ничьего номера, запись ещё не появилась — всё это `NotFound`. Иначе
 * существование чужих разговоров выясняется перебором идентификаторов.
 */
export async function callRecordingUrl(callId: string): Promise<string> {
  // Сессия спрашивается первой и теми же воротами, что и весь кабинет:
  // не вошедший получает «нужен агент», а не «не найдено». Это не
  // утечка — то, что записи вообще существуют, видно из кабинета.
  await requireAgent();

  const call = await one<{ recording_url: string | null; contact_id: string | null }>(
    `select c.recording_url,
            (select p.contact_id from contact_phones p
              where p.phone_normalized = c.client_phone_normalized) as contact_id
       from calls c
      where c.id = ?
        and c.client_phone_normalized <> ''`,
    callId,
  );

  if (!call?.contact_id) throw new NotFound('Запись разговора не найдена');
  if (!await canSeeContact(call.contact_id)) throw new NotFound('Запись разговора не найдена');
  if (!call.recording_url) throw new NotFound('Запись разговора не найдена');

  return call.recording_url;
}
