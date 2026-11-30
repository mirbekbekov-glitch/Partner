/**
 * Серверный компонент не передаёт функции в клиентский.
 *
 * Свойства клиентского компонента уезжают из рендера на сервере в
 * браузер строкой. Разметка, числа, строки и обычные объекты это
 * переживают; функция — нет. React обрывает рендер ВСЕЙ страницы
 * словами «Functions cannot be passed directly to Client Components»,
 * и посетитель видит не кривую вёрстку, а пятисотую ошибку.
 *
 * Так и случилось: карта каталога получала словарь подписей, а в нём
 * objectsCount(n) и mapPartial(shown, total) — множественное число
 * считается функцией. Страница /ru/map отдавала 500 с первого дня и на
 * всех языках, а поймать это удалось только живым заходом: типы такую
 * передачу разрешают, сборка молчит.
 *
 * Поэтому проверка смотрит типами: берёт каждое свойство, которое
 * серверный файл ставит клиентскому компоненту, и ищет в нём вызываемое
 * — хоть на верхнем уровне, хоть в поле объекта.
 *
 * Серверное действие — исключение, и оно законно: это не функция, а
 * ссылка на обработчик, и React её умеет. Узнаём по 'use server'.
 */
import ts from 'typescript';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfgPath = ts.findConfigFile(root, ts.sys.fileExists, 'tsconfig.json');
const cfg = ts.parseJsonConfigFileContent(
  ts.readConfigFile(cfgPath, ts.sys.readFile).config, ts.sys, root,
);
const program = ts.createProgram(cfg.fileNames, cfg.options);
const checker = program.getTypeChecker();

const head = (file) => {
  try { return readFileSync(file, 'utf8').slice(0, 400); } catch { return ''; }
};
const isClient = (file) => /^\s*(['"])use client\1/m.test(head(file));
const isServerAction = (expr) => {
  // Серверное действие передавать МОЖНО: в браузер уезжает не функция, а
  // ссылка на обработчик, и React это умеет. Узнаём по объявлению: сам
  // файл действий помечен 'use server'.
  let sym = checker.getSymbolAtLocation(expr);
  if (sym && sym.flags & ts.SymbolFlags.Alias) {
    try { sym = checker.getAliasedSymbol(sym); } catch { /* не псевдоним */ }
  }
  const decl = sym?.declarations?.[0];
  if (!decl) return false;
  const sf = decl.getSourceFile();
  if (/^\s*(['"])use server\1/m.test(sf.text.slice(0, 400))) return true;
  const body = sf.text.slice(decl.pos, decl.end);
  return body.includes("'use server'") || body.includes('"use server"');
};

/**
 * Есть ли внутри типа что-то вызываемое. Поля объекта — тоже.
 *
 * Внутрь чужих объявлений не лезем: у строки есть charAt, у массива
 * map, у ReactNode — целый Iterable, и без этого отсечения проверка
 * ругалась бы на каждое второе свойство. Нас интересуют свои словари и
 * объекты, собранные тут же в разметке.
 */
function callableIn(type, depth = 0) {
  if (depth > 3 || !type) return false;
  if (type.isUnionOrIntersection()) {
    return type.types.some((t) => callableIn(t, depth + 1));
  }
  if (checker.getSignaturesOfType(type, ts.SignatureKind.Call).length > 0) return true;
  if (!(type.flags & ts.TypeFlags.Object)) return false;
  for (const prop of type.getProperties()) {
    const decl = prop.valueDeclaration ?? prop.declarations?.[0];
    if (!decl) continue;
    const sf = decl.getSourceFile();
    if (sf.isDeclarationFile || sf.fileName.includes('/node_modules/')) continue;
    if (callableIn(checker.getTypeOfSymbolAtLocation(prop, decl), depth + 1)) return true;
  }
  return false;
}

const bad = [];

for (const file of program.getRootFileNames()) {
  if (!file.endsWith('.tsx')) continue;
  if (file.includes('/node_modules/') || file.includes('/.test-build/')) continue;
  if (isClient(file)) continue;
  const sf = program.getSourceFile(file);
  if (!sf) continue;

  const visit = (node) => {
    if (ts.isJsxOpeningLikeElement(node)) {
      const tag = node.tagName;
      let sym = checker.getSymbolAtLocation(tag);
      // Импортированное имя — псевдоним: без разыменования объявление
      // указывает на сам import в этом же файле, и клиентский модуль мы
      // не увидим. Так проверка один раз уже промолчала.
      if (sym && sym.flags & ts.SymbolFlags.Alias) {
        try { sym = checker.getAliasedSymbol(sym); } catch { /* не псевдоним */ }
      }
      const decl = sym?.declarations?.[0];
      const from = decl?.getSourceFile().fileName;
      const target = from && existsSync(from) && isClient(from) ? from : null;

      if (target) {
        for (const attr of node.attributes.properties) {
          if (!ts.isJsxAttribute(attr) || !attr.initializer) continue;
          if (!ts.isJsxExpression(attr.initializer) || !attr.initializer.expression) continue;
          const expr = attr.initializer.expression;
          if (isServerAction(expr)) continue;
          if (callableIn(checker.getTypeAtLocation(expr))) {
            bad.push(`  ${path.relative(root, file)}: «${attr.name.getText()}» у `
              + `<${tag.getText()}> (${path.relative(root, target)}, 'use client') `
              + 'содержит функцию — React оборвёт рендер страницы');
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

if (bad.length) {
  console.log('Функция в свойстве клиентского компонента:\n');
  console.log(bad.join('\n'));
  console.log('\nПередайте готовое значение, а словарь возьмите в самом'
    + ' клиентском компоненте: t(lang).');
  process.exit(1);
}
console.log('  функции в клиентские компоненты не уезжают');
