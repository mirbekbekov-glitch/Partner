/**
 * Русское окончание по числу.
 *
 * Испытываются не «один и много», а ловушки: одиннадцать–четырнадцать,
 * которые по последней цифре просятся не в свою форму, и ноль, который
 * по виду не похож ни на что.
 */
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { plural } = await import(join(root, 'lib/plural.ts'));

let bad = 0;
const ok = (n, want) => {
  const got = plural(n, 'дело', 'дела', 'дел');
  const same = got === want;
  if (!same) bad += 1;
  console.log(`  ${same ? 'ok  ' : 'ПЛОХО'}  ${n} ${got}${same ? '' : ` (ждали «${want}»)`}`);
};

ok(1, 'дело');
ok(2, 'дела');
ok(3, 'дела');
ok(4, 'дела');
ok(5, 'дел');
ok(0, 'дел');

// Ловушка: по последней цифре 11 просится в «дело», 12–14 — в «дела».
ok(11, 'дел');
ok(12, 'дел');
ok(13, 'дел');
ok(14, 'дел');
ok(15, 'дел');

// А за двадцаткой правило по последней цифре снова работает.
ok(21, 'дело');
ok(22, 'дела');
ok(25, 'дел');
ok(101, 'дело');
ok(111, 'дел');
ok(1002, 'дела');

// Годы срока: до правки своё правило врало за двадцаткой — «21 лет».
const years = (n) => `${n} ${plural(n, 'год', 'года', 'лет')}`;
for (const [n, want] of [[1, '1 год'], [3, '3 года'], [5, '5 лет'],
  [11, '11 лет'], [21, '21 год'], [22, '22 года']]) {
  const got = years(n);
  const same = got === want;
  if (!same) bad += 1;
  console.log(`  ${same ? 'ok  ' : 'ПЛОХО'}  срок ${got}${same ? '' : ` (ждали «${want}»)`}`);
}

console.log(bad ? `\n  неверных окончаний: ${bad}` : '\n  окончания считаются по-русски');
process.exit(bad ? 1 : 0);
