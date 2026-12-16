/**
 * Раздел меню, в котором стоишь, должен закрываться.
 *
 * Он не закрывался: правило было `here || chosen`, и «тут лежит текущая
 * страница» перебивало нажатие. Кнопка щёлкала впустую, а незрячему
 * ещё и рапортовала aria-expanded="true" — обещала то, чего не делала.
 *
 * Таблица из трёх строк, и подмена порядка возвращает ту же поломку,
 * поэтому она здесь целиком.
 */
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { sectionShown } = await import(join(root, 'lib/nav-open.ts'));

let bad = 0;
const ok = (name, got, want) => {
  const same = got === want;
  if (!same) bad += 1;
  console.log(`  ${same ? 'ok  ' : 'ПЛОХО'}  ${name}${same ? '' : `   ждали ${want}, вышло ${got}`}`);
};

console.log('\n> разделы бокового меню\n');

// Не решал: открыт тот раздел, где текущая страница.
ok('не решал, страница тут — открыт', sectionShown(undefined, true), true);
ok('не решал, страницы тут нет — закрыт', sectionShown(undefined, false), false);

// Решение человека сильнее умолчания — в обе стороны.
ok('ЗАКРЫЛ свой же раздел — закрыт', sectionShown(false, true), false);
ok('открыл чужой раздел — открыт', sectionShown(true, false), true);

// Полноты ради: совпадающие решения.
ok('открыл раздел со страницей — открыт', sectionShown(true, true), true);
ok('закрыл пустой раздел — закрыт', sectionShown(false, false), false);

// След того, где стоим, не должен пропадать вместе с пунктами: у
// свёрнутого раздела с текущей страницей заголовок остаётся отмеченным.
const css = readFileSync(join(root, 'app/cabinet/cabinet.css'), 'utf8');
ok('свёрнутый раздел со страницей отмечен в меню',
  css.includes("[data-here='true'][data-open='false']"), true);

console.log(`\n  разделы бокового меню: ${bad ? `ПРОВАЛОВ ${bad}` : 'сходятся'}\n`);
process.exit(bad ? 1 : 0);
