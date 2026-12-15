/**
 * Класс объявляется в одном месте.
 *
 * Я завёл в стилях `.chip` для фишек формы, не заметив, что `.chip` в
 * системе уже есть — это вкладка-ссылка фильтра на пяти экранах. Второе
 * объявление НЕ ЗАМЕНЯЕТ первое, а смешивается с ним: вкладки получили
 * квадрат под галочку, а форма — чужой кегль и толщину. Беда тихая, на
 * своей странице всё выглядит верно.
 *
 * Проверка смотрит верхнеуровневые объявления вида «.имя {». Два подряд
 * идущих — это продолжение одной мысли и ничего не ломают; два в разных
 * концах файла — почти всегда столкновение имён.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Ближе этого — продолжение блока, дальше — разные места файла. */
const NEAR = 40;

/**
 * Два столкновения, которые были здесь до проверки.
 *
 * `.board-col` и `.board-head` задают фон в трёх местах каждый: сперва
 * общий вид колонки, потом цвет этапа, потом более поздняя переделка.
 * Это та же беда — чтобы узнать цвет, приходится складывать три куска,
 * — но свести их значит переписать вид доски спроса, а это отдельная
 * работа с проверкой глазами, а не попутная правка.
 *
 * Список именно из двух имён, а не «не проверять cabinet.css»: любое
 * НОВОЕ столкновение, в том числе в этих же файлах, проверка поймает.
 */
const KNOWN = new Set(['board-col', 'board-head']);

let bad = 0;
for (const file of ['app/globals.css', 'app/cabinet/cabinet.css']) {
  const text = readFileSync(join(root, file), 'utf8');
  /* Считается только то, что лежит в корне файла. Внутри @media тот же
     класс объявляют нарочно — это переопределение для узкого экрана, а
     не столкновение имён. Глубина считается по скобкам, потому что
     отступом правила в @media здесь не выделяют. */
  const at = new Map();
  let depth = 0;
  let line = 1;
  let open = null;
  for (const raw of text.split('\n')) {
    const m = depth === 0 ? /^\.([a-z][\w-]*) \{/.exec(raw) : null;
    if (m) open = { name: m[1], line, plain: false };
    // Объявление, в котором стоят ТОЛЬКО переменные, ничего не
    // перебивает: такие блоки складываются, и этим в кабинете набирают
    // палитру — .crm-shell объявлен так трижды нарочно. Столкновение —
    // когда оба блока задают обычные свойства.
    if (open && /^\s*[a-z-]+\s*:/.test(raw) && !/^\s*--/.test(raw)) open.plain = true;
    for (const ch of raw) {
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth = Math.max(0, depth - 1);
        if (depth === 0 && open) {
          if (open.plain) (at.get(open.name) ?? at.set(open.name, []).get(open.name)).push(open.line);
          open = null;
        }
      }
    }
    line += 1;
  }

  const clashes = [...at.entries()].filter(([name, lines]) =>
    !KNOWN.has(name) && lines.some((l, i) => i > 0 && l - lines[i - 1] > NEAR));

  for (const [name, lines] of clashes) {
    bad += 1;
    console.log(`  ПЛОХО  .${name} объявлен дважды: ${file}, строки ${lines.join(' и ')}`);
    console.log('          Второе объявление не заменяет первое, а смешивается с ним.');
  }
  if (clashes.length === 0) console.log(`  ok    ${relative(root, join(root, file))}: имена не сталкиваются`);
}

console.log(bad === 0 ? '\n  имена классов: каждое в одном месте' : `\n  столкновений: ${bad}`);
process.exit(bad === 0 ? 0 : 1);
