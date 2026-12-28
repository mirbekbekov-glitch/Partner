/**
 * Копии файлов сборки — в базу, ДО выкладки.
 *
 * Зачем: см. 0070_static_files.sql. Порядок важен: к моменту, когда хоть
 * один узел отдаст новую страницу, её файлы уже обязаны лежать здесь.
 *
 * Имена файлов содержат отпечаток содержимого, поэтому одно имя — всегда
 * одно и то же тело, и загружать повторно нечего. Файл хранится месяц
 * после последней сборки, в которой он был: столько может прожить
 * открытая вкладка.
 *
 * Нужны CLOUDFLARE_API_TOKEN и CLOUDFLARE_ACCOUNT_ID.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { statementsOfFile } from './statements.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const ASSETS = resolve(here, '../../.cloudflare/output/v1/workers/default/assets');
const KEEP_DAYS = 30;
/** Строка D1 ограничена двумя мегабайтами, а base64 длиннее файла на треть. */
const MAX_BYTES = 1_400_000;

const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.wasm': 'application/wasm',
};

const token = process.env.CLOUDFLARE_API_TOKEN;
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
if (!token || !account) {
  console.error('Нет CLOUDFLARE_API_TOKEN или CLOUDFLARE_ACCOUNT_ID.');
  process.exit(1);
}

async function call(path, body) {
  const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const answer = await response.json();
  if (!answer.success) {
    const why = (answer.errors ?? []).map((e) => `[${e.code}] ${e.message}`).join('; ');
    throw new Error(`${path} → ${response.status}: ${why || 'без объяснения'}`);
  }
  return answer.result;
}

const found = await call(`/accounts/${account}/d1/database?name=partner`);
const base = (found ?? []).find((d) => d.name === 'partner');
if (!base) throw new Error('Базы «partner» нет.');
const query = async (sql, params = []) =>
  (await call(`/accounts/${account}/d1/database/${base.uuid}/query`, { sql, params }))[0].results;

// Таблицу заводим сами: общий накат схемы идёт после выкладки.
for (const sql of statementsOfFile(resolve(here, '0070_static_files.sql'))) await query(sql);

const files = readdirSync(join(ASSETS, '_next/static'), { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => join(f.parentPath, f.name));
if (files.length === 0) throw new Error('В сборке нет ни одного файла _next/static.');

const urlOf = (file) => `/${relative(ASSETS, file).split(sep).join('/')}`;
const known = new Set((await query('select path from static_files')).map((r) => r.path));
const now = new Date().toISOString();

const fresh = files.filter((f) => !known.has(urlOf(f)));
let stored = 0;
const upload = async () => {
  for (let file = fresh.pop(); file; file = fresh.pop()) {
    const body = readFileSync(file);
    if (body.length > MAX_BYTES) {
      console.log(`::warning::${urlOf(file)} слишком велик для копии: ${body.length} байт.`);
      continue;
    }
    await query(
      'insert or ignore into static_files (path, type, body, seen_at) values (?, ?, ?, ?)',
      [urlOf(file), TYPES[extname(file)] ?? 'application/octet-stream', body.toString('base64'), now],
    );
    stored++;
  }
};
await Promise.all(Array.from({ length: 6 }, upload));

// Отметка «был в этой сборке» — пачками: у запроса предел на параметры.
const paths = files.map(urlOf);
for (let i = 0; i < paths.length; i += 80) {
  const part = paths.slice(i, i + 80);
  await query(
    `update static_files set seen_at = ? where path in (${part.map(() => '?').join(', ')})`,
    [now, ...part],
  );
}
const old = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString();
await query('delete from static_files where seen_at < ?', [old]);
const [{ n }] = await query('select count(*) as n from static_files');
console.log(`Файлов в сборке: ${files.length}, новых копий: ${stored}, всего хранится: ${n}.`);
