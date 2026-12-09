/**
 * Сцепка сделок Битрикса с заявками.
 *
 * Идентификатор сделки при переносе не сохранили, и восстановить его
 * можно только по заголовку и дню заведения. Цена ошибки несимметрична:
 * несцепленная сделка — потерянный комментарий, а сцепленная неверно —
 * чужой комментарий в чужой заявке, который уже не отличить от своего.
 * Поэтому испытываем прежде всего отказы: одинаковые заголовки, разные
 * дни, пустые половины ключа.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Модуль на TypeScript, сборки ради одного теста не заводим: типы
// снимаются построчно. Файл для того и держится без зависимостей.
const ts = readFileSync(join(root, 'lib/bitrix-match.ts'), 'utf8');
const js = ts
  .replace(/^export type [^\n]*;\n/gm, '')
  .replace(/^export type [\s\S]*?\n};\n/gm, '')
  .replace(/^type [\s\S]*?\n};\n/gm, '')
  .replace(/: Pairing\['[a-zA-Z]+'\]/g, '')
  .replace(/<T>\(rows: T\[\], key: \(row: T\) => string \| null\)/, '(rows, key)')
  .replace(/\(deals: MatchDeal\[\], reqs: MatchRequirement\[\]\): Pairing/, '(deals, reqs)')
  .replace(/\(text: string \| null\): string \| null/, '(text)')
  .replace(/\(title: string \| null\): string \| null/, '(title)')
  .replace(/\(dateCreate: string \| null\): string \| null/, '(dateCreate)')
  .replace(/\(title: string \| null, day: string \| null\): string \| null/, '(title, day)')
  .replace(/const map = new Map<string, T\[\]>\(\);/, 'const map = new Map();')
  .replace(/\(name: string\): string\[\]/, '(name)')
  .replace(/\(name: string \| null, agents: NamedAgent\[\]\): string \| null/, '(name, agents)')
  .replace(/const hits: string\[\] = \[\];/, 'const hits = [];');

const mod = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const { titleOfRequirement, normTitle, dayOfBitrix, pairDeals, matchPerson } = mod;

let bad = 0;
const ok = (name, got, want) => {
  const same = JSON.stringify(got) === JSON.stringify(want);
  if (!same) bad += 1;
  console.log(`  ${same ? 'ok  ' : 'ПЛОХО'}  ${name}${same ? '' : `\n          ждали ${JSON.stringify(want)}\n          вышло ${JSON.stringify(got)}`}`);
};

const req = (id, title, day) => ({
  id,
  requirements_text: `${title}\r\n\r\nИз Битрикс24: воронка «Снять в аренду», стадия «В ОЖИДАНИИ», заведена ${day}.`,
  origin_at: day.split('.').reverse().join('-'),
});
const deal = (ID, TITLE, iso) => ({ ID, TITLE, DATE_CREATE: iso });

ok('заголовок отрезан от приписки переноса',
  titleOfRequirement(req('r', 'Торговля', '21.01.2025').requirements_text), 'Торговля');
ok('текст без приписки — весь заголовок', titleOfRequirement('Просто текст'), 'Просто текст');
ok('пустой текст — ключа нет', titleOfRequirement(''), null);

ok('регистр, ё и двойные пробелы не мешают',
  normTitle('Склад  ЁЛКА '), normTitle('склад елка'));
ok('хвостовая запятая не мешает', normTitle('Торговля,'), 'торговля');
ok('день берётся из даты Битрикса', dayOfBitrix('2024-04-19T12:30:00+03:00'), '2024-04-19');

{
  const p = pairDeals([deal('1', 'Торговля,', '2025-01-21T10:00:00+03:00')],
                      [req('r1', 'Торговля', '21.01.2025')]);
  ok('один к одному — сцепка', p.pairs, [{ dealId: '1', requirementId: 'r1' }]);
}
{
  const p = pairDeals([deal('1', 'Склад', '2025-01-21T10:00:00+03:00'),
                       deal('2', 'Склад', '2025-01-21T18:00:00+03:00')],
                      [req('r1', 'Склад', '21.01.2025')]);
  ok('два одинаковых заголовка в один день — отказ', p.pairs, []);
  ok('и отказ записан как спорный', p.ambiguous.length, 1);
}
{
  const p = pairDeals([deal('1', 'Склад', '2025-01-21T10:00:00+03:00')],
                      [req('r1', 'Склад', '22.01.2025')]);
  ok('тот же заголовок в другой день не сцепляется', p.pairs, []);
  ok('сделка осталась одна', p.dealsAlone, 1);
  ok('заявка осталась одна', p.requirementsAlone, 1);
}
{
  const p = pairDeals([deal('1', null, '2025-01-21T10:00:00+03:00'),
                       deal('2', 'Склад', null)],
                      [{ id: 'r1', requirements_text: null, origin_at: '2025-01-21' }]);
  ok('без заголовка или без даты ключа нет', p.keyless, { deals: 2, requirements: 1 });
  ok('и ничего не сцеплено', p.pairs, []);
}

// Кто написал: сведение имён сотрудника и агента.
{
  const agents = [
    { id: 'a1', full_name: 'Жумакадыров Дастан Русланович' },
    { id: 'a2', full_name: 'Нурлан Исмаилов' },
    { id: 'a3', full_name: 'Ражапов Кайрат' },
  ];
  ok('отчество у нас не мешает', matchPerson('Жумакадыров Дастан', agents), 'a1');
  ok('порядок слов не важен', matchPerson('Кайрат Ражапов', agents), 'a3');
  ok('другое написание имени не сводится', matchPerson('Исмаилов Нурзлан', agents), null);
  ok('одной фамилии мало', matchPerson('Жумакадыров', agents), null);
  ok('однофамильцы — отказ, а не монетка', matchPerson('Ражапов Кайрат', [
    ...agents, { id: 'a4', full_name: 'Ражапов Кайрат Бакытович' },
  ]), null);
  ok('пустое имя — никого', matchPerson(null, agents), null);
}

// Текст комментария: разметка снимается, смысл остаётся.
const tsText = readFileSync(join(root, 'lib/bitrix-text.ts'), 'utf8');
const { plainComment } = await import(
  `data:text/javascript;base64,${Buffer.from(
    tsText
      .replace(/\(raw: string \| null\): string/, '(raw)')
      .replace(/\(_m, href: string, inner: string\)/, '(_m, href, inner)'),
  ).toString('base64')}`
);

ok('BB-коды снимаются', plainComment('[B]Созвон[/B] в пятницу'), 'Созвон в пятницу');
ok('ссылка сохраняет адрес',
  plainComment('смотри [URL=https://e.kg/1]тут[/URL]'), 'смотри тут (https://e.kg/1)');
ok('ссылка без своего текста не двоится',
  plainComment('[URL=https://e.kg/1]https://e.kg/1[/URL]'), 'https://e.kg/1');
ok('HTML-перенос строки становится переносом',
  plainComment('первая<br>вторая'), 'первая\nвторая');
ok('сущности раскрываются один раз', plainComment('a&amp;nbsp;b'), 'a&nbsp;b');
ok('пустой комментарий — пустая строка', plainComment(null), '');

console.log(bad ? `\n  неверных правил сцепки: ${bad}` : '\n  сцепка сделок с заявками верна');
process.exit(bad ? 1 : 0);
