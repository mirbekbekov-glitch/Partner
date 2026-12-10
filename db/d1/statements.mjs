import { readFileSync } from 'node:fs';

/**
 * Схема → список отдельных команд.
 *
 * Общий модуль для прогона тестов и для применения схемы в боевую базу:
 * резать схему они обязаны одинаково, иначе проверенное локально и
 * выложенное наружу разойдутся.
 *
 * Точка с запятой кончает команду НЕ ВЕЗДЕ. Она же встречается в
 * пояснениях («роли это флаги одной записи; на этом держится…») и внутри
 * строк — в пометке «кто и почему это решил», например. Разбиение по
 * голому символу резало команду посередине: на этом падал первый прогон
 * схемы, а потом дважды подряд падал набор на строках с пояснением.
 *
 * Поэтому идём по тексту посимвольно и помним, где находимся: внутри
 * комментария, внутри строки или снаружи. Снаружи — и только там —
 * точка с запятой кончает команду. Апостроф внутри строки удваивается
 * по правилам SQL ('не ''то'''), это тоже учтено.
 */
export function statementsOf(sql) {
  const out = [];
  let buf = '';
  let inString = false;
  let inComment = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];

    if (inComment) {
      if (ch === '\n') { inComment = false; buf += ch; }
      continue;
    }

    if (inString) {
      buf += ch;
      if (ch === "'") {
        // Удвоенный апостроф — не конец строки, а один символ внутри неё.
        if (sql[i + 1] === "'") { buf += sql[++i]; } else { inString = false; }
      }
      continue;
    }

    if (ch === '-' && sql[i + 1] === '-') { inComment = true; i += 1; continue; }
    if (ch === "'") { inString = true; buf += ch; continue; }
    if (ch === ';') { out.push(buf); buf = ''; continue; }

    buf += ch;
  }
  out.push(buf);

  return out
    .map((piece) => piece.trim().replace(/\n/g, ' ').replace(/\s+/g, ' '))
    .filter(Boolean);
}

/** То же, но из файла. */
export function statementsOfFile(path) {
  return statementsOf(readFileSync(path, 'utf8'));
}
