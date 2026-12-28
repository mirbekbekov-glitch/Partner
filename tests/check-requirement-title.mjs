/**
 * Заголовок заявки: имя от телефонии — не пожелание, а номер в тексте не
 * должен быть виден тому, кому закрыт контакт.
 *
 * Испытывается прежде всего то, что трогать НЕЛЬЗЯ: бюджет и площадь
 * тоже числа.
 */
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { clientWish, maskPhones, missingLine, nameWithoutPhone } = await import(join(root, 'lib/requirement-title.ts'));

let bad = 0;
const ok = (name, got, want) => {
  const same = got === want;
  if (!same) bad += 1;
  console.log(`  ${same ? 'ok  ' : 'ПЛОХО'}  ${name}${same ? '' : `\n          ждали «${want}»\n          вышло «${got}»`}`);
};

ok('имя от телефонии — не пожелание', clientWish('+996 500 111 222 - Входящий звонок', true), '');
ok('один номер — не пожелание', clientWish('0500111222', true), '');
ok('исходящий тоже', clientWish('996500111222 — исходящий звонок', true), '');
ok('слова клиента остаются', clientWish('Массажный салон, центр', true), 'Массажный салон, центр');
ok('свой видит номер в тексте', clientWish('Склад, звонить 0500 111 222', true), 'Склад, звонить 0500 111 222');
ok('чужой номера не видит', clientWish('Склад, звонить 0500 111 222', false), 'Склад, звонить номер скрыт');
ok('после номера слова не слипаются', maskPhones('+996 500 111 222 Азамат, офис'), 'номер скрыт Азамат, офис');
ok('бюджет — не номер', maskPhones('до 100 000 000 сом, 500 м²'), 'до 100 000 000 сом, 500 м²');
ok('бюджет в долларах — не номер', maskPhones('100000 - 250000 $'), '100000 - 250000 $');
ok('номер из имени уходит', nameWithoutPhone('Мирлан 0500111222'), 'Мирлан');
ok('имя без номера цело', nameWithoutPhone('Нурбек уулу Азамат'), 'Нурбек уулу Азамат');
ok('имя из одного номера не становится пустым', nameWithoutPhone('0500111222'), '0500111222');

ok('скрытый номер со звонком — тоже не пожелание', clientWish('номер скрыт - Входящий звонок', false), '');
ok('скрытый номер среди слов не мешает', clientWish('Склад, звонить номер скрыт', false), 'Склад, звонить номер скрыт');
const none = { kinds: [], zones: [], area_min: null, area_max: null, budget_min: null, budget_max: null };
ok('пустая заявка названа одной фразой', missingLine(none), 'условия не записаны');
ok('названо, чего не хватает', missingLine({ ...none, kinds: ['flat'], area_max: 60 }), 'не хватает: бюджет, район');
ok('полная ни о чём не просит', missingLine({ kinds: ['flat'], zones: ['Центр'], area_min: 40, area_max: null, budget_min: null, budget_max: 700 }), '');

console.log(bad ? `\n  неверно: ${bad}` : '\n  заголовок заявки читается, номер закрыт');
process.exit(bad ? 1 : 0);
