import 'server-only';
import { HAS_MANY_FINDS, MANY_FINDS } from '../track-finds';
import { all, batch, now, one, run, stmt } from './sql';
import { siteUrl } from '@/lib/site';
import { plural } from '@/lib/plural';
import { phoneText } from '@/lib/contact-links';
import { HOUSE_GAP, type HouseGap } from '@/lib/house-gap';
import { PLAN, planAlarm, planLeft, percent, type Runner } from '@/lib/race';
import { weekRunners } from './week-race';
import { FORGOTTEN_PER_DAY, forgottenByAgent, type Forgotten } from './forgotten';
import { demandStageTitle } from '@/lib/request-labels';

/**
 * УТРЕННЯЯ СВОДКА ЗАДАЧ: каждому агенту свои.
 *
 * Точечные напоминания у нас были и раньше, но приходили они раз в
 * сутки в три часа дня — когда день уже сложился, — и по одному на
 * задачу. Пять задач означали пять сообщений подряд, а пять сообщений
 * подряд читаются как одно и не читаются вовсе.
 *
 * Поэтому — одно сообщение в начале рабочего дня, списком: просроченное
 * сверху, сегодняшнее следом. Агент видит свой день целиком и решает,
 * с чего начать, а не получает пять требований без порядка.
 *
 * НЕРАЗОБРАННЫЕ ЗВОНКИ — первыми. Они копятся молча: у звонка нет срока,
 * и в просроченном он не всплывёт никогда, сколько бы ни ждал.
 *
 * ЗАБЫТЫЕ ПОСЛЕ КП — по трое в день, сразу за звонками: клиенту уже
 * предложили, и дешевле вспомнить его, чем искать нового.
 *
 * ДЛИННЫЕ СПИСКИ — ВЫЖИМКОЙ. Telegram не принимает сообщения длиннее
 * 4096 знаков и отказывает целиком. У агента со 170 просроченными делами
 * сводка поэтому не доходила ни разу — то есть молчала как раз у того,
 * кому нужнее всех.
 *
 * Пустых сводок не бывает. «У вас нет задач» каждое утро приучает
 * пролистывать бота не глядя — и тогда непрочитанным окажется то
 * единственное утро, когда задача была. Невыполненный план недели — дело,
 * а не пустота; выполненный сам по себе сообщения не стоит.
 */

/** Конец сегодняшнего дня по Бишкеку, в UTC. */
export function endOfBishkekDay(at = new Date()): string {
  // Бишкек — UTC+6 круглый год, перевода часов нет. Поэтому сутки
  // кончаются в 18:00Z, и нужно ближайшее 18:00Z впереди.
  const bound = new Date(Date.UTC(
    at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate(), 18, 0, 0,
  ));
  if (at.getTime() >= bound.getTime()) bound.setUTCDate(bound.getUTCDate() + 1);
  return bound.toISOString();
}

/** Бишкекская дата строкой: ключ «за какой день сводка». */
export function bishkekDay(at = new Date()): string {
  return new Date(at.getTime() + 6 * 3600 * 1000).toISOString().slice(0, 10);
}

/** Время дня по-бишкекски: «14:30». */
export function hhmm(iso: string): string {
  return new Date(iso).toLocaleString('ru-RU', {
    timeZone: 'Asia/Bishkek', hour: '2-digit', minute: '2-digit',
  });
}

/** Сколько строк каждого списка помещается в сводку. */
const SHOW_CALLS = 5;
const SHOW_LATE = 5;
const SHOW_TODAY = 12;

/** Предел с запасом: у Telegram он 4096 знаков. */
export const DIGEST_MAX = 3750;

/** Текст дела одной короткой строкой. */
function brief(text: string, max = 110): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** Время звонка: «28.12 13:32». */
function callTime(iso: string): string {
  return new Date(iso).toLocaleString('ru-RU', {
    timeZone: 'Asia/Bishkek', day: '2-digit', month: '2-digit',
    hour: '2-digit', minute: '2-digit',
  }).replace(',', '');
}

