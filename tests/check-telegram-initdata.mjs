/**
 * Проверка подписи Telegram под initData.
 *
 * На этой проверке держится вход в кабинет через Telegram, и ошибка в ней
 * наружу не видна: неверная подпись просто начала бы проходить, а кабинет
 * открылся бы кому угодно. Поэтому испытываем оба исхода — и что настоящая
 * подпись принимается, и что каждая подделка отвергается.
 *
 * Подпись здесь собирается НЕЗАВИСИМО, через node:crypto, а проверяется
 * тем же кодом, что работает на сайте (WebCrypto). Сойдись они только
 * потому, что это одна и та же функция, проверка ничего бы не стоила.
 */
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Модуль на TypeScript, а сборки ради одного теста заводить не хочется:
// типы снимаются построчно. Файл для того и держится без зависимостей.
const ts = readFileSync(join(root, 'lib/telegram-initdata.ts'), 'utf8');
const js = ts
  .replace(/^import[^\n]*\n/gm, '')
  .replace(/export const INIT_DATA_TTL_MS[^\n]*\n/, 'const INIT_DATA_TTL_MS = 24 * 60 * 60 * 1000;\n')
  .replace(/: BufferSource|: string(?= *[,)=])|: number(?= *[,)=])|: ArrayBuffer\b/g, '')
  .replace(/\): Promise<[^>]*> \{/g, ') {')
  .replace(/\): (string|boolean) \{/g, ') {')
  .replace(/ as \{[^}]*\}/g, '')
  .replace(/export async function/g, 'async function')
  .replace(/export function/g, 'function')
  .replace(/now = Date\.now\(\)/, 'now = Date.now()');

const { verifiedTelegramId } = await import(
  'data:text/javascript,' + encodeURIComponent(js + '\nexport { verifiedTelegramId };')
);

const TOKEN = '123456789:TEST-TOKEN-NOT-A-REAL-SECRET';

/** Собрать подписанную initData — независимая реализация по описанию Telegram. */
function sign(fields, token = TOKEN) {
  const check = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secret).update(check).digest('hex');
  const p = new URLSearchParams(fields);
  p.set('hash', hash);
  return p.toString();
}

const nowSec = Math.floor(Date.now() / 1000);
const user = JSON.stringify({ id: 42, first_name: 'Тест' });

let failures = 0;
async function check(name, got, want) {
  const ok = got === want;
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'ПРОВАЛ'}  ${name}${ok ? '' : ` — ждали ${want}, вышло ${got}`}`);
}

// Настоящая подпись принимается.
await check('подписанная initData пускает',
  await verifiedTelegramId(sign({ auth_date: nowSec, user }), TOKEN), 42);

// Подделка значения при неизменной подписи — отказ.
{
  const good = sign({ auth_date: nowSec, user });
  const p = new URLSearchParams(good);
  p.set('user', JSON.stringify({ id: 999, first_name: 'Чужой' }));
  await check('подменённый user отвергается',
    await verifiedTelegramId(p.toString(), TOKEN), null);
}

// Подпись чужим токеном — отказ.
await check('подпись чужим токеном отвергается',
  await verifiedTelegramId(sign({ auth_date: nowSec, user }, 'другой:токен'), TOKEN), null);

// Протухшая подпись — отказ, даже будучи подлинной.
await check('подпись старше суток отвергается',
  await verifiedTelegramId(
    sign({ auth_date: nowSec - 25 * 60 * 60, user }), TOKEN), null);

// Свежая на границе суток — проходит.
await check('подпись моложе суток проходит',
  await verifiedTelegramId(
    sign({ auth_date: nowSec - 23 * 60 * 60, user }), TOKEN), 42);

// Без hash, без user, без токена — отказ.
await check('без hash отказ',
  await verifiedTelegramId(`auth_date=${nowSec}&user=${encodeURIComponent(user)}`, TOKEN), null);
await check('без user отказ',
  await verifiedTelegramId(sign({ auth_date: nowSec }), TOKEN), null);
await check('без токена бота отказ',
  await verifiedTelegramId(sign({ auth_date: nowSec, user }), ''), null);
await check('пустая строка отказ', await verifiedTelegramId('', TOKEN), null);

// Порядок полей не влияет: строка проверки сортируется по имени.
{
  const p = new URLSearchParams(sign({ auth_date: nowSec, user, query_id: 'AAA' }));
  const shuffled = new URLSearchParams();
  for (const k of ['hash', 'user', 'query_id', 'auth_date']) shuffled.set(k, p.get(k));
  await check('порядок полей не влияет',
    await verifiedTelegramId(shuffled.toString(), TOKEN), 42);
}

console.log(failures
  ? `\n  провалов: ${failures}`
  : '\n  подпись Telegram проверяется верно');
process.exit(failures ? 1 : 0);
