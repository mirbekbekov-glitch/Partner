import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import { env } from 'cloudflare:workers';
import type { Anchor } from './anchor';
import { lostConnection } from './errors';

/**
 * Доступ к D1 и общие помощники запросов.
 *
 * Весь проект ходит в базу ТОЛЬКО отсюда. Это не стилистическое правило:
 * нормализация телефонов, журнал действий и проверки инвариантов живут в
 * коде, и запись мимо этого слоя их обойдёт. В Postgres от такого защищала
 * сама база; здесь защищает то, что другого пути к привязке нет.
 */

/** Привязка базы. Имя совпадает с cloudflare.config.ts. */
export function db(): D1Database {
  const binding = (env as unknown as { DB?: D1Database }).DB;
  if (!binding) {
    throw new Error(
      'Нет привязки D1 «DB». Она описана в cloudflare.config.ts и создаётся '
      + 'командой npx cf d1 create.',
    );
  }
  return binding;
}

/**
 * Сессия D1 текущего запроса, если она открыта.
 *
 * База живёт в одном месте (Калифорния), а агенты — в Бишкеке, и каждый
 * запрос летел через океан: около 150 мс, а запросов на страницу десятки.
 * Реплики чтения стоят рядом с читателем и отвечают за десятки
 * миллисекунд — но отстают от первоисточника на доли секунды.
 *
 * Отставание лечит «закладка»: у каждого запроса в сессии есть метка
 * состояния базы, и реплика не ответит, пока не догонит её. Закладка
 * последнего ответа уезжает человеку в cookie и возвращается со
 * следующим запросом — поэтому СВОЮ запись он видит всегда, даже если
 * соседняя реплика о ней ещё не слышала.
 *
 * Хранится в контексте выполнения, а не в переменной модуля: Worker
 * обслуживает несколько запросов разом, и общая переменная перепутала бы
 * их закладки — то есть показала бы одному человеку гарантии другого.
 */
const sessions = new AsyncLocalStorage<{ s: D1DatabaseSession }>();

/** Чем выполнять запрос: сессией этого запроса или самой привязкой. */
function conn(): Pick<D1Database, 'prepare' | 'batch'> {
  return sessions.getStore()?.s ?? db();
}

/**
 * Выполнить работу в сессии D1 и вернуть закладку последнего ответа.
 *
 * Закладка может прийти пустой: если за весь запрос в базу не ходили,
 * метке состояния взяться неоткуда.
 *
 * Если платформа сессий не знает (старый локальный прогон), работа идёт
 * прежним путём, без реплик. Падать тут нельзя: это оптимизация, а не
 * условие работы кабинета.
 */
export async function withSession<T>(
  anchor: Anchor,
  work: () => Promise<T>,
): Promise<{ value: T; bookmark: string | null }> {
  const binding = db();
  if (typeof binding.withSession !== 'function') {
    return { value: await work(), bookmark: null };
  }

  const s = binding.withSession(anchor);
  const value = await sessions.run({ s }, work);
  return { value, bookmark: s.getBookmark() };
}

/** Время в том виде, в каком оно лежит в базе: ISO-8601, UTC, с миллисекундами. */
export function now(): string {
  return new Date().toISOString();
}

/** Момент через заданное число миллисекунд от текущего. */
export function from_now(ms: number): string {
  return new Date(Date.now() + ms).toISOString();
}

/** Новый идентификатор записи. UUID v4, как было в Postgres. */
export function newId(): string {
  return crypto.randomUUID();
}

/** Значения, которые D1 принимает в параметрах запроса. */
export type Param = string | number | null;

/**
 * Чтение, повторённое один раз при обрыве связи.
 *
 * Повторяем ТОЛЬКО чтение. Оборвавшаяся запись могла дойти до базы, и
 * повтор вслепую завёл бы второй объект или второй договор. Поэтому
 * запрос, в котором есть слово записи (скажем, «update … returning»),
 * не повторяется, даже если его позвали через one() или all().
 */
async function readTwice<T>(sql: string, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (e) {
    if (!lostConnection(e) || /\b(insert|update|delete|replace)\b/i.test(sql)) throw e;
    return read();
  }
}

/** Одна строка или ничего. */
export async function one<T>(sql: string, ...params: Param[]): Promise<T | null> {
  return readTwice(sql, async () =>
    (await conn().prepare(sql).bind(...params).first<T>()) ?? null);
}

/**
 * Одна строка прямо из первоисточника, мимо сессии и её реплик.
 *
 * Для вопроса «дошла ли запись, на которую не ответили». Закладка сессии
 * о такой записи не знает, и реплика вправе честно ответить «нет».
 */
export async function oneFromPrimary<T>(sql: string, ...params: Param[]): Promise<T | null> {
  return readTwice(sql, async () =>
    (await db().prepare(sql).bind(...params).first<T>()) ?? null);
}

/** Все строки. */
export async function all<T>(sql: string, ...params: Param[]): Promise<T[]> {
  return readTwice(sql, async () => {
    const r = await conn().prepare(sql).bind(...params).all<T>();
    return r.results ?? [];
  });
}

/** Запрос без чтения. Возвращает число затронутых строк. */
export async function run(sql: string, ...params: Param[]): Promise<number> {
  const r = await conn().prepare(sql).bind(...params).run();
  return r.meta?.changes ?? 0;
}

/** Готовый запрос для батча. */
export function stmt(sql: string, ...params: Param[]): D1PreparedStatement {
  return conn().prepare(sql).bind(...params);
}

/**
 * Несколько запросов одной транзакцией.
 *
 * D1 выполняет батч как транзакцию: либо все, либо ни один. Это
 * единственный способ получить здесь атомарность — BEGIN/COMMIT вручную D1
 * не принимает. Поэтому всё, что в Postgres держал один триггер, здесь
 * обязано ехать одним батчем.
 */
export async function batch(statements: D1PreparedStatement[]): Promise<void> {
  if (statements.length === 0) return;
  await conn().batch(statements);
}

/** Логическое значение из базы: SQLite хранит 0 и 1. */
export function bool(value: unknown): boolean {
  return value === 1 || value === true;
}

/** Логическое значение в базу. */
export function flag(value: boolean): number {
  return value ? 1 : 0;
}

/** JSON-колонка → массив. Битое значение не роняет страницу: это данные. */
export function jsonArray<T>(text: string | null | undefined): T[] {
  if (!text) return [];
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

/** Массив → JSON-колонка. */
export function toJson(value: unknown): string {
  return JSON.stringify(value ?? []);
}

/**
 * Список «?, ?, ?» нужной длины.
 *
 * Подставлять значения в текст запроса нельзя даже «свои»: ровно так
 * появляются внедрения SQL. Параметры передаются отдельно всегда.
 */
export function holders(count: number): string {
  return new Array(count).fill('?').join(', ');
}