type WaitingCall = {
  agent_id: string; telegram_id: number; phone: string;
  times: number; first_at: string; last_at: string;
  answered: number; incoming: number;
};

/** Звонки, которые ждут разбора, — по номеру, а не по звонку. */
function callsPart(calls: WaitingCall[], at: Date): string {
  const missed = (c: WaitingCall) => c.incoming === 1 && c.answered === 0;
  const lost = calls.filter(missed).length;
  const oldest = calls.reduce((m, c) => (c.first_at < m ? c.first_at : m), calls[0].first_at);
  const days = Math.floor((at.getTime() - Date.parse(oldest)) / 86_400_000);

  const facts = [
    lost > 0 ? `без ответа: ${lost}` : null,
    days > 0 ? `самый старый ждёт ${days} ${plural(days, 'день', 'дня', 'дней')}` : null,
  ].filter(Boolean).join(', ');

  // Сначала те, кто звонил сам и не дозвонился ни разу: с остальными хотя
  // бы говорили. Внутри — свежие первыми, как пришли из запроса.
  const order = [...calls.filter(missed), ...calls.filter((c) => !missed(c))];
  const lines = order.slice(0, SHOW_CALLS).map((c) => {
    const what = missed(c) ? 'звонил, не ответили' : c.incoming === 1 ? 'звонил' : 'звонили вы';
    const times = c.times > 1
      ? `, ${c.times} ${plural(c.times, 'звонок', 'звонка', 'звонков')}` : '';
    return `• ${phoneText(c.phone) ?? c.phone} — ${callTime(c.last_at)}, ${what}${times}`;
  });
  const rest = calls.length - lines.length;
  if (rest > 0) lines.push(`…и ещё ${rest}`);

  return `\nНеразобранные звонки (${calls.length})${facts ? ` — ${facts}` : ''}:\n`
    + `${lines.join('\n')}\nРазобрать: ${siteUrl('/cabinet/funnels?f=calls')}`;
}

type HouseRow = { agent_id: string; telegram_id: number; place: string; gap: HouseGap };

/** Объекты, которые разошлись с house.kg: одной строкой на вид расхождения. */
function housePart(rows: HouseRow[]): string {
  const line = (gap: HouseGap, what: string) => {
    const places = rows.filter((r) => r.gap === gap).map((r) => brief(r.place, 45));
    if (places.length === 0) return null;
    const rest = places.length - 3;
    return `• ${what} (${places.length}): ${places.slice(0, 3).join('; ')}${rest > 0 ? ` и ещё ${rest}` : ''}`;
  };
  return [
    `\nПроверьте с house.kg (${rows.length}):`,
    line('off', 'там снято, у нас на сайте'),
    line('up', 'у нас снято, там висит'),
    line('price', 'разная цена'),
    `Список: ${siteUrl('/cabinet/objects?house=1&src=me')}`,
  ].filter(Boolean).join('\n');
}

/**
 * План недели одной строкой и ссылка, которая сразу открывает «Записать показ».
 *
 * Выше звонков и дел: с него начинается неделя, а в хвосте длинной сводки
 * его первым и отрезало бы. С четверга строка торопит — как и гонка.
 */
function planPart(r: Runner, at: Date): string {
  if (planLeft(r).length === 0) return '\n🏁 План недели выполнен. Отличная работа!';
  const alarm = planAlarm(at);
  const push = alarm === 'last' ? '🔥 Последние дни! ' : alarm === 'soon' ? '🔥 Поднажмите! ' : '';
  return `\n${push}План недели: показы ${r.shows} из ${PLAN.shows}, сделки ${r.deals} из ${PLAN.deals}, `
    + `звонки ${r.out} из ${PLAN.out}. Пройдено ${percent(r.progress)}%.\n`
    + `Провели показ — запишите: ${siteUrl('/cabinet?pokaz=1')}`;
}

