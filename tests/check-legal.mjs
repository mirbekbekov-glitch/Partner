// Юридические страницы: без почты для запросов их выкладывать нельзя.
// Проверка падает, пока PRIVACY_EMAIL пуст, и вместе с ней падает выкладка.
import { PRIVACY_EMAIL, PRIVACY_RU, PRIVACY_EN, DELETION_RU, DELETION_EN } from '../lib/legal.ts';

let bad = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok' : 'ПЛОХО'} — ${what}`); if (!ok) bad++; };

check(/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(PRIVACY_EMAIL), 'почта для вопросов о данных указана');
check(PRIVACY_RU.length === PRIVACY_EN.length, 'в политике одинаково разделов по-русски и по-английски');
check(DELETION_RU.length === DELETION_EN.length, 'на странице удаления одинаково разделов');
check(PRIVACY_EN.some((s) => s.p.some((p) => /Threads/.test(p))), 'политика говорит про Threads');

if (bad) process.exit(1);
