/** Ссылки в заметках: адрес нажимается, знаки препинания в него не попадают. */
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { linkParts } = await import(join(root, 'lib/linkify.ts'));

let bad = 0;
const ok = (name, body, want) => {
  const parts = linkParts(body);
  const got = parts.filter((p) => p.href).map((p) => p.href);
  const same = JSON.stringify(got) === JSON.stringify(want) && parts.map((p) => p.text).join('') === body;
  if (!same) bad += 1;
  console.log(`  ${same ? 'ok  ' : 'ПЛОХО'}  ${name}${same ? '' : ` — вышло ${JSON.stringify(parts)}`}`);
};

ok('ссылка и слова после неё', 'https://www.osoo.kg/inn/02701201410181/ - возможно они', ['https://www.osoo.kg/inn/02701201410181/']);
ok('две ссылки строками', 'https://a.kg/1\nhttps://b.kg/2', ['https://a.kg/1', 'https://b.kg/2']);
ok('точка в конце фразы не ссылка', 'Смотри https://a.kg/x?y=1&z=2.', ['https://a.kg/x?y=1&z=2']);
ok('скобка фразы не ссылка', '(см. https://a.kg/x).', ['https://a.kg/x']);
ok('скобка адреса остаётся', 'https://a.kg/Дом_(Бишкек)', ['https://a.kg/Дом_(Бишкек)']);
ok('без ссылок текст цел', 'внесли задаток 30 процентов', []);
ok('javascript ссылкой не становится', 'javascript:alert(1) data:text/html,x', []);
ok('пустой адрес не ссылка', 'https:// и всё', []);

if (bad) { console.log(`\nПРОВАЛОВ: ${bad}`); process.exit(1); }
console.log('\nСсылки в заметках разбираются верно.');