/** Забытые после КП: кому позвонить сегодня, с номером и карточкой. */
function forgottenPart(show: Forgotten[], total: number, at: Date, again: boolean): string {
  const lines = show.map((c) => {
    const days = Math.floor((at.getTime() - Date.parse(c.last_at)) / 86_400_000);
    return [
      `• ${brief(c.name, 60)} — «${demandStageTitle('rent', c.stage)}», тишина ${days} ${plural(days, 'день', 'дня', 'дней')}`,
      c.wish ? `   ${brief(c.wish, 80)}` : null,
      c.phone ? `   ${phoneText(c.phone) ?? c.phone}` : null,
      `   ${siteUrl(`/cabinet/requirements/${c.id}`)}`,
    ].filter(Boolean).join('\n');
  });
  const all_ = total > show.length ? `\nВсе: ${siteUrl('/cabinet/requirements?quiet=hot&src=me')}` : '';
  return `\nЗабытые клиенты после КП (${total}) — ${again ? 'сегодня ещё не позвонили' : 'позвоните сегодня'}:\n`
    + `${lines.join('\n')}${all_}\n`
    + 'Запишите на карточке, что ответили: клиент уйдёт из списка, завтра придут следующие.';
}

export type Digest = { agent_id: string; telegram_id: number; body: string };

/**
 * Собрать сводки на сегодня.
 *
 * Берутся только агенты с привязанным ботом: отправлять некуда, а
 * строка «не доставлено» в сводке никому не поможет — задачи агент и
 * так видит в кабинете.
 *
 * Отметка о том, что сводка ушла, ставится ОТДЕЛЬНЫМ вызовом, после
 * отправки: упади отправщик посередине, непосланная сводка должна
 * уйти следующим прогоном, а не считаться доставленной.
 */
