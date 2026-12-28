import 'server-only';
import { all, now, one, run } from './sql';
import { bishkekDay, hhmm } from './digest';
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

export async function teamDigest(day = bishkekDay(), at = new Date()): Promise<string> {
  const iso = at.toISOString();

  const [people, free] = await Promise.all([
    all<{
      name: string; linked: number;
      sent_at: string | null; read_at: string | null; error: string | null;
      remind_at: string | null; reminded_at: string | null;
      calls: number; late: number;
      calls_before: number; calls_today: number; tasks_before: number; tasks_today: number;
    }>(
      `select coalesce(nullif(trim(a.full_name), ''), a.email, 'Без имени') as name,
              a.telegram_id is not null as linked,
              d.sent_at, d.read_at, d.error, d.remind_at, d.reminded_at,
              (select count(distinct c.client_phone_normalized) from calls c
                where c.agent_id = a.id and c.handled_at is null
                  and c.client_phone_normalized <> ''
                  and not exists (select 1 from contact_phones p
                                   where p.phone_normalized = c.client_phone_normalized)) as calls,
              (select count(*) from activities t
                where t.agent_id = a.id and t.done = 0 and t.kind in ('task', 'showing')
                  and t.due_at is not null and t.due_at < ?2) as late,
              (select count(distinct c.client_phone_normalized) from calls c
                where c.handled_by = a.id and c.handled_at >= ?3 and c.handled_at < ?4) as calls_before,
              (select count(distinct c.client_phone_normalized) from calls c
                where c.handled_by = a.id and c.handled_at >= ?4) as calls_today,
              (select count(*) from activities t
                where t.agent_id = a.id and t.done = 1 and t.kind in ('task', 'showing')
                  and t.done_at >= ?3 and t.done_at < ?4) as tasks_before,
              (select count(*) from activities t
                where t.agent_id = a.id and t.done = 1 and t.kind in ('task', 'showing')
                  and t.done_at >= ?4) as tasks_today
         from agents a
         left join digest_sent d on d.agent_id = a.id and d.day = ?1
        where a.status = 'approved' and a.role = 'agent'`,
      day, iso, dayStart(day, 1), dayStart(day),
    ),
    one<{ count: number; oldest: string | null }>(
      `select count(*) as count, min(created_at) as oldest from requests
        where status = 'new' and agent_id is null`,
    ),
  ]);

  // Сверху — у кого больше всего ждёт.
  people.sort((a, b) => (b.calls + b.late) - (a.calls + a.late)
    || a.name.localeCompare(b.name, 'ru'));

  const done = (c: number, t: number) => (c + t === 0 ? 'ничего' : [
    c > 0 ? n(c, 'звонок', 'звонка', 'звонков') : null,
    t > 0 ? n(t, 'задача', 'задачи', 'задач') : null,
  ].filter(Boolean).join(', '));

  const state = (p: typeof people[number]) => {
    const later = p.remind_at ? `, просил напомнить в ${hhmm(p.remind_at)}` : '';
    if (p.read_at) return `✅ прочитал в ${hhmm(p.read_at)}${later}`;
    if (!p.linked) return '⚠️ Telegram не привязан';
    if (p.error) return '⚠️ сводка не дошла';
    if (p.remind_at) return `⏰ отложил до ${hhmm(p.remind_at)}`;
    if (p.reminded_at) return `🕓 напомнили в ${hhmm(p.reminded_at)}, ещё не отметил`;
    if (p.sent_at) return `🕓 получил в ${hhmm(p.sent_at)}, ещё не отметил`;
    return 'сводки не было: утром ничего не ждало';
  };

  const busy = (p: typeof people[number]) => Boolean(p.sent_at)
    || p.calls + p.late + p.calls_before + p.calls_today + p.tasks_before + p.tasks_today > 0;

  const lines = people.filter(busy).map((p) => [
    `${p.name} — ${state(p)}`,
    `   ждёт: ${n(p.calls, 'звонок', 'звонка', 'звонков')}, просрочено ${n(p.late, 'задача', 'задачи', 'задач')}`,
    `   разобрал вчера: ${done(p.calls_before, p.tasks_before)}; сегодня: ${done(p.calls_today, p.tasks_today)}`,
  ].join('\n'));

  const idle = people.filter((p) => !busy(p));
  const unlinked = idle.filter((p) => !p.linked).map((p) => p.name);
  const quiet = idle.filter((p) => p.linked).map((p) => p.name);

  const [, month, date] = day.split('-');
  const parts = [`Команда, ${date}.${month} (обновлено в ${hhmm(iso)})`];
  if (lines.length > 0) parts.push(lines.join('\n\n'));
  if (quiet.length > 0) parts.push(`Ничего не ждёт: ${quiet.join(', ')}`);
  if (unlinked.length > 0) parts.push(`Дел нет, но Telegram не привязан: ${unlinked.join(', ')}`);

  if (free && free.count > 0 && free.oldest) {
    const days = Math.floor((at.getTime() - Date.parse(free.oldest)) / 86_400_000);
    parts.push(`Заявки, которые никто не взял: ${free.count}${
      days > 0 ? `, самая старая ждёт ${n(days, 'день', 'дня', 'дней')}` : ''}\n${siteUrl('/cabinet/requests')}`);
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
