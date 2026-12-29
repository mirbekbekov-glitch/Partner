import 'server-only';
import { all, batch, newId, now, one, run, stmt } from './sql';
import { normalizePhone } from './normalize';
import { canSeeContact } from './access';
import { Forbidden, NotFound } from './errors';
import { isAdmin, requireAgent } from './session';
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

/**
 * Звонок в том виде, в каком его показывает карточка.
 *
 * Ссылки на запись разговора здесь НЕТ намеренно, и это не экономия поля.
 * Ссылка провайдера открывается без авторизации — то есть работает как
 * пароль: кто её получил, слушает разговор клиента бессрочно и не заходя
 * в кабинет. Попав в разметку страницы, она становится копируемой и
 * пересылаемой. Поэтому наружу идёт только признак «запись есть», а сама
 * ссылка живёт в базе и читается callRecording() под проверкой прав.
 */
export type CallRow = {
  id: string;
  direction: 'in' | 'out' | 'unknown';
  client_phone: string;
  answered: number;
  duration: number | null;
  started_at: string;
  has_recording: number;
  agent_name: string | null;
  user_account: string | null;
  /** Расшифровка разговора словами; null — пока не расшифрован. */
  transcript: string | null;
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
         id, external_id, direction, direction_raw, client_phone,
         client_phone_normalized, src_phone, agent_id, user_account, contact_id,
         answered, duration, started_at, answered_at, ended_at, recording_url,
         created_at, updated_at
       ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       on conflict (external_id) do update set
         direction     = excluded.direction,
         direction_raw = coalesce(excluded.direction_raw, calls.direction_raw),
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
      c.directionRaw,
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
/**
 * Самый ранний звонок, записанный ДО того, как мы стали хранить
 * присланное направление. Такие строки прогон перечитывает у сервиса:
 * иначе их направление осталось бы неизвестным навсегда.
 */
export async function oldestWithoutRaw(): Promise<string | null> {
  const row = await one<{ at: string | null }>(
    "select min(started_at) as at from calls where direction_raw is null",
  );
  return row?.at ?? null;
}

/**
 * Самый РАННИЙ записанный звонок — граница добора истории назад.
 *
 * Телефония подключена позже, чем начались разговоры, и в Битриксе у
 * старых сделок звонки есть, а у нас их нет. Поэтому прогон, кроме
 * свежих, берёт понемногу и старые — отсюда он знает, где остановился.
 */
export async function firstCallAt(): Promise<string | null> {
  const row = await one<{ at: string | null }>('select min(started_at) as at from calls');
  return row?.at ?? null;
}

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
/**
 * Сколько разговоров карточка показывает целиком.
 *
 * Было пятьдесят — предел, взятый, когда звонков в базе было полторы
 * сотни за неделю. После переноса истории из Битрикса их шестьдесят
 * четыре тысячи, и у девятнадцати контактов из двух с лишним тысяч
 * разговоров больше полусотни; у самого разговорчивого — сто
 * восемьдесят три. Карточка показывала пятьдесят и писала «Звонки
 * (50)»: не сокращение, а неверное число.
 *
 * Триста — с запасом над тем, что есть, и всё же предел: номер, по
 * которому однажды будут звонить тысячами, не должен превращать
 * карточку в бесконечную ленту. Что предел сработал, карточка говорит
 * вслух.
 */
export const CALLS_SHOWN = 300;

export async function contactCalls(contactId: string, limit = CALLS_SHOWN): Promise<CallRow[]> {
  return all<CallRow>(
    `select c.id, c.direction, c.client_phone, c.answered, c.duration,
            c.started_at, c.user_account, c.transcript,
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
 * Ссылка на запись разговора — только тому, кому она открыта.
 *
 * Ворота здесь ТЕ ЖЕ, что у телефона контакта (canSeeContact), и это
 * сознательно: запись разговора не менее чувствительна, чем номер, а
 * второй набор правил для того же человека разошёлся бы с первым.
 *
 * Контакт ищется ПО НОМЕРУ, а не по сохранённому contact_id. Иначе вышла
 * бы расходящаяся пара: карточка показывает звонок всем, кому открыт
 * контакт (она тоже ищет по номеру), а маршрут отказывал бы, пока
 * contact_id у звонка пуст — то есть кнопка есть, а запись не играет.
 *
 * Звонок с номера, которого нет ни у одного контакта, в кабинете не
 * показывается нигде. Такую запись слушает только тот, чей это звонок, и
 * админ: отказать совсем значило бы, что агент не может переслушать свой
 * собственный разговор.
 */
/**
 * Звонки, которым нужна расшифровка: с записью, без текста и без
 * прошлой неудачи. Свежие вперёд — их и открывают.
 *
 * Пропущенные (`answered = 0`) не берём вовсе: запись у них — гудки,
 * расшифровывать нечего, а деньги и нейроны те же.
 *
 * Границы по дате больше нет: расшифровывается вся история. Раньше брали
 * только записи с 8 декабря, чтобы не платить за ответ на вопрос,
 * которого никто не задаёт, — но спорным оказывается как раз старый
 * разговор, а тысяча часов записей по тарифу модели стоит около
 * тридцати долларов один раз.
 */
export async function callsToTranscribe(
  limit: number,
): Promise<{ id: string; url: string }[]> {
  return all<{ id: string; url: string }>(
    // Свежие вперёд: разговор, который ещё обсуждают, нужен раньше
    // позапрошлогоднего. Порядок важен, потому что разбор истории идёт
    // неделями, и всё это время новые записи должны получать текст в
    // тот же день.
    `select id, recording_url as url
       from calls
      where recording_url is not null and recording_url <> ''
        and transcript is null and transcript_error is null
        and answered = 1 and coalesce(duration, 0) > 0
      order by started_at desc
      limit ?`,
    limit,
  );
}

/** Итог расшифровки: текст или причина, по которой его нет. */
export async function saveTranscript(
  id: string,
  result: { text: string } | { error: string },
): Promise<void> {
  const at = now();
  if ('text' in result) {
    await run(
      'update calls set transcript = ?, transcript_at = ?, transcript_error = null, updated_at = ? where id = ?',
      result.text, at, at, id,
    );
    return;
  }

  await run(
    'update calls set transcript_error = ?, transcript_at = ?, updated_at = ? where id = ?',
    result.error, at, at, id,
  );
}

export async function callRecording(
  callId: string,
): Promise<{ url: string; key: string | null }> {
  const agent = await requireAgent();

  const call = await one<{
    recording_url: string | null;
    recording_key: string | null;
    agent_id: string | null;
    phone: string;
  }>(
    `select recording_url, recording_key, agent_id, client_phone_normalized as phone
       from calls where id = ?`,
    callId,
  );

  if (!call) throw new NotFound('Звонок не найден');
  if (!call.recording_url) throw new NotFound('У этого звонка записи нет');

  // Чей номер. Пустая нормализация в поиск не идёт: пустая строка
  // совпала бы со всеми такими же.
  const owner = call.phone
    ? await one<{ contact_id: string }>(
        `select contact_id from contact_phones
          where phone_normalized = ? and phone_normalized <> ''`,
        call.phone,
      )
    : null;

  const allowed = owner
    ? await canSeeContact(owner.contact_id)
    : call.agent_id === agent.id || await isAdmin();

  if (!allowed) throw new Forbidden('Запись этого разговора вам не открыта');

  // Ключ нашей копии — рядом с адресом провайдера, а не вместо него:
  // копия может не прочитаться, и тогда маршрут идёт к провайдеру.
  return { url: call.recording_url, key: call.recording_key };
}

/**
 * Звонки по нескольким контактам сразу — для карточек, где человек не
 * один: у объекта это собственник, совладелец и контактное лицо.
 *
 * Поиск ПО НОМЕРАМ, как и у contactCalls, и по той же причине: звонок
 * мог случиться раньше, чем контакт завели, и связи у него нет.
 *
 * Пустой список — пустой ответ без запроса. `in ()` SQLite не понимает,
 * а собирать запрос ради заведомо пустого результата незачем.
 */
export async function contactsCalls(ids: string[], limit = CALLS_SHOWN): Promise<CallRow[]> {
  const clean = [...new Set(ids.filter(Boolean))];
  if (clean.length === 0) return [];

  const holes = clean.map(() => '?').join(', ');
  return all<CallRow>(
    `select c.id, c.direction, c.client_phone, c.answered, c.duration,
            c.started_at, c.user_account, c.transcript,
            case when c.recording_url is null or c.recording_url = ''
                 then 0 else 1 end as has_recording,
            a.full_name as agent_name
       from calls c
       left join agents a on a.id = c.agent_id
      where c.client_phone_normalized <> ''
        and c.client_phone_normalized in (
              select phone_normalized from contact_phones
               where contact_id in (${holes}) and phone_normalized <> ''
            )
      order by c.started_at desc
      limit ?`,
    ...clean,
    limit,
  );
}

/**
 * Момент самого раннего звонка, пришедшего НЕ из переноса.
 *
 * Граница переноса истории. МоиЗвонки везут звонки к нам сами с того
 * дня, как их подключили; Битрикс знает те же дни тоже. Один разговор,
 * записанный дважды под разными ключами, превратился бы на карточке в
 * два звонка подряд — и агент решил бы, что клиенту звонили два раза.
 *
 * Поэтому перенос берёт только то, что было ДО этой отметки, а живой
 * источник остаётся один.
 */
export async function firstLiveCallAt(): Promise<string | null> {
  const row = await one<{ at: string | null }>(
    `select min(started_at) as at from calls where external_id not like 'bx:%'`,
  );
  return row?.at ?? null;
}

/* ───────────────────── Новые звонки ─────────────────────
 *
 * Звонок с номера, который никому не принадлежит, попадал в базу и
 * пропадал из виду: карточки показывают звонки по совпадению номера с
 * контактом, а контакта нет. Первый звонок нового клиента был событием,
 * о котором никто не узнавал.
 *
 * Эти звонки собираются в колонку, где агент их разбирает. Собираются
 * ПО НОМЕРУ, а не по звонку: человек, набравший трижды, — это один
 * человек и одно дело, а три карточки подряд с одним номером агенты
 * начали бы разбирать наперегонки.
 *
 * ЗВОНОК ВИДИТ ТОТ, КОМУ ЗВОНИЛИ, и администратор. Сперва колонка
 * задумывалась общим пулом — берёт, кто первый дошёл. Общий пул
 * работает, пока в нём не начинают растаскивать: клиент достаётся не
 * тому, кто с ним говорил, а тому, кто быстрее нажал, и разговор
 * приходится пересказывать заново. Поэтому звонок ждёт своего агента.
 *
 * Админ видит все: он разбирает то, что зависло, и перекладывает
 * коллеге обычным переносом контакта.
 */

export type NewCallRow = {
  phone: string;
  phone_normalized: string;
  /** Сколько раз звонили с этого номера и ещё не разобрали. */
  times: number;
  first_at: string;
  last_at: string;
  last_direction: CallRow['direction'];
  /** Говорили ли хоть раз: пропущенный и состоявшийся — разные дела. */
  answered: number;
  has_recording: number;
  /** Чей это номер в телефонии — кому звонили или кто звонил. */
  agent_name: string | null;
  agent_id: string | null;
  /** Последний звонок — по нему слушают запись. */
  call_id: string;
};

/**
 * Неразобранные звонки с чужих номеров.
 *
 * `not exists` по contact_phones, а не поле в самом звонке: контакт
 * заводят позже звонка, и хранимая отметка «чужой» протухала бы в ту же
 * минуту. Запрос по номеру, который есть в индексе, — цена невелика.
 *
 * Видят ВСЕ агенты, и это решение заказчика: звонок в общем пуле берёт
 * тот, кто первый дошёл. Поэтому здесь нет предиката видимости —
 * показывать нечего, кроме номера, который ещё никому не принадлежит.
 */
export type NewCallFilter = {
  /** Чей звонок: id агента, на чей номер звонили или кто звонил. */
  agentId?: string | null;
  direction?: 'in' | 'out' | null;
};

export async function newCalls(
  limit = 100,
  filter: NewCallFilter = {},
): Promise<NewCallRow[]> {
  const agent = await requireAgent();
  const all_ = await isAdmin();

  // Направление фильтруется СНАРУЖИ группировки, по последнему звонку:
  // внутри группы один номер мог и звонить, и принимать, а человек,
  // выбравший «входящие», ищет тех, кто позвонил сам. Последний звонок
  // и есть то, чем кончился разговор с этим номером.
  const byDirection = filter.direction ? 'where q.last_direction = ?' : '';

  return all<NewCallRow>(
    `select * from (select
        min(c.client_phone) as phone,
        c.client_phone_normalized as phone_normalized,
        count(*) as times,
        min(c.started_at) as first_at,
        max(c.started_at) as last_at,
        max(c.answered) as answered,
        max(case when c.recording_url is null or c.recording_url = ''
                 then 0 else 1 end) as has_recording,
        -- Из нескольких звонков берём сведения ПОСЛЕДНЕГО: он ближе к
        -- делу, чем первый, и именно его запись хочется послушать.
        (select c2.direction from calls c2
          where c2.client_phone_normalized = c.client_phone_normalized
          order by c2.started_at desc limit 1) as last_direction,
        (select a.full_name from calls c2 left join agents a on a.id = c2.agent_id
          where c2.client_phone_normalized = c.client_phone_normalized
          order by c2.started_at desc limit 1) as agent_name,
        (select c2.agent_id from calls c2
          where c2.client_phone_normalized = c.client_phone_normalized
          order by c2.started_at desc limit 1) as agent_id,
        (select c2.id from calls c2
          where c2.client_phone_normalized = c.client_phone_normalized
          order by c2.started_at desc limit 1) as call_id
       from calls c
      where c.handled_at is null
        and c.client_phone_normalized <> ''
        and not exists (
              select 1 from contact_phones p
               where p.phone_normalized = c.client_phone_normalized)
        and (? = 1 or c.agent_id = ?)
        and (? is null or c.agent_id = ?)
      group by c.client_phone_normalized) q
      ${byDirection}
      order by q.last_at desc
      limit ?`,
    all_ ? 1 : 0, agent.id,
    filter.agentId ?? null, filter.agentId ?? null,
    ...(filter.direction ? [filter.direction] : []),
    limit,
  );
}

/**
 * Кто есть в очереди и сколько у кого — для фильтра «чей звонок».
 *
 * Со счётчиком, как в фильтрах каталога: выбор, ведущий в пустоту, не
 * предлагается вовсе. Агенты без неразобранных звонков в список не
 * попадают — их имена в этом фильтре значат «ноль».
 */
export async function newCallAgents(): Promise<{ id: string; name: string; n: number }[]> {
  const agent = await requireAgent();
  const all_ = await isAdmin();

  return all<{ id: string; name: string; n: number }>(
    `select c.agent_id as id, coalesce(a.full_name, 'без агента') as name,
            count(distinct c.client_phone_normalized) as n
       from calls c
       left join agents a on a.id = c.agent_id
      where c.handled_at is null
        and c.client_phone_normalized <> ''
        and not exists (
              select 1 from contact_phones p
               where p.phone_normalized = c.client_phone_normalized)
        and (? = 1 or c.agent_id = ?)
      group by c.agent_id
      order by n desc`,
    all_ ? 1 : 0, agent.id,
  );
}

/** Сколько номеров ждёт разбора — для подписи вкладки. */
export async function newCallsCount(): Promise<number> {
  const agent = await requireAgent();
  const all_ = await isAdmin();

  const row = await one<{ n: number }>(
    `select count(distinct c.client_phone_normalized) as n
       from calls c
      where c.handled_at is null
        and c.client_phone_normalized <> ''
        and not exists (
              select 1 from contact_phones p
               where p.phone_normalized = c.client_phone_normalized)
        and (? = 1 or c.agent_id = ?)`,
    all_ ? 1 : 0, agent.id,
  );
  return row?.n ?? 0;
}

/**
 * Мой ли это звонок.
 *
 * Спрашивается ПЕРЕД тем, как завести заявку или собственника: иначе
 * агент, подставивший чужой номер в запрос, завёл бы клиента коллеги и
 * только потом получил отказ на отметке — а контакт уже создан.
 */
export async function canHandleCall(phone: string): Promise<boolean> {
  const agent = await requireAgent();
  const all_ = await isAdmin();
  const key = normalizePhone(phone);
  if (!key) return false;

  const row = await one<{ n: number }>(
    `select count(*) as n from calls c
      where c.handled_at is null and c.client_phone_normalized = ?
        and (? = 1 or c.agent_id = ?)`,
    key, all_ ? 1 : 0, agent.id,
  );
  return (row?.n ?? 0) > 0;
}

/**
 * Отметить все звонки номера разобранными.
 *
 * Все, а не один: разбирают номер, а не отдельный разговор. Оставить
 * соседние звонки того же человека в колонке значило бы предложить
 * разобрать его ещё раз.
 */
export async function markCallsHandled(phone: string, as: string): Promise<number> {
  const agent = await requireAgent();
  const key = normalizePhone(phone);
  if (!key) return 0;

  // Отметка тоже ограничена своими звонками: пометить чужой номер
  // разобранным — значит убрать его из колонки коллеги.
  const all_ = await isAdmin();
  return run(
    `update calls set handled_at = ?, handled_by = ?, handled_as = ?
      where handled_at is null and client_phone_normalized = ?
        and (? = 1 or agent_id = ?)`,
    now(), agent.id, as, key, all_ ? 1 : 0, agent.id,
  );
}


/* ── «НЕ ПО ДЕЛУ» ─────────────────────────────────────────────────────
 *
 * Отложенный номер исчезал отовсюду, и ошибочное нажатие теряло клиента
 * молча. Здесь он виден и возвращается в разбор.
 *
 * Права те же, что у новых звонков: агент видит и возвращает номера,
 * которые звонили ему, администратор — все.
 *
 * Номера, которого здесь нет намеренно, два вида: по нему уже позвонили
 * снова (он и так стоит в новых) и он уже у контакта (возвращать некуда —
 * его звонки на карточке).
 */
export type AsideCallRow = NewCallRow & {
  /** Когда отложили и кто. */
  aside_at: string;
  aside_by: string | null;
};

const ASIDE = `c.handled_as = 'не по делу'
        and c.client_phone_normalized <> ''
        and not exists (select 1 from contact_phones p
                         where p.phone_normalized = c.client_phone_normalized)
        and not exists (select 1 from calls w
                         where w.client_phone_normalized = c.client_phone_normalized
                           and w.handled_at is null)
        and (? = 1 or c.agent_id = ?)`;

export async function asideCalls(limit = 100): Promise<AsideCallRow[]> {
  const agent = await requireAgent();
  const all_ = await isAdmin();
  // Голые столбцы при max(started_at) SQLite берёт из той же строки, то
  // есть у последнего звонка: его и слушают, проверяя, не клиент ли это.
  return all<AsideCallRow>(
    `select c.client_phone as phone, c.client_phone_normalized as phone_normalized,
            count(*) as times, min(c.started_at) as first_at, max(c.started_at) as last_at,
            c.direction as last_direction, c.agent_id, c.id as call_id,
            a.full_name as agent_name, c.handled_at as aside_at, h.full_name as aside_by,
            case when coalesce(c.recording_url, '') = '' then 0 else 1 end as has_recording,
            c.answered
       from calls c
       left join agents a on a.id = c.agent_id
       left join agents h on h.id = c.handled_by
      where ${ASIDE}
      group by c.client_phone_normalized
      order by c.handled_at desc
      limit ?`,
    all_ ? 1 : 0, agent.id, limit,
  );
}

/** Сколько номеров отложено — для подписи переключателя. */
export async function asideCallsCount(): Promise<number> {
  const agent = await requireAgent();
  const all_ = await isAdmin();
  const row = await one<{ n: number }>(
    `select count(distinct c.client_phone_normalized) as n from calls c where ${ASIDE}`,
    all_ ? 1 : 0, agent.id,
  );
  return row?.n ?? 0;
}

/**
 * Вернуть номер в новые звонки.
 *
 * Снимается ТОЛЬКО отметка «не по делу»: звонок, из которого уже завели
 * заявку или собственника, этим путём в разбор не вернуть.
 */
export async function returnCalls(phone: string): Promise<number> {
  const agent = await requireAgent();
  const key = normalizePhone(phone);
  if (!key) return 0;
  const all_ = await isAdmin();
  return run(
    `update calls set handled_at = null, handled_by = null, handled_as = null
      where handled_as = 'не по делу' and client_phone_normalized = ?
        and (? = 1 or agent_id = ?)`,
    key, all_ ? 1 : 0, agent.id,
  );
}
