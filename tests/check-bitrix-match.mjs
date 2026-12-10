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
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Модули берутся КАК ЕСТЬ: Node снимает типы сам. Раньше они снимались
// построчно регулярками, и это дважды ломалось от безобидной правки в
// исходнике — проверка падала не потому, что правило неверно, а потому
// что не разобрался разбор. Такая проверка хуже отсутствующей: она
// кричит не о том.
const {
  titleOfRequirement, normTitle, dayOfBitrix, pairDeals, matchPerson,
  pairByPhone, withTitle, resolveAuthor,
} = await import(join(root, 'lib/bitrix-match.ts'));
const { plainComment } = await import(join(root, 'lib/bitrix-text.ts'));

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
  ok('другое написание имени само не сводится', matchPerson('Исмаилов Нурзлан', agents), null);
  const same = new Map([['исмаилов нурзлан', { agentId: 'a2', kind: 'same_person', signed: false }]]);
  ok('но решение человека сильнее правила', matchPerson('Исмаилов Нурзлан', agents, same), 'a2');
  ok('решение не зависит от порядка слов', matchPerson('Нурзлан Исмаилов', agents, same), 'a2');

  // Два разных решения, которые нельзя путать.
  const moved = new Map([['байтемир осмонов', { agentId: 'a2', kind: 'handover', signed: true }]]);
  ok('тот же человек — подпись не нужна, поле автора верно',
    resolveAuthor('Исмаилов Нурзлан', agents, same), { agentId: 'a2', signed: false });
  ok('переданные записи достаются агенту, но подпись остаётся',
    resolveAuthor('Осмонов Байтемир', agents, moved), { agentId: 'a2', signed: true });
  ok('свой агент по правилу — без подписи',
    resolveAuthor('Кайрат Ражапов', agents), { agentId: 'a3', signed: false });
  ok('никого не нашли — никому, но с подписью',
    resolveAuthor('Кто-то Чужой', agents), { agentId: null, signed: true });

  // Подпись — отдельное решение, а не следствие рода: владелец попросил
  // оставить её на своих же записях, хотя поле автора и так верно.
  const selfSigned = new Map([['беков мирбек', { agentId: 'a3', kind: 'same_person', signed: true }]]);
  ok('тот же человек, но подпись оставлена по просьбе',
    resolveAuthor('Беков Мирбек', agents, selfSigned), { agentId: 'a3', signed: true });
  ok('одной фамилии мало', matchPerson('Жумакадыров', agents), null);
  ok('однофамильцы — отказ, а не монетка', matchPerson('Ражапов Кайрат', [
    ...agents, { id: 'a4', full_name: 'Ражапов Кайрат Бакытович' },
  ]), null);
  ok('пустое имя — никого', matchPerson(null, agents), null);
}

// Сторона предложения: сцепка собственника по телефону.
{
  const deals = [
    { ID: '1', TITLE: 'Квартира Киевская', CONTACT_ID: 'b1' },
    { ID: '2', TITLE: 'Без контакта', CONTACT_ID: null },
    { ID: '3', TITLE: 'Контакт без номера', CONTACT_ID: 'b2' },
    { ID: '4', TITLE: 'Чужой номер', CONTACT_ID: 'b3' },
    { ID: '5', TITLE: 'Номер на двоих', CONTACT_ID: 'b4' },
  ];
  const phones = new Map([['b1', '700111222'], ['b3', '700999888'], ['b4', '700555444']]);
  const ours = new Map([['700111222', ['c1']], ['700555444', ['c7', 'c8']]]);
  const p = pairByPhone(deals, phones, ours);

  ok('сделка собственника цепляется по телефону',
    p.pairs, [{ dealId: '1', contactId: 'c1', title: 'Квартира Киевская' }]);
  ok('сделка без контакта посчитана отдельно', p.noContact, 1);
  ok('контакт без номера посчитан отдельно', p.noPhone, 1);
  ok('незнакомый номер посчитан отдельно', p.unknownPhone, 1);
  ok('два контакта на номере — отказ, а не монетка', p.ambiguous, 1);

  ok('запись начинается с объекта',
    withTitle('Квартира Киевская', 'договорились на 15 число'),
    '«Квартира Киевская»\n\nдоговорились на 15 число');
  ok('без заголовка текст не обрастает кавычками',
    withTitle(null, 'договорились'), 'договорились');
}

// Текст комментария: разметка снимается, смысл остаётся.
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
