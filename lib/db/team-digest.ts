import 'server-only';
import { all, now, one, run } from './sql';
import { bishkekDay, hhmm } from './digest';
import { forgottenByAgent } from './forgotten';
import { requireAdmin } from './session';
import { siteUrl } from '@/lib/site';
import { plural } from '@/lib/plural';

/**
 * СВОДКА ПО КОМАНДЕ — администратору.
 *
 * Агент получает утром своё, а у кого копится, не видел никто. Здесь одна
 * строка на человека: прочитал ли сводку, сколько ждёт и сколько разобрал.
 *
 * Сообщение ОДНО на день и переписывается на месте: по нажатию агента и по
 * кнопке «Обновить». Новое на каждую отметку превратило бы отчёт в поток.
 *
 * Имён клиентов и номеров здесь нет намеренно: это счёт, а не выписка.
 */

/** Начало бишкекских суток, отступив back дней, в UTC. */
function dayStart(day: string, back = 0): string {
  return new Date(Date.parse(`${day}T00:00:00+06:00`) - back * 86_400_000).toISOString();
}

const n = (count: number, one_: string, few: string, many: string) =>
  `${count} ${plural(count, one_, few, many)}`;

/** Что со сводкой у человека: слова для бота, тон — для таблицы. */
export type TeamState = { text: string; tone: 'ok' | 'warn' | 'info' | 'muted' };

export type TeamPerson = {
  id: string; name: string; linked: boolean;
  /** Есть что показать: ждёт, разобрал или получал сводку. */
  busy: boolean;
  state: TeamState;
  calls: number; late: number;
  /** Забыты после КП, и скольких забытых сегодня вспомнил. */
  forgotten: number; recalled: number;
  callsBefore: number; callsToday: number; tasksBefore: number; tasksToday: number;
};

export type TeamDay = {
  day: string; at: string; people: TeamPerson[];
  free: { count: number; days: number };
};

/** Разобранное словами: «3 звонка, 2 задачи» или null, если ничего. */
export function doneText(calls: number, tasks: number): string | null {
  return [
    calls > 0 ? n(calls, 'звонок', 'звонка', 'звонков') : null,
    tasks > 0 ? n(tasks, 'задача', 'задачи', 'задач') : null,
  ].filter(Boolean).join(', ') || null;
}

/** Утренняя сводка уходит в 09:04; до этого её отсутствие — не новость. */
const SENT_BY = '09:10';

/**
 * Команда за день — одни числа и для сообщения бота, и для дашборда.
 *
 * Прав здесь нет: зовёт и расписание. Странице — teamToday().
 *
 * Звонки и дела считаются сгруппировано, одним проходом по индексу.
 * Подзапросом на каждого агента это были 412 тысяч прочитанных строк и
 * почти секунда — на каждое открытие дашборда.
 */
export async function teamDay(day = bishkekDay(), at = new Date()): Promise<TeamDay> {
  const iso = at.toISOString();

  const [rows, free, silent] = await Promise.all([
    all<{
      id: string; name: string; linked: number;
      sent_at: string | null; read_at: string | null; error: string | null;
      remind_at: string | null; reminded_at: string | null;
      calls: number; late: number;
      calls_before: number; calls_today: number; tasks_before: number; tasks_today: number;
    }>(
      `with waiting as (
         select c.agent_id as id, count(distinct c.client_phone_normalized) as n
           from calls c
          where c.handled_at is null and c.client_phone_normalized <> ''
            and not exists (select 1 from contact_phones p
                             where p.phone_normalized = c.client_phone_normalized)
          group by c.agent_id
       ), handled as (
         select c.handled_by as id,
                count(distinct case when c.handled_at < ?4 then c.client_phone_normalized end) as before,
                count(distinct case when c.handled_at >= ?4 then c.client_phone_normalized end) as today
           from calls c where c.handled_at >= ?3
          group by c.handled_by
       ), tasks as (
         select t.agent_id as id,
                sum(t.done = 0 and t.due_at is not null and t.due_at < ?2) as late,
                sum(t.done = 1 and t.done_at >= ?3 and t.done_at < ?4) as before,
                sum(t.done = 1 and t.done_at >= ?4) as today
           from activities t where t.kind in ('task', 'showing')
          group by t.agent_id
       )
       select a.id, coalesce(nullif(trim(a.full_name), ''), a.email, 'Без имени') as name,
              a.telegram_id is not null as linked,
              d.sent_at, d.read_at, d.error, d.remind_at, d.reminded_at,
              coalesce(w.n, 0) as calls, coalesce(t.late, 0) as late,
              coalesce(h.before, 0) as calls_before, coalesce(h.today, 0) as calls_today,
              coalesce(t.before, 0) as tasks_before, coalesce(t.today, 0) as tasks_today
         from agents a
         left join waiting w on w.id = a.id
         left join handled h on h.id = a.id
         left join tasks t on t.id = a.id
         left join digest_sent d on d.agent_id = a.id and d.day = ?1
        where a.status = 'approved' and a.role = 'agent'`,
      day, iso, dayStart(day, 1), dayStart(day),
    ),
    one<{ count: number; oldest: string | null }>(
      `select count(*) as count, min(created_at) as oldest from requests
        where status = 'new' and agent_id is null`,
    ),
    // Не посчиталось — сводка уходит без этой строки: звонки важнее.
    forgottenByAgent(at).catch((e) => {
      console.error('забытые по команде', e);
      return new Map() as Awaited<ReturnType<typeof forgottenByAgent>>;
    }),
  ]);

  const state = (p: typeof rows[number]): TeamState => {
    const later = p.remind_at ? `, просил напомнить в ${hhmm(p.remind_at)}` : '';
    if (p.read_at) return { text: `прочитал в ${hhmm(p.read_at)}${later}`, tone: 'ok' };
    if (!p.linked) return { text: 'Telegram не привязан', tone: 'warn' };
    if (p.error) return { text: 'сводка не дошла', tone: 'warn' };
    if (p.remind_at) return { text: `отложил до ${hhmm(p.remind_at)}`, tone: 'info' };
    if (p.reminded_at) return { text: `напомнили в ${hhmm(p.reminded_at)}, ещё не отметил`, tone: 'info' };
    if (p.sent_at) return { text: `получил в ${hhmm(p.sent_at)}, ещё не отметил`, tone: 'info' };
    if (day === bishkekDay(at) && hhmm(iso) < SENT_BY) return { text: 'сводка придёт в 09:04', tone: 'muted' };
    return { text: 'сводки сегодня не было', tone: 'muted' };
  };

  const people = rows.map((p): TeamPerson => ({
    id: p.id, name: p.name, linked: p.linked === 1,
    forgotten: silent.get(p.id)?.clients.length ?? 0,
    recalled: silent.get(p.id)?.done ?? 0,
    busy: Boolean(p.sent_at) || (silent.get(p.id)?.clients.length ?? 0) > 0 || p.calls + p.late + p.calls_before + p.calls_today
      + p.tasks_before + p.tasks_today > 0,
    state: state(p), calls: p.calls, late: p.late,
    callsBefore: p.calls_before, callsToday: p.calls_today,
    tasksBefore: p.tasks_before, tasksToday: p.tasks_today,
  // Сверху — у кого больше всего ждёт.
  })).sort((a, b) => (b.calls + b.late) - (a.calls + a.late) || a.name.localeCompare(b.name, 'ru'));

  return {
    day, at: iso, people,
    free: {
      count: free?.count ?? 0,
      days: free?.oldest ? Math.floor((at.getTime() - Date.parse(free.oldest)) / 86_400_000) : 0,
    },
  };
}

