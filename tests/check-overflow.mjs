/**
 * Ширина 100% вместе с боковыми полями — горизонтальная полоса прокрутки.
 *
 * Поймано на боковом меню: заголовок раздела получал `width: 100%` из
 * правила `button.crm-nav-sep`, а `margin: 14px 10px 4px` — из соседнего
 * правила `.crm-nav-sep`. Сто процентов считаются от области содержимого
 * родителя, боковые поля прибавляются СВЕРХУ и не вычитаются: кнопка
 * вылезала на два пикселя, и браузер честно рисовал полосу прокрутки
 * через весь сайдбар. Два пикселя портили всю колонку.
 *
 * box-sizing здесь не спасает: он считает рамку и внутренние поля, но не
 * внешние. Нужен отступ — его даёт padding у родителя или боковая рамка.
 *
 * СЧИТАЕТСЯ ПО КЛАССУ, А НЕ ПО ПРАВИЛУ. Первый вариант этой проверки
 * смотрел каждое правило по отдельности — и не поймал ту самую ошибку,
 * ради которой писался: ширина и поле стояли в разных правилах одного
 * класса. Проверка, не ловящая свой же случай, хуже отсутствующей.
 */
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = ['app/globals.css', 'app/cabinet/cabinet.css'];

/** Боковая часть сокращённой записи margin: 1, 2, 3 или 4 значения. */
const sideways = (value) => {
  const parts = value.trim().split(/\s+/);
  return parts.length === 1 ? parts[0] : parts[1];
};

const nothing = (v) => !v || ['0', '0px', 'auto', 'inherit'].includes(v);

/**
 * Классы ЦЕЛЕВОГО элемента правила, а не всех его предков.
 *
 * `.crm-nav-sep` и `button.crm-nav-sep` — один и тот же элемент, их надо
 * свести вместе. А `.invite-out input` и `.invite-out .tag` — разные
 * элементы под общим предком, и сводить их нельзя: первый вариант этой
 * проверки сводил и выдавал ложный отказ.
 *
 * Поэтому от каждого селектора берётся последняя часть — та, что после
 * последнего пробела, «>», «+» или «~», — и классы считаются только в ней.
 */
const classesOf = (selector) => selector
  .split(',')
  .flatMap((one) => {
    const target = one.trim().split(/[\s>+~]+/).pop() ?? '';
    return [...target.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
  });

// Что известно про каждый класс: где ему дали ширину во всю строку и где
// боковое поле. Храним и место, чтобы в отказе было куда смотреть.
const full = new Map();
const side = new Map();

for (const file of FILES) {
  const css = readFileSync(join(root, file), 'utf8');

  for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = rule[1].trim().split('\n').pop().trim();
    // @media и прочие собирают вложенные правила — их тела разберутся
    // отдельным проходом этого же цикла.
    if (selector.startsWith('@')) continue;

    const body = rule[2];
    const names = classesOf(selector);
    if (names.length === 0) continue;

    if (/width:\s*100%/.test(body)) {
      for (const n of names) full.set(n, `${file}: ${selector}`);
    }

    for (const m of body.matchAll(/margin(-left|-right)?:\s*([^;]+);/g)) {
      const value = m[2].trim();
      const v = m[1] ? value : sideways(value);
      if (nothing(v)) continue;
      for (const n of names) side.set(n, `${file}: ${selector} — margin ${value}`);
    }
  }
}

const bad = [...full.keys()]
  .filter((n) => side.has(n))
  .map((n) => `.${n}\n          ширина: ${full.get(n)}\n          поле:   ${side.get(n)}`);

if (bad.length) {
  console.log('  ширина 100% вместе с боковым полем — будет полоса прокрутки:');
  for (const b of bad) console.log(`  ПЛОХО  ${b}`);
  process.exit(1);
}

console.log('  ширина во всю строку нигде не сложена с боковым полем');
