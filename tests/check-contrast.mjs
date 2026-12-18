/**
 * Текст на своей подложке остаётся читаемым.
 *
 * Цвета в globals.css подобраны по замерам, и замеры записаны прямо в
 * комментариях рядом: «4.8 : 1 на карточке», «прежний #DA524E давал
 * 3.63». Но замер, сделанный руками один раз, живёт ровно до следующей
 * правки токена. Подвинуть --muted на полтона, чтобы подписи стали
 * мягче, — работа на минуту, и она тихо уводит их под порог: на глаз
 * разницы между 4.6 и 4.2 нет, а для читающего с бликом на экране она
 * решающая.
 *
 * Проверка считает те же пары, что считались руками, и в обеих темах.
 * Она статическая: берёт значения токенов из :root и из блока тёмной
 * темы и считает контраст по WCAG 2.1. Браузер для этого не нужен, так
 * что она идёт в общем прогоне перед выкладкой, а не отдельным шагом.
 *
 * Чего она НЕ видит: текст поверх фотографий, состояния hover и focus,
 * цвета, собранные через color-mix в месте применения (заголовок
 * колонки доски), и всё, что нарисовано картинкой. Эти места
 * проверяются глазами на живой сборке — проверка их не заменяет.
 *
 * Тёмная палитра объявлена дважды; что копии совпадают, следит
 * check-theme.sh. Здесь берётся блок :root[data-theme='dark'].
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const file = 'app/globals.css';

/** Обычный текст по WCAG 2.1 AA. Крупный (от 24px, или от 18.66px
 *  полужирного) обошёлся бы 3.0, но здесь нет ни одной пары, которая
 *  встречается ТОЛЬКО в крупном тексте, — порог один. */
const MIN = 4.5;
/** Жёлтая зона: формально проходит, но запас в сотых означает, что
 *  следующая правка того же токена уронит пару за грань. */
const WARN = 4.7;

/**
 * Пары «текст на подложке», которые действительно встречаются на
 * экране. Список нарочно короткий: пара, которой нет в вёрстке, даёт
 * ложное падение и приучает править проверку вместо цвета.
 */
const PAIRS = [
  ['--fg', '--bg', 'основной текст на фоне страницы'],
  ['--fg', '--panel', 'основной текст в карточке'],
  ['--fg', '--sunk', 'основной текст в утопленном блоке'],
  ['--muted', '--bg', 'подписи и счётчики на фоне страницы'],
  ['--muted', '--panel', 'подписи в карточке'],
  ['--muted', '--sunk', 'подписи в утопленном блоке'],
  ['--accent', '--bg', 'фирменный как текст — ссылки, суммы'],
  ['--accent', '--panel', 'фирменный как текст в карточке'],
  ['--accent', '--sunk', 'фирменный как текст в утопленном блоке'],
  ['--accent-fg', '--accent', 'подпись на кнопке с фирменной заливкой'],
  ['--accent-fg', '--accent-hover', 'та же кнопка под курсором'],
  ['--ok-fg', '--ok-bg', 'успех'],
  ['--error-fg', '--error-bg', 'ошибка'],
  ['--warn-fg', '--warn-bg', 'предупреждение'],
  ['--info-fg', '--info-bg', 'информация'],
  ['--hidden-fg', '--hidden-bg', 'скрытый объект'],
  ['--on-ink', '--ink', 'текст на тёмной плашке'],
  ['--on-ink-dim', '--ink', 'вторичный текст на тёмной плашке'],
  ['--on-ink-faint', '--ink', 'третий уровень на тёмной плашке'],
  ['--on-ink-dim', '--ink-2', 'вторичный текст на второй тёмной плашке'],
  ['--on-ink-faint', '--ink-2', 'третий уровень на второй тёмной плашке'],
  ['--chip-fg', '--sunk', 'подпись фишки'],
  ['--accent-2', '--ink', 'надзаголовок в тёмной секции'],
];

