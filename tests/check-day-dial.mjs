/**
 * Круг суток на дашборде.
 *
 * Ошибиться здесь легко и незаметно: сдвиг на часовой пояс даст круг
 * правильной формы, повёрнутый на шесть часов, — и вывод «не берёте
 * трубку в пять утра» вместо «в одиннадцать».
 */
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { dayDial, SLOTS } = await import(join(root, 'lib/day-dial.ts'));

let bad = 0;
const ok = (name, got, want) => {
  const same = JSON.stringify(got) === JSON.stringify(want);
  if (!same) bad += 1;
  console.log(`  ${same ? 'ok  ' : 'ПЛОХО'}  ${name}${same ? '' : `   ждали ${JSON.stringify(want)}, вышло ${JSON.stringify(got)}`}`);
};
const call = (started_at, direction = 'in', answered = 0) => ({ started_at, direction, answered });

console.log('\n> круг суток\n');

const one = dayDial([call('2026-12-10T05:10:00.000Z')]);
ok('05:10 по Гринвичу — это 11:00–11:30 в Бишкеке', one.missed.indexOf(1), 22);
ok('без четверти — вторая половина часа', dayDial([call('2026-12-10T05:45:00.000Z')]).missed.indexOf(1), 23);
ok('поздний вечер переходит через полночь',
  dayDial([call('2026-12-10T18:05:00.000Z')]).missed.indexOf(1), 0);
ok('делений сорок восемь', one.missed.length, SLOTS);

const mix = dayDial([
  call('2026-12-10T05:00:00.000Z', 'in', 1), call('2026-12-10T05:00:00.000Z', 'in', 0),
  call('2026-12-10T05:00:00.000Z', 'out', 0), call('2026-12-10T05:00:00.000Z', 'unknown', 0),
  call('не дата', 'in', 0),
]);
ok('входящих два: исходящий, неизвестный и битый не в счёт', mix.totalIn, 2);
ok('без ответа один', mix.totalMissed, 1);
ok('исходящий без ответа пропущенным не считается', mix.totalOut, 1);
ok('два звонка — ещё не вывод о плохом часе', mix.worst, null);

const busy = dayDial([
  ...Array.from({ length: 4 }, () => call('2026-12-10T05:20:00.000Z')),
  call('2026-12-10T05:40:00.000Z', 'in', 1),
  ...Array.from({ length: 3 }, () => call('2026-12-10T15:20:00.000Z')),
]);
ok('худший час — где без ответа больше всего', busy.worst, { hour: 11, missed: 4, of: 5 });
ok('пусто — без вывода и без ошибок', dayDial([]).worst, null);

console.log(`\n  круг суток: ${bad ? `ПРОВАЛОВ ${bad}` : 'сходится'}\n`);
process.exit(bad ? 1 : 0);
