/**
 * Карточка под курсором: у предков перетаскиваемой карточки нет transform.
 *
 * Доски (спрос, предложение, сделки) тащат карточку как position: fixed
 * и ставят ей left/top в координатах окна. Карточка при этом остаётся в
 * своей колонке. Любой предок с transform, filter, perspective, contain
 * или will-change становится для fixed точкой отсчёта вместо окна — и
 * карточка уезжает от курсора на смещение этого предка.
 *
 * Так и было: колонке под карточкой давали translateY(-2px) «для
 * подъёма», и над родной колонкой карточка отлетала на сотни пикселей.
 *
 * Вторая ловушка — анимация появления страницы. С fill-mode both или
 * forwards она, отыграв, держит конечный кадр, и transform у страницы
 * остаётся навсегда: карточка вставала правее и ниже курсора на ширину
 * меню и высоту шапки. Поэтому у предков доски анимации не удерживают
 * конечный кадр.
 *
 * Проверка статическая: смотрит правила, чей селектор кончается доской,
 * колонкой или обёрткой страницы кабинета.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = ['app/cabinet/cabinet.css', 'app/globals.css'];

/** Предки карточки на доске. */
const ANCESTOR = /\.(?:board(?:-col|-scroller)?|crm-(?:page|content|main|shell))(?:\[[^\]]*\]|:[\w-]+(?:\([^)]*\))?)*$/;
/** Свойства, которые делают элемент точкой отсчёта для position: fixed. */
const TRAPS = ['transform', 'translate', 'scale', 'rotate', 'filter', 'backdrop-filter',
  'perspective', 'contain', 'will-change'];
const HARMLESS = /^(none|auto|normal|initial|unset)$/;

let bad = 0;
let seen = 0;
for (const file of FILES) {
  const css = readFileSync(join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const hit = selectors.split(',').map((s) => s.trim()).filter((s) => ANCESTOR.test(s));
    if (!hit.length) continue;
    seen++;
    for (const decl of body.split(';')) {
      const at = decl.indexOf(':');
      if (at < 0) continue;
      const prop = decl.slice(0, at).trim();
      const value = decl.slice(at + 1).trim();
      if (/^animation(-fill-mode)?$/.test(prop) && /\b(both|forwards)\b/.test(value)) {
        bad++;
        console.error(`  НЕТ  ${file}: ${hit.join(', ')} { ${prop}: ${value} } — держит конечный кадр`);
        continue;
      }
      if (!TRAPS.includes(prop) || HARMLESS.test(value)) continue;
      bad++;
      console.error(`  НЕТ  ${file}: ${hit.join(', ')} { ${prop}: ${value} }`);
    }
  }
}

if (!seen) { console.error('  НЕТ  правил доски не найдено — проверка смотрит не туда'); bad++; }
if (bad) {
  console.error('\nперетаскивание: карточка уедет от курсора');
  process.exit(1);
}
console.log(`  ok    у доски, колонок и страницы нет свойств, сбивающих position: fixed (${seen} правил)`);
console.log('\nперетаскивание: сходится');