export async function dailyDigests(now?: Date, only?: string): Promise<Digest[]> {
  // only — сводка одному агенту по его просьбе: ему утренняя уже ушла, и
  // отметка об этом не должна помешать напоминанию.
  /* Точка отсчёта — доводом, а не только из часов.
     Сводка собирает дела ДО конца бишкекского дня, и тест, ставивший
     задачу «через два часа», после 22:00 получал задачу на завтра и
     падал — не из-за сводки, а из-за часа, в который его запустили.
     Тест, падающий по времени суток, кричит «волк» и приучает
     пропускать красное. Прогон в работе зовёт без довода, как и звал. */
  const at = now ?? new Date();
  const day = bishkekDay(at);
  const bound = endOfBishkekDay(at);
  const iso = at.toISOString();

  const rows = await all<{
    agent_id: string; telegram_id: number; activity_id: string;
    kind: string; body: string | null; due_at: string;
    entity_type: string; title: string | null; path: string | null;
  }>(
    `select a.agent_id, ag.telegram_id, a.id as activity_id, a.kind, a.body,
            a.due_at, a.entity_type,
            case a.entity_type
              when 'object'      then case when ${HAS_MANY_FINDS} then '${MANY_FINDS}'
                else (select o.address from objects o where o.id = a.entity_id) end
              when 'contact'     then (select c.name from contacts c where c.id = a.entity_id)
              when 'requirement' then (select coalesce(c.name, 'клиент') from requirements r
                                         left join contacts c on c.id = r.contact_id
                                        where r.id = a.entity_id)
              when 'deal'        then (select o.address from deals d
                                         join objects o on o.id = d.object_id
                                        where d.id = a.entity_id)
              when 'match'       then (select o.address from matches m
                                         join objects o on o.id = m.object_id
                                        where m.id = a.entity_id)
              when 'mandate'     then (select o.address from mandates md
                                         join objects o on o.id = md.object_id
                                        where md.id = a.entity_id)
            end as title,
            case a.entity_type
              when 'object'      then case when ${HAS_MANY_FINDS} then '/cabinet/activities'
                     else '/cabinet/objects/' || a.entity_id end
              when 'contact'     then '/cabinet/contacts/' || a.entity_id
              when 'requirement' then '/cabinet/requirements/' || a.entity_id
              when 'deal'        then '/cabinet/deals/' || a.entity_id
              when 'match'       then (select '/cabinet/requirements/' || m.requirement_id
                                         from matches m where m.id = a.entity_id)
              when 'mandate'     then (select '/cabinet/objects/' || md.object_id
                                         from mandates md where md.id = a.entity_id)
            end as path
       from activities a
       join agents ag on ag.id = a.agent_id
      where a.kind in ('task', 'showing')
        and a.done = 0
        and a.due_at is not null
        and a.due_at < ?1
        and ag.status = 'approved'
        and ag.telegram_id is not null
        and (?3 is null or a.agent_id = ?3)
        -- Сегодня этому агенту уже писали — второй раз не пишем.
        and (?3 is not null or not exists (
              select 1 from digest_sent d
               where d.agent_id = a.agent_id and d.day = ?2 and d.error is null))
      order by a.agent_id, a.due_at`,
    bound, day, only ?? null,
  );

  // Те же условия, что у колонки «Новые звонки» в воронках: сводка не
  // должна звать разбирать то, чего агент там не найдёт.
  const callRows = await all<WaitingCall>(
    `select c.agent_id, ag.telegram_id, min(c.client_phone) as phone,
            count(*) as times, min(c.started_at) as first_at,
            max(c.started_at) as last_at, max(c.answered) as answered,
            max(c.direction = 'in') as incoming
       from calls c
       join agents ag on ag.id = c.agent_id
      where c.handled_at is null
        and c.client_phone_normalized <> ''
        and not exists (select 1 from contact_phones p
                         where p.phone_normalized = c.client_phone_normalized)
        and ag.status = 'approved'
        and ag.telegram_id is not null
        and (?2 is null or c.agent_id = ?2)
        and (?2 is not null or not exists (
              select 1 from digest_sent d
               where d.agent_id = c.agent_id and d.day = ?1 and d.error is null))
      group by c.agent_id, c.client_phone_normalized
      order by c.agent_id, max(c.started_at) desc`,
    day, only ?? null,
  );

  // Кто отвечает за объект — как у напоминания об актуальности: агент
  // действующего договора, а без договора тот, кто объект завёл.
  const houseRows = await all<HouseRow>(
    `select * from (
       select ag.id as agent_id, ag.telegram_id,
              coalesce(nullif(o.landmark, ''), o.address) as place,
              ${HOUSE_GAP} as gap
         from objects o
         join house_checks hc on hc.object_id = o.id
         join agents ag on ag.id = coalesce(
                (select m.listing_agent_id from mandates m
                  where m.object_id = o.id and m.status = 'active' limit 1),
                o.created_by_agent_id)
        where ag.status = 'approved' and ag.telegram_id is not null
          and (?2 is null or ag.id = ?2)
          and (?2 is not null or not exists (
                select 1 from digest_sent d
                 where d.agent_id = ag.id and d.day = ?1 and d.error is null)))
      where gap is not null
      order by agent_id, place`,
    day, only ?? null,
  );

  // План — у тех, кто в гонке. Не посчитался — сводка уходит без него:
  // звонки и дела важнее.
  const plans = new Map<string, Runner>();
  try {
    for (const r of await weekRunners(at)) plans.set(r.id, r);
  } catch (e) {
    console.error('план недели в сводку', e);
  }

  // Забытые — тоже отдельно: без них сводка всё равно нужна.
  let forgotten: Awaited<ReturnType<typeof forgottenByAgent>> = new Map();
  try {
    forgotten = await forgottenByAgent(at, only);
  } catch (e) {
    console.error('забытые в сводку', e);
  }
  /* Утром трое. В напоминании — сколько осталось до трёх: новые вместо
     сделанных превратили бы его в список без конца. */
  const recall = (id: string): Forgotten[] => {
    const his = forgotten.get(id);
    return his ? his.clients.slice(0, Math.max(0, FORGOTTEN_PER_DAY - (only ? his.done : 0))) : [];
  };

  type Mine = {
    telegram_id: number; tasks: typeof rows; calls: WaitingCall[]; house: HouseRow[];
  };
  const byAgent = new Map<string, Mine>();
  const mine = (r: { agent_id: string; telegram_id: number }): Mine => {
    const had = byAgent.get(r.agent_id);
    if (had) return had;
    const fresh: Mine = { telegram_id: r.telegram_id, tasks: [], calls: [], house: [] };
    byAgent.set(r.agent_id, fresh);
    return fresh;
  };
  for (const r of rows) mine(r).tasks.push(r);
  for (const c of callRows) mine(c).calls.push(c);
  for (const h of houseRows) mine(h).house.push(h);

  // У кого из дел одни забытые или один план — пишем и ему. Напоминание по
  // просьбе ради плана не собираем: просили о делах, а их уже нет.
  if (plans.size > 0 || forgotten.size > 0) {
    const linked = await all<{ agent_id: string; telegram_id: number }>(
      `select ag.id as agent_id, ag.telegram_id from agents ag
        where ag.status = 'approved' and ag.telegram_id is not null
          and (?2 is null or ag.id = ?2)
          and (?2 is not null or not exists (
                select 1 from digest_sent d
                 where d.agent_id = ag.id and d.day = ?1 and d.error is null))`,
      day, only ?? null,
    );
    for (const a of linked) {
      const plan = plans.get(a.agent_id);
      if ((!only && plan && planLeft(plan).length > 0) || recall(a.agent_id).length > 0) mine(a);
    }
  }

  return [...byAgent.entries()].map(([agentId, { telegram_id, tasks, calls, house }]) => {
    // Просроченное — от свежего к старому: недельное ещё можно спасти, а
    // трёхнедельное, скорее всего, пора закрыть.
    const late = tasks.filter((r) => r.due_at < iso).reverse();
    const today = tasks.filter((r) => r.due_at >= iso);

    const line = (r: typeof tasks[number], withDate: boolean) => {
      const what = r.kind === 'showing' ? 'показ' : 'задача';
      const title = r.title ? ` — ${brief(r.title, 60)}` : '';
      const text = r.body ? `\n   ${brief(r.body)}` : '';
      const link = r.path ? `\n   ${siteUrl(r.path)}` : '';
      return `• ${withDate ? callTime(r.due_at) : hhmm(r.due_at)} ${what}${title}${text}${link}`;
    };

    const list = (name: string, all_: typeof tasks, show: number, withDate: boolean) => {
      const lines = all_.slice(0, show).map((r) => line(r, withDate));
      const rest = all_.length - lines.length;
      if (rest > 0) lines.push(`…и ещё ${rest}: ${siteUrl('/cabinet/activities')}`);
      return `\n${name} (${all_.length}):\n${lines.join('\n')}`;
    };

    const parts = [only ? '⏰ Напоминаю, как просили. Что ещё ждёт вас сегодня.'
      : 'Доброе утро! Что ждёт вас сегодня.'];
    const plan = plans.get(agentId);
    if (plan) parts.push(planPart(plan, at));
    if (calls.length > 0) parts.push(callsPart(calls, at));
    const silent = recall(agentId);
    if (silent.length > 0) {
      parts.push(forgottenPart(silent, forgotten.get(agentId)?.clients.length ?? silent.length, at, Boolean(only)));
    }
    if (today.length > 0) parts.push(list('Сегодня', today, SHOW_TODAY, false));
    if (house.length > 0) parts.push(housePart(house));
    if (late.length > 0) parts.push(list('Просрочено', late, SHOW_LATE, true));

    // Последняя страховка: лучше сводка без хвоста, чем никакой.
    let body = parts.join('\n');
    if (body.length > DIGEST_MAX) {
      const cut = body.slice(0, DIGEST_MAX);
      body = `${cut.slice(0, cut.lastIndexOf('\n'))}\n…остальное в кабинете: ${siteUrl('/cabinet')}`;
    }

    // Агент должен знать, что отметку видят: тайная слежка хуже открытой.
    body += '\n\nПрочитали — нажмите кнопку ниже. Некогда — отложите, напомню. '
      + 'Отметку видит администратор.';

    return { agent_id: agentId, telegram_id, body };
  });
}

