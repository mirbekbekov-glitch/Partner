/**
 * Подпись Telegram под строкой initData.
 *
 * Отдельным модулем, без базы и без сессий, ровно затем, чтобы её можно
 * было испытать: вход в кабинет держится на этой проверке, и ошибка в
 * ней не видна снаружи — неверная подпись просто начала бы проходить.
 * Проверка живёт в tests/check-telegram-initdata.mjs.
 *
 * Порядок взят из описания Telegram и менять его нельзя:
 *   secret = HMAC_SHA256(ключ «WebAppData», токен бота)
 *   hash   = HMAC_SHA256(ключ secret,      строка проверки)
 * где строка проверки — все поля, КРОМЕ hash, по «имя=значение»,
 * отсортированные по имени и склеенные переводом строки.
 *
 * Это НЕ тот порядок, что у виджета входа Telegram: там secret —
 * обычный SHA-256 от токена. Перепутать их легко, и обе проверки при
 * этом «работают», пропуская не то.
 */

/** Насколько свежей считается подпись: сутки. */
export const INIT_DATA_TTL_MS = 24 * 60 * 60 * 1000;

async function hmac(key: BufferSource, message: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey(
    'raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  return crypto.subtle.sign('HMAC', k, new TextEncoder().encode(message));
}

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Сравнение за постоянное время: по времени ответа подпись не подбирается. */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Идентификатор отправителя, если подпись сошлась и не протухла.
 *
 * Возвращает null на любом отказе: отличать «не та подпись» от «нет
 * поля user» полезно только тому, кто подбирает подпись.
 *
 * now передаётся снаружи — иначе проверку срока не испытать, не трогая
 * системные часы.
 */
export async function verifiedTelegramId(
  initData: string,
  botToken: string,
  now: number = Date.now(),
): Promise<number | null> {
  if (!initData || !botToken) return null;

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;

  const check = [...params.entries()]
    .filter(([k]) => k !== 'hash')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  const secret = await hmac(new TextEncoder().encode('WebAppData'), botToken);
  if (!timingSafeEqual(hex(await hmac(secret, check)), hash)) return null;

  // Срок проверяется ТОЛЬКО после подписи: до неё auth_date — просто
  // число из чужих рук, и доверять ему нечего.
  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate)) return null;
  if (now - authDate * 1000 > INIT_DATA_TTL_MS) return null;

  try {
    const user = JSON.parse(params.get('user') ?? '') as { id?: unknown };
    return typeof user.id === 'number' ? user.id : null;
  } catch {
    return null;
  }
}
