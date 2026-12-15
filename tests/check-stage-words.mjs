/**
 * Одно состояние — одно название.
 *
 * На доске стояло «Успешная сделка», на карточке «Закрыто нами», и это
 * была ОДНА И ТА ЖЕ заявка. Два словаря для одного состояния — не
 * мелочь оформления: агент перестаёт понимать, одно это состояние или
 * два разных, и спрашивает об этом вслух. Так и спросил.
 *
 * Разошлись они потому, что каждый экран написал названия у себя.
 * Поэтому проверка смотрит не на вид, а на ИСТОЧНИК: названия исходов
 * живут в lib/request-labels.ts и больше нигде. Экран, которому нужно
 * название, берёт его оттуда.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(root, 'lib/request-labels.ts');

let bad = 0;
const ok = (name, good, detail = '') => {
  if (!good) bad += 1;
  console.log(`  ${good ? 'ok  ' : 'ПЛОХО'}  ${name}${good ? '' : `\n          ${detail}`}`);
};

/* Названия исходов — из самого списка, а не переписанные сюда: иначе
   проверка и список разъехались бы ровно так же, как доска с карточкой. */
const source = readFileSync(SOURCE, 'utf8');
const block = source.slice(source.indexOf('export const DEMAND_FINAL'));
const titles = [...block.slice(0, block.indexOf('];')).matchAll(/title:\s*'([^']+)'/g)]
  .map((m) => m[1]);

ok('список исходов найден и не пуст', titles.length >= 3, `нашлось: ${titles.length}`);
ok('список исходов назван теми словами, что видит агент',
  titles.includes('Успешная сделка') && titles.includes('Проигранная сделка'),
  titles.join(' / '));

const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const full = join(dir, name);
  if (name === 'node_modules' || name === '.next' || name.startsWith('.')) return [];
  return statSync(full).isDirectory() ? walk(full) : /\.tsx?$/.test(full) ? [full] : [];
});

// В комментариях названия встречаются, и это нормально: там их
// объясняют, а не показывают. Поэтому комментарии снимаются.
const strip = (text) => text
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/[^\n]*/g, '$1');

const files = [...walk(join(root, 'app')), ...walk(join(root, 'lib'))]
  .filter((f) => f !== SOURCE);

for (const title of titles) {
  const guilty = files.filter((f) =>
    new RegExp(`title:\\s*['"\`]${title}['"\`]`).test(strip(readFileSync(f, 'utf8'))));
  ok(`«${title}» не переписано ни на одном экране`,
    guilty.length === 0,
    `своё название завели: ${guilty.map((f) => relative(root, f)).join(', ')}`);
}

console.log(bad === 0 ? '\n  словарь этапов: один на всех' : `\n  провалов: ${bad}`);
process.exit(bad === 0 ? 0 : 1);
