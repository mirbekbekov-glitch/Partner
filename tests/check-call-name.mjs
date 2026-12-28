/**
 * Подпись по номеру: «Звонок +996707070730».
 *
 * Её пишет разбор звонка, а опознаёт форма правки — чтобы не ставить
 * номер в поле «Имя». Две стороны в разных файлах, и разойтись им
 * нельзя: разойдутся — агент снова будет стирать номер руками, а то и
 * сохранит его как имя клиента.
 *
 * Главное здесь — ГРАНИЦА. Признак должен ловить любую машинную подпись
 * и не трогать имя человека, даже когда в имени есть цифры.
 */
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { callStubName, isCallStubName, isImportStubName, isStubName } =
  await import(join(root, 'lib/call-name.ts'));
const { canonicalPhone } = await import(join(root, 'lib/db/normalize.ts'));

/** Ровно то, что делает разбор звонка. */
const stubOf = (phone) => callStubName(canonicalPhone(phone));

let bad = 0;
const ok = (name, got, want) => {
  const same = JSON.stringify(got) === JSON.stringify(want);
  if (!same) bad += 1;
  console.log(`  ${same ? 'ok  ' : 'ПЛОХО'}  ${name}${same ? '' : `\n          ждали ${JSON.stringify(want)}\n          вышло ${JSON.stringify(got)}`}`);
};

console.log('\n> подпись по номеру\n');

// Собранное узнаётся. Номер приходит в разном виде — разбор звонка
// приводит его к одному, и подпись выходит одна и та же.
for (const phone of ['+996707070730', '0707070730', '707070730', '0 707 07 07 30']) {
  ok(`собранное из «${phone}» узнаётся`, isCallStubName(stubOf(phone)), true);
}
ok('подпись собирается с кодом страны',
  stubOf('0707070730'), 'Звонок +996707070730');

// Иностранный номер не трогаем — подпись остаётся с ним как есть.
ok('иностранный номер тоже подпись',
  isCallStubName(stubOf('+7 495 123 45 67')), true);

// Подпись могли собрать из другого номера того же человека: сверять
// побуквенно с сегодняшним телефоном нельзя.
ok('подпись с чужого номера контакта всё равно подпись',
  isCallStubName('Звонок +996555112233'), true);

// А имя человека — не подпись, даже когда рядом стоят цифры.
ok('имя не подпись', isCallStubName('Жумаев Азамат'), false);
ok('пустое не подпись', isCallStubName(''), false);
ok('ничего не подпись', isCallStubName(null), false);
ok('слово «Звонок» без номера — не подпись',
  isCallStubName('Звонок'), false);
ok('«Звонок» с пояснением — не подпись',
  isCallStubName('Звонок по объявлению'), false);
ok('имя с цифрами — не подпись',
  isCallStubName('Звонок Азамат 2'), false);
ok('короткое число — не номер',
  isCallStubName('Звонок 112'), false);

/* ЗАГЛУШКА ИЗ ИМПОРТОВ. «Без имени» записано в поле имени у 3816
   контактов из 6995. Признак нужен, чтобы остальной код не считал её
   именем: на ней держатся и подпись в списках, и пропуск таких записей
   в поиске дубликатов. Граница здесь та же, что у подписи по номеру, —
   поймать машинное и не тронуть человека, которого правда так
   подписали в скобках или с уточнением. */
ok('заглушка импорта узнаётся', isImportStubName('Без имени'), true);
ok('регистр не важен', isImportStubName('без имени'), true);
ok('пробелы по краям не мешают', isImportStubName('  Без имени  '), true);
ok('имя не заглушка', isImportStubName('Жумаев Азамат'), false);
ok('пустое не заглушка', isImportStubName(''), false);
ok('ничего не заглушка', isImportStubName(null), false);
ok('подпись с пояснением — не заглушка',
  isImportStubName('Без имени (из Битрикса)'), false);
ok('подпись по номеру — не заглушка импорта',
  isImportStubName(stubOf('+996 555 11 22 33')), false);

// Общий вопрос «это вообще имя?» закрывает оба случая: спрашивают в коде
// именно его, и разойтись с частными признаками он не должен.
ok('общий признак ловит заглушку импорта', isStubName('Без имени'), true);
ok('общий признак ловит подпись по номеру',
  isStubName(stubOf('+996 555 11 22 33')), true);
ok('общий признак не трогает имя', isStubName('Жумаев Азамат'), false);
ok('общий признак не трогает пустое', isStubName(null), false);

// Разбор звонка и форма смотрят на одно и то же: если подпись начнут
// писать другими словами, этот тест упадёт первым.
const src = await import('node:fs').then((fs) =>
  fs.readFileSync(join(root, 'app/cabinet/funnels/call-actions.ts'), 'utf8'));
ok('разбор звонка берёт подпись из общего места',
  src.includes('callStubName(canonicalPhone(phone))') && !/`Звонок \$\{/.test(src), true);

/* Поиск дубликатов обязан пропускать заглушки: без этого группа по
   ключу «без» набирает полсотни пар из одних «Без имени» и выбирает
   квоту целиком, так что настоящие дубликаты до списка не доходят. */
const dup = await import('node:fs').then((fs) =>
  fs.readFileSync(join(root, 'lib/db/cabinet.ts'), 'utf8'));
ok('поиск дубликатов пропускает заглушки',
  /if \(isStubName\(c\.name\)\) continue;/.test(dup), true);

console.log(`\n  подпись по номеру: ${bad ? `ПРОВАЛОВ ${bad}` : 'сходится'}\n`);
process.exit(bad ? 1 : 0);
