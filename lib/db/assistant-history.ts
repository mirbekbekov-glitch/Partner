import 'server-only';
import { all, newId, now, run } from './sql';
import { requireAgent } from './session';

/**
 * История обращений к ассистентам: подбор, вопрос по базе, оценка.
 *
 * Зачем она и почему хранится именно вопрос, а не ответ — в миграции
 * db/d1/0035_assistant_history.sql.
 *
 * СВОЯ ИСТОРИЯ — ТОЛЬКО СВОЯ. Ни одна функция здесь не принимает «чья»:
 * агент берётся из сессии, и другого способа нет. Это не вежливость к
 * приватности, а инвариант: история поиска говорит о человеке больше,
 * чем его объекты — кого он ищет, сколько раз возвращался, чего не
 * нашёл. Админу она не видна так же, как и всем.
 *
 * И УДАЛИТЬ СВОЮ АГЕНТ МОЖЕТ. Журнал своей работы, который нельзя
 * стереть, — это не удобство, а слежка; раз мы его ведём, выключатель
 * обязателен.
 */

export const SURFACES = ['pick', 'ask', 'value'] as const;

export type Surface = (typeof SURFACES)[number];

export type HistoryItem = {
  id: string;
  phrase: string;
  /** Условия, которых нет во фразе: режим подбора, город оценки. */
  extra: string;
  href: string;
  asked: number;
  last_at: string;
};

/**
 * Сколько вопросов держим на одного агента и ассистента.
 *
 * Двадцать — предел не хранения, а внимания: список сбоку, который
 * приходится прокручивать, перестаёт быть списком последних. Лишнее
 * удаляется при записи, а не раз в сутки расписанием: иначе между
 * прогонами список разрастался бы и всё равно показывал двадцать строк.
 */
const KEEP = 20;

export function surfaceOf(raw: unknown): Surface | null {
  return SURFACES.find((s) => s === raw) ?? null;
}

/**
 * Записать заданный вопрос.
 *
 * Повторный тот же вопрос поднимает строку и увеличивает счётчик — не
 * создаёт вторую. Это и делает запись при отрисовке безопасной:
 * обновление страницы и возврат «назад» историю не засоряют.
 *
 * Ошибка записи НЕ роняет ответ: агент спрашивал не историю. Поэтому
 * вызов обёрнут в try/catch на стороне страницы, а здесь ничего не
 * глотается — настоящая ошибка должна быть видна в журнале.
 */
export async function recordAsk(entry: {
  surface: Surface;
  phrase: string;
  extra?: string;
  href: string;
}): Promise<void> {
  const me = await requireAgent();
  const phrase = entry.phrase.trim().slice(0, 300);
  if (phrase === '') return;

  const extra = (entry.extra ?? '').trim().slice(0, 120);
  const at = now();

  await run(
    `insert into assistant_history
       (id, agent_id, surface, phrase, extra, href, asked, first_at, last_at)
     values (?, ?, ?, ?, ?, ?, 1, ?, ?)
     on conflict (agent_id, surface, phrase, extra) do update
        set asked = asked + 1, last_at = excluded.last_at, href = excluded.href`,
    newId(), me.id, entry.surface, phrase, extra, entry.href.slice(0, 500), at, at,
  );

  // Обрезка списка. Удаляется только своё и только у этого ассистента:
  // чужая история не затрагивается ни при какой ошибке в условии.
  await run(
    `delete from assistant_history
      where agent_id = ?1 and surface = ?2
        and id not in (
          select id from assistant_history
           where agent_id = ?1 and surface = ?2
           order by last_at desc limit ?3)`,
    me.id, entry.surface, KEEP,
  );
}

/**
 * Мои последние вопросы к этому ассистенту.
 *
 * По умолчанию ВСЁ, что хранится, а не часть. Показывать двенадцать из
 * двадцати значило бы, что восемь строк существуют, но агенту не видны
 * и поштучно не удаляются — а удалить можно только то, что видно.
 */
export async function historyOf(surface: Surface, limit = KEEP): Promise<HistoryItem[]> {
  const me = await requireAgent();
  return all<HistoryItem>(
    `select id, phrase, extra, href, asked, last_at
       from assistant_history
      where agent_id = ? and surface = ?
      order by last_at desc
      limit ?`,
    me.id, surface, Math.min(limit, KEEP),
  );
}

/**
 * Забыть один вопрос.
 *
 * Условие по agent_id стоит В ЗАПРОСЕ, а не проверкой до него: идентификатор
 * приходит из браузера, и единственная защита, которую нельзя обойти
 * порядком вызовов, — та, что сидит в самом delete.
 */
export async function forgetAsk(id: string): Promise<void> {
  const me = await requireAgent();
  await run(
    'delete from assistant_history where id = ? and agent_id = ?',
    id, me.id,
  );
}

/** Забыть всю свою историю у этого ассистента. */
export async function clearHistory(surface: Surface): Promise<void> {
  const me = await requireAgent();
  await run(
    'delete from assistant_history where agent_id = ? and surface = ?',
    me.id, surface,
  );
}
