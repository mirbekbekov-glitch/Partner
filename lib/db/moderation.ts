import 'server-only';
import { all, batch, now, one, run, stmt } from './sql';
import { auditStmt } from './audit';
import { Forbidden, NotFound } from './errors';
import { siteUrl } from '../site';
import { tellAgentApproved } from './agents';

/**
 * Модерация новичков из Telegram: кто ждёт одобрения и кто вправе решать.
 *
 * Зачем в боте то, что уже есть в кабинете. Регистрация агента — это
 * ожидание живого человека: пока админ не откроет кабинет, новичок не
 * может работать. Кабинет открывают раз в день, чат читают постоянно.
 * Решение в один тап там, где пришло извещение, сокращает ожидание с
 * суток до минут — это и есть вся затея.
 *
 * ГРАНИЦА БЕЗОПАСНОСТИ. Остальной площадке права даёт сессия
 * (requireAdmin в agents.ts). У обработчика бота сессии нет вовсе:
 * Telegram присылает идентификатор отправителя, а не cookie. Поэтому
 * здесь своя проверка, и она обязана быть не слабее:
 *
 *   — решать может только агент с role = 'admin' И status = 'approved';
 *   — он опознаётся по telegram_id, который приходит ОТ Telegram, а не
 *     от человека, и подделать его нельзя;
 *   — решение допускается ТОЛЬКО по агенту в состоянии 'pending'.
 *
 * Последнее ограничение несущее. Из чата нельзя заблокировать
 * работающего агента, разжаловать админа или тронуть кого угодно, кроме
 * новичка в очереди: кнопка под извещением решает ровно тот вопрос, под
 * которым нарисована, и никакой другой. Полная админка остаётся в
 * кабинете, за сессией.
 */

export type PendingNotice = {
  agent_id: string;
  body: string;
};

/** Кому уходят извещения: админы с привязанным Telegram. */
export async function moderationAdmins(): Promise<number[]> {
  const rows = await all<{ telegram_id: number }>(
    `select telegram_id from agents
      where role = 'admin' and status = 'approved' and telegram_id is not null`,
  );

  return rows
    .map((row) => Number(row.telegram_id))
    .filter((id) => Number.isFinite(id) && id !== 0);
}

/** Строка анкеты, по которой решают, можно ли показывать заявку админу. */
export type Application = {
  full_name: string;
  email: string | null;
  phone: string | null;
  telegram_user: string | null;
  instagram: string | null;
  avatar_key: string | null;
};

/**
 * Чего не хватает в анкете. Пусто — заявку можно показывать админу.
 *
 * ОДНО место на весь проект, где записано это правило: его спрашивает и
 * кабинет новичка («заявка ещё не ушла, нужно вот это»), и выборка
 * извещений. Разъехавшись, они дали бы худшее из возможного — человек
 * видит «всё заполнено», а заявка не уходит, и никто не понимает почему.
 *
 * Что обязательно: имя, телефон, снимок и ХОТЯ БЫ ОДНА сеть — Telegram
 * или Instagram, на выбор. Требовать именно Telegram значило бы запереть
 * часть настоящих агентов; не требовать ничего — одобрять незнакомого
 * человека по одной почте, то есть вслепую. Обе сети заполнить можно, и
 * это лучше: проверять удобнее.
 *
 * Снимок обязателен по решению владельца: агент показывается клиенту на
 * карточке объекта, и площадка без лиц выглядит как доска объявлений, а
 * не как агентство. Он же — самая быстрая проверка при одобрении.
 *
 * Имя считается незаполненным, пока оно совпадает с почтой. Так агент и
 * заводится при первом входе — строка создаётся по адресу почты, и в
 * поле имени стоит он же. Это не имя, и показывать такую заявку админу
 * незачем: в ней нет ничего, чего он не видел бы в самом адресе.
 */
export function applicationGaps(agent: Application): string[] {
  const gaps: string[] = [];

  const name = (agent.full_name ?? '').trim().toLowerCase();
  const mail = (agent.email ?? '').trim().toLowerCase();
  if (!name || (mail && name === mail)) gaps.push('имя');

  if (!(agent.phone ?? '').trim()) gaps.push('телефон');

  if (!(agent.avatar_key ?? '').trim()) gaps.push('снимок');

  if (!(agent.telegram_user ?? '').trim() && !(agent.instagram ?? '').trim()) {
    gaps.push('Telegram или Instagram');
  }

  return gaps;
}