/** То же для страницы: за воротами, только администратору. */
export async function teamToday(): Promise<TeamDay> {
  await requireAdmin();
  return teamDay();
}

const MARK: Record<TeamState['tone'], string> = { ok: '✅ ', warn: '⚠️ ', info: '🕓 ', muted: '' };

export async function teamDigest(day = bishkekDay(), at = new Date()): Promise<string> {
  const team = await teamDay(day, at);
  const { people, free } = team;

  const lines = people.filter((p) => p.busy).map((p) => [
    `${p.name} — ${MARK[p.state.tone]}${p.state.text}`,
    `   ждёт: ${n(p.calls, 'звонок', 'звонка', 'звонков')}, просрочено ${n(p.late, 'задача', 'задачи', 'задач')}`,
    p.forgotten + p.recalled > 0
      ? `   забыто после КП: ${p.forgotten}, вспомнил сегодня: ${p.recalled}` : null,
    `   разобрал вчера: ${doneText(p.callsBefore, p.tasksBefore) ?? 'ничего'}; сегодня: ${doneText(p.callsToday, p.tasksToday) ?? 'ничего'}`,
  ].filter(Boolean).join('\n'));

  const idle = people.filter((p) => !p.busy);
  const unlinked = idle.filter((p) => !p.linked).map((p) => p.name);
  const quiet = idle.filter((p) => p.linked).map((p) => p.name);

  const [, month, date] = day.split('-');
  const parts = [`Команда, ${date}.${month} (обновлено в ${hhmm(team.at)})`];
  if (lines.length > 0) parts.push(lines.join('\n\n'));
  if (quiet.length > 0) parts.push(`Ничего не ждёт: ${quiet.join(', ')}`);
  if (unlinked.length > 0) parts.push(`Дел нет, но Telegram не привязан: ${unlinked.join(', ')}`);

  if (free.count > 0) {
    parts.push(`Заявки, которые никто не взял: ${free.count}${
      free.days > 0 ? `, самая старая ждёт ${n(free.days, 'день', 'дня', 'дней')}` : ''}\n${siteUrl('/cabinet/requests')}`);
  }

  const body = parts.join('\n\n');
  return body.length > 3900 ? `${body.slice(0, 3900)}…` : body;
}

/** Запомнить, какое сообщение обновлять. */
export async function keepTeamDigest(chatId: number, day: string, messageId: number): Promise<void> {
  await run(
    `insert into team_digest (chat_id, day, message_id, created_at) values (?, ?, ?, ?)
     on conflict (chat_id, day) do update set message_id = excluded.message_id`,
    chatId, day, messageId, now(),
  );
}

/** Сообщения этого дня, которые надо переписать. */
export async function teamDigestMessages(
  day: string,
): Promise<Array<{ chat_id: number; message_id: number }>> {
  // Только тем, кто администратор СЕЙЧАС: снятому с роли сводка по
  // команде больше не обновляется.
  return all<{ chat_id: number; message_id: number }>(
    `select t.chat_id, t.message_id from team_digest t
       join agents a on a.telegram_id = t.chat_id
      where t.day = ? and a.role = 'admin' and a.status = 'approved'`,
    day,
  );
}