/** Отметить, что сводка за сегодня ушла. */
export async function markDigestSent(agentIds: string[]): Promise<void> {
  if (agentIds.length === 0) return;
  const day = bishkekDay();
  const at = now();
  // Не «insert or ignore»: агент мог нажать кнопку раньше, чем дошла эта
  // отметка, а прежняя попытка — закончиться отказом.
  await batch(agentIds.map((id) => stmt(
    `insert into digest_sent (agent_id, day, sent_at) values (?, ?, ?)
     on conflict (agent_id, day) do update set error = null`,
    id, day, at,
  )));
}

/** Отметить, что сводка НЕ дошла, и почему. */
export async function markDigestFailed(
  failed: Array<{ agent_id: string; error: string }>,
): Promise<void> {
  if (failed.length === 0) return;
  const day = bishkekDay();
  const at = now();
  await batch(failed.map((f) => stmt(
    `insert into digest_sent (agent_id, day, sent_at, error) values (?, ?, ?, ?)
     on conflict (agent_id, day) do update set error = excluded.error`,
    f.agent_id, day, at, f.error.slice(0, 300),
  )));
}

/**
 * Агент нажал «Прочитал».
 *
 * Кто нажал, решает Telegram, а не данные кнопки: сообщение можно
 * переслать, и отметка от чужого имени была бы хуже отсутствующей.
 * Второе нажатие время не сдвигает — важно, когда прочитали впервые.
 */