/**
 * Новички, о которых ещё не говорили и чья анкета заполнена.
 *
 * Отбор по готовности делает applicationGaps, а не условие в запросе, и
 * это намеренно: правило одно, место одно. Ожидающих единицы, читать их
 * целиком ничего не стоит.
 *
 * Контакты уходят ССЫЛКАМИ. Смысл извещения в том, чтобы до решения
 * можно было посмотреть, кто это: ник, который надо переписывать руками
 * в другое приложение, этой задачи не решает — его не откроют, и
 * одобрять будут всё так же вслепую.
 */
export async function pendingAgents(): Promise<PendingNotice[]> {
  const rows = await all<{
    id: string; full_name: string; email: string | null; phone: string | null;
    telegram_user: string | null; instagram: string | null;
    avatar_key: string | null; created_at: string;
  }>(
    `select id, full_name, email, phone, telegram_user, instagram,
            avatar_key, created_at
       from agents
      where status = 'pending' and pending_notified_at is null
      order by created_at`,
  );

  return rows
    .filter((row) => applicationGaps(row).length === 0)
    .map((row) => ({
      agent_id: row.id,
      body: [
        'Новый агент ждёт одобрения',
        `Имя: ${row.full_name}`,
        `Телефон: ${row.phone}`,
        row.telegram_user ? `Telegram: https://t.me/${row.telegram_user}` : null,
        row.instagram ? `Instagram: https://instagram.com/${row.instagram}` : null,
        `Почта: ${row.email ?? 'не указана'}`,
        // Снимок ссылкой, как и сети: лицо отвечает на вопрос «кто это»
        // быстрее всего, и открывать ради него кабинет не нужно.
        `Снимок: ${siteUrl(`/photos/${row.avatar_key}`)}`,
        '',
        'Посмотрите профили, прежде чем решать.',
      ].filter(Boolean).join('\n'),
    }));
}

/** Отметка об извещении. Ставится ПОСЛЕ удачной отправки хотя бы одному. */
export async function markAgentNoticed(agentId: string): Promise<void> {
  await run('update agents set pending_notified_at = ? where id = ?', now(), agentId);
}

/**
 * Убрать брошенные заявки.
 *
 * Человек вошёл по почте, увидел анкету, закрыл вкладку и не вернулся.
 * Строка агента при этом уже заведена — она создаётся при первом входе, —
 * и остаётся лежать навсегда. За год таких накопятся десятки: пустые
 * имена (адрес почты вместо имени), ни телефона, ни снимка. Админ их не
 * видел ни разу, потому что извещение по незаполненной анкете не
 * уходит, — то есть это не очередь на рассмотрение, а мусор.
 *
 * Что считается брошенным — три условия разом, и каждое несущее:
 *
 *   1. анкета НЕ заполнена. Заполненная заявка ждёт админа, а не
 *      человека: убирать её значило бы решать за админа молчанием;
 *   2. извещение НЕ отправлялось. Если админ её видел, вопрос его, и
 *      расписание не вправе закрывать его за него;
 *   3. прошёл месяц. Срок намеренно длинный: человек мог уехать, забыть,
 *      ждать документов.
 *
 * Удаление, а не блокировка. Заблокированная строка осталась бы в списке
 * агентов и мозолила глаза ровно так же, а её адрес почты продолжал бы
 * занимать место: на него действует UNIQUE, и человек, решивший прийти
 * снова, упёрся бы в «доступ закрыт» вместо чистой регистрации.
 *
 * Удаляется ПО ОДНОЙ и в своей транзакции: если за агентом что-то
 * записано (объект, контакт, мандат), внешние ключи стоят на restrict, и
 * такая строка не удалится. Это и нужно — она уже не брошенная заявка, а
 * чья-то работа. Одна такая не должна рушить уборку остальных.
 */