/**
 * Кольцо фокуса. Порог другой: это не текст, а элемент интерфейса, и
 * WCAG просит для него 3 : 1.
 *
 * Клавиатурой по сайту ходят те, кому мышь неудобна или недоступна, и
 * кольцо для них — единственный ответ на вопрос «где я сейчас».
 * Проверка статическая, а кольцо показывается только по :focus-visible,
 * поэтому сканер в браузере его и не ловит: нажатия Tab он не делает.
 * Здесь считается то, что можно посчитать по значениям, — хватает ли
 * кольцу контраста на каждой подложке, на которой оно появляется.
 *
 * Внутри тёмных секций (.foot, .pitch, .callout — globals.css, правило
 * рядом с объявлением :focus-visible) --focus переопределён на белый:
 * тёмное кольцо на --ink не видно вовсе. Эта пара здесь записана
 * литералом, потому что значение живёт в самом правиле, а не в токене.
 */
const RING_MIN = 3;
const RINGS = [
  ['--focus', '--bg', 'кольцо фокуса на фоне страницы'],
  ['--focus', '--panel', 'кольцо фокуса в карточке'],
  ['--focus', '--sunk', 'кольцо фокуса в утопленном блоке'],
  ['#FFFFFF', '--ink', 'кольцо фокуса в тёмной секции'],
];

const css = readFileSync(join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Тело правила по его селектору: от { до парной }. */
function body(pattern) {
  const m = pattern.exec(css);
  if (!m) return null;
  let i = m.index + m[0].length;
  const start = i;
  for (let depth = 1; i < css.length && depth; i += 1) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}') depth -= 1;
  }
  return css.slice(start, i - 1);
}

/**
 * Объявления верхнего уровня. Вложенные правила выбрасываются вместе со
 * своим селектором: в :root вложен [hidden], и объявление сразу за его
 * закрытой скобкой иначе слипается с хвостом «[hidden]» и теряется —
 * а это --bg, фон страницы, самая частая подложка на сайте.
 */
function decls(text) {
  let flat = '';
  for (let i = 0, depth = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '{') {
      if (depth === 0) flat = flat.slice(0, flat.lastIndexOf(';') + 1);
      depth += 1;
    } else if (ch === '}') depth -= 1;
    else if (depth === 0) flat += ch;
  }
  const out = new Map();
  for (const piece of flat.split(';')) {
    const trimmed = piece.trim();
    if (!trimmed.startsWith('--')) continue;
    const at = trimmed.indexOf(':');
    if (at < 0) continue;
    out.set(trimmed.slice(0, at).trim(), trimmed.slice(at + 1).trim());
  }
  return out;
}