export async function markDigestRead(
  telegramId: number, day: string,
): Promise<{ first: boolean; at: string; remind_at: string | null } | null> {
  const who = await one<{ id: string }>(
    `select id from agents where telegram_id = ? and status = 'approved'`, telegramId,
  );
  if (!who) return null;

  const at = now();
  const had = await one<{ read_at: string | null; remind_at: string | null }>(
    'select read_at, remind_at from digest_sent where agent_id = ? and day = ?', who.id, day,
  );
  const remind_at = had?.remind_at ?? null;
  if (had?.read_at) return { first: false, at: had.read_at, remind_at };

  await batch([stmt(
    `insert into digest_sent (agent_id, day, sent_at, read_at) values (?, ?, ?, ?)
     on conflict (agent_id, day) do update
        set read_at = coalesce(digest_sent.read_at, excluded.read_at), error = null`,
    who.id, day, at, at,
  )]);
  return { first: true, at, remind_at };
}

/** Что агент уже отметил за этот день — для кнопок под сводкой. */
export async function digestMarks(
  telegramId: number, day: string,
): Promise<{ read_at: string | null; remind_at: string | null } | null> {
  return one<{ read_at: string | null; remind_at: string | null }>(
    `select d.read_at, d.remind_at from agents a
       left join digest_sent d on d.agent_id = a.id and d.day = ?2
      where a.telegram_id = ?1 and a.status = 'approved'`,
    telegramId, day,
  );
}

/**
 * Агент попросил напомнить позже. Новая просьба заменяет прежнюю.
 *
 * Возвращает false, если этот Telegram ни к кому не привязан.
 */
export async function remindDigestAt(
  telegramId: number, day: string, at: string,
): Promise<boolean> {
  const done = await run(
    `insert into digest_sent (agent_id, day, sent_at, remind_at)
     select id, ?2, ?3, ?4 from agents where telegram_id = ?1 and status = 'approved'
     on conflict (agent_id, day) do update set remind_at = excluded.remind_at`,
    telegramId, day, now(), at,
  );
  return done > 0;
}

/**
 * Забрать напоминания, которым пора.
 *
 * Просьба снимается ДО отправки, одним запросом: прогон раз в пять минут
 * может наложиться на предыдущий, а два одинаковых напоминания подряд
 * отучают читать оба.
 */
export async function takeDueReminders(
  at: string = now(),
): Promise<Array<{ agent_id: string; telegram_id: number }>> {
  return all<{ agent_id: string; telegram_id: number }>(
    `update digest_sent set remind_at = null, reminded_at = ?1
      where remind_at is not null and remind_at <= ?1
        and agent_id in (select id from agents
                          where status = 'approved' and telegram_id is not null)
      returning agent_id, (select telegram_id from agents a
                            where a.id = digest_sent.agent_id) as telegram_id`,
    at,
  );
}