export async function sweepAbandonedApplications(days = 30): Promise<number> {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  const stale = await all<Application & { id: string }>(
    `select id, full_name, email, phone, telegram_user, instagram, avatar_key
       from agents
      where status = 'pending'
        and pending_notified_at is null
        and created_at < ?`,
    cutoff,
  );

  let removed = 0;

  for (const row of stale) {
    if (applicationGaps(row).length === 0) continue;

    try {
      await batch([
        // Запись В ТОМ ЖЕ батче, что и удаление: иначе в журнале осталась
        // бы запись об уборке, которой не было.
        auditStmt('agents', row.id, 'delete', null, {
          status: { from: 'pending', to: null },
          reason: { from: null, to: 'анкета не заполнена больше месяца' },
        }),
        stmt(`delete from agents where id = ? and status = 'pending'`, row.id),
      ]);
      removed++;
    } catch {
      // За агентом что-то записано — значит, это уже не брошенная заявка.
      // Пропускаем молча: разбираться с такой строкой должен человек.
    }
  }

  return removed;
}

export type Decision = 'approve' | 'reject';

export type DecisionResult = {
  /** Имя новичка — для текста, который заменит кнопки. */
  name: string;
  /** Имя решившего: второй админ должен видеть, кто закрыл вопрос. */
  by: string;
  decision: Decision;
  /**
   * Почему письмо об одобрении не ушло, если не ушло.
   *
   * Говорим об этом админу прямо в чате: он нажал «Одобрить» и считает,
   * что человек уже знает. Если письмо не дошло, знать об этом должен
   * хотя бы тот, кто решал, — иначе одобренный продолжит ждать, а все
   * будут уверены, что ему сказали.
   */
  mail_failed: string | null;
};

/**
 * Решение по новичку, принятое из чата.
 *
 * Отказ — это 'blocked', а не удаление: запись о том, что человек
 * приходил и получил отказ, нужна, иначе он зарегистрируется снова, и
 * админ будет решать тот же вопрос заново, не помня первого раза.
 *
 * Повторное нажатие (второй админ или тот же, дважды) получает Conflict
 * через NotFound: агента в состоянии 'pending' уже нет. Так и должно
 * быть — вопрос закрыт, и переигрывать его кнопкой нельзя.
 */
export async function decideAgent(
  agentId: string, byTelegramId: number, decision: Decision,
): Promise<DecisionResult> {
  const admin = await one<{ id: string; full_name: string }>(
    `select id, full_name from agents
      where telegram_id = ? and role = 'admin' and status = 'approved'`,
    byTelegramId,
  );
  if (!admin) throw new Forbidden('Решать по заявкам может только администратор площадки');

  const target = await one<{ id: string; full_name: string }>(
    `select id, full_name from agents where id = ? and status = 'pending'`,
    agentId,
  );
  if (!target) throw new NotFound('Этот вопрос уже закрыт');

  const status = decision === 'approve' ? 'approved' : 'blocked';
  const at = now();

  await batch([
    stmt(
      // Состояние в условии не для красоты: между чтением и записью мог
      // успеть второй админ, и тогда его решение переписывать нельзя.
      `update agents set status = ?, updated_at = ? where id = ? and status = 'pending'`,
      status, at, agentId,
    ),
    auditStmt('agents', agentId, 'update', admin.id, {
      status: { from: 'pending', to: status },
      // Канал в журнале нужен: решение из чата и решение из кабинета
      // проходят разные проверки прав, и различать их потом важно.
      via: { from: null, to: 'telegram' },
    }),
  ]);

  // Письмо ПОСЛЕ записи: доступ уже открыт, и неудачная отправка его не
  // отменяет. Отклонённому не пишем — отказ молчанием мягче, а главное,
  // писать «вам отказано» человеку, который, возможно, ошибся адресом,
  // незачем.
  const mailFailed = decision === 'approve'
    ? await tellAgentApproved(await one<{ email: string | null; full_name: string }>(
        'select email, full_name from agents where id = ?', agentId,
      ) ?? { email: null, full_name: target.full_name })
    : null;

  return { name: target.full_name, by: admin.full_name, decision, mail_failed: mailFailed };
}