/** Значение токена: один переход через var(), дальше — как есть. */
function value(tokens, name, seen = new Set()) {
  const raw = tokens.get(name);
  if (!raw || seen.has(name)) return null;
  const via = /^var\(\s*(--[\w-]+)/.exec(raw);
  if (via) return value(tokens, via[1], new Set([...seen, name]));
  return raw;
}

const channel = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

function luminance(hex) {
  let h = hex.replace('#', '');
  if (h.length === 3) h = [...h].map((x) => x + x).join('');
  const [r, g, b] = [0, 2, 4].map((i) => channel(parseInt(h.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const light = decls(body(/:root\s*\{/g) ?? '');
const dark = decls(body(/:root\[data-theme='dark'\]\s*\{/g) ?? '');

if (!light.size || !dark.size) {
  console.log(`  НЕ НАЙДЕН блок токенов в ${file}`);
  process.exit(1);
}

/**
 * Правила, которые задают СВОЙ цвет текста и СВОЙ фон сразу — обычно
 * собственными цветами чего-то внешнего.
 *
 * Список таких пар не пишется руками: написанный руками, он повторяет
 * значения из правила и перестаёт их сторожить — поменяй цвет в
 * правиле, и проверка по-прежнему считает старый. Поэтому пары берутся
 * из самого файла.
 *
 * Поймано этим: кнопки мессенджеров на карточке объекта стояли
 * фирменными #128C7E и #2481CC с белым текстом — 4.14 и 4.13, при том
 * что комментарий над ними утверждал обратное. Токены тут ни при чём,
 * и проверка по токенам такое пропускает.
 */
function literalPairs(tokens) {
  const found = [];
  const rule = /([^{}@]+)\{([^{}]*)\}/g;
  for (const [, selector, decl] of css.matchAll(rule)) {
    const sel = selector.trim().split('\n').pop().trim();
    if (!sel || sel.startsWith(':root') || sel.includes('%')) continue;
    const grab = (prop) => {
      const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`).exec(decl);
      if (!m) return null;
      const v = m[1].trim();
      const via = /^var\(\s*(--[\w-]+)/.exec(v);
      return via ? { color: value(tokens, via[1]), token: true } : { color: v, token: false };
    };
    const fg = grab('color');
    const bg = grab('background-color') ?? grab('background');
    if (!fg?.color?.startsWith('#') || !bg?.color?.startsWith('#')) continue;
    /** Пара из двух токенов уже посчитана выше по списку PAIRS — здесь
     *  ловим то, чего в токенах нет. */
    if (fg.token && bg.token) continue;
    found.push([fg.color, bg.color, sel.slice(0, 46)]);
  }
  return found;
}

const failures = [];
const warnings = [];
let worst = { value: Infinity };
let checked = 0;

/** Токен или готовый цвет: в списке колец одна пара записана литералом. */
const resolve = (tokens, name) => (name.startsWith('#') ? name : value(tokens, name));

for (const [theme, tokens] of [['светлая', light], ['тёмная', dark]]) {
  const lists = [[PAIRS, MIN, WARN], [RINGS, RING_MIN, RING_MIN + 0.2]];
  /** Правила с собственными цветами одинаковы в обеих темах — считаем их
   *  один раз, со светлой. */
  if (theme === 'светлая') lists.push([literalPairs(tokens), MIN, WARN]);
  for (const [list, min, warn] of lists) {
    for (const [fg, bg, where] of list) {
      const a = resolve(tokens, fg);
      const b = resolve(tokens, bg);
      if (!a?.startsWith('#') || !b?.startsWith('#')) continue;
      const r = ratio(a, b);
      checked += 1;
      /** Запас считается от своего порога: у кольца он ниже, и мерить
       *  его той же меркой, что текст, значит вечно держать его в
       *  предупреждениях. */
      if (r / min < worst.value / (worst.min ?? 1)) worst = { value: r, min, theme, fg, bg, where };
      const line = `  ${theme}: ${fg} (${a}) на ${bg} (${b}) — ${r.toFixed(2)} : 1 · ${where}`;
      if (r < min) failures.push(line);
      else if (r < warn) warnings.push(line);
    }
  }
}

if (failures.length) {
  console.log(`Контраст ниже порога — ${MIN.toFixed(1)} : 1 для текста, ${RING_MIN.toFixed(1)} : 1 для кольца фокуса:\n`);
  console.log(failures.join('\n'));
  if (warnings.length) console.log(`\nНа грани:\n${warnings.join('\n')}`);
  console.log(`\n${file}: править цвет токена, а не порог проверки.`);
  process.exit(1);
}

if (warnings.length) {
  console.log(`  контраст: запас мал у этих пар — следующая правка их цвета уронит за порог:`);
  console.log(warnings.join('\n'));
}

const w = worst;
console.log(
  `  контраст: проверено пар в двух темах — ${checked}, минимум ${w.value.toFixed(2)} : 1 ` +
    `при пороге ${w.min.toFixed(1)} (${w.theme}, ${w.fg} на ${w.bg} — ${w.where})`,
);
