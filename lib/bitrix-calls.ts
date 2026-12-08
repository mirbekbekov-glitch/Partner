import type { BitrixCall } from './bitrix';
import type { Call } from './moizvonki';

/**
 * Звонок Битрикса в наш вид.
 *
 * Журнал телефонии Битрикса и МоиЗвонки описывают одно и то же — разговор
 * по телефону, — поэтому и хранятся вместе, в одной таблице, а не двумя
 * списками рядом. Карточка контакта, заявки и объекта показывает звонки
 * по номеру: откуда запись пришла, агенту знать незачем, ему нужно, что
 * был разговор и его можно послушать.
 */

/** Ключ, по которому повторный перенос ничего не задваивает. */
export const externalIdOf = (id: string) => `bx:${id}`;

/**
 * Направление.
 *
 * У Битрикса 1 — исходящий, 2 — входящий, 3 — входящий с
 * перенаправлением, 4 — обратный звонок. Чего не знаем, тем и
 * признаёмся: 'unknown' вместо догадки, как и у МоиЗвонки. Исходное
 * значение сохраняется рядом — если порядок окажется другим, это будет
 * видно по данным, а не по памяти.
 */
function direction(raw: string | null): Call['direction'] {
  switch (String(raw ?? '')) {
    case '1': return 'out';
    case '2': case '3': return 'in';
    default: return 'unknown';
  }
}

/**
 * Время. Битрикс отдаёт со смещением (+03:00), база хранит в UTC —
 * Date приводит одно к другому, и это единственное верное место для
 * такого приведения: дальше по коду время уже считается нашим.
 */
const iso = (v: string | null) => (v ? new Date(v).toISOString() : null);

export function toCall(row: BitrixCall, userName?: string): Call | null {
  const phone = (row.PHONE_NUMBER ?? '').trim();
  const started = iso(row.CALL_START_DATE);

  // Без номера и без времени звонок нечем ни показать, ни привязать:
  // строка без этих двух полей — не неполная запись, а не запись вовсе.
  if (!phone || !started) return null;

  const seconds = Number(row.CALL_DURATION);
  const duration = Number.isFinite(seconds) && seconds >= 0 ? seconds : null;

  return {
    externalId: externalIdOf(String(row.ID)),
    direction: direction(row.CALL_TYPE),
    directionRaw: row.CALL_TYPE ?? null,
    clientPhone: phone,
    srcPhone: row.PORTAL_NUMBER ?? null,
    // Здесь обычно стоит почта сотрудника — по ней находится агент.
    // У Битрикса это номер сотрудника портала, поэтому кладём имя:
    // связь с агентом не выйдет, но «чей это звонок» ответ получит.
    userAccount: userName ?? (row.PORTAL_USER_ID ? `Битрикс ${row.PORTAL_USER_ID}` : null),
    // Ответили ли — по длительности разговора. Отдельного признака в
    // журнале нет, а нулевая длительность и есть «не поговорили».
    answered: (duration ?? 0) > 0,
    duration,
    startedAt: started,
    answeredAt: null,
    endedAt: duration != null ? new Date(new Date(started).getTime() + duration * 1000).toISOString() : null,
    recordingUrl: (row.CALL_RECORD_URL ?? '').trim() || null,
  };
}
