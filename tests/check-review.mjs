// Вход проверяющих Meta: пароль из настроек и его сравнение.
import { reviewPasswordUsable, samePassword, MIN_REVIEW_PASSWORD } from '../lib/review-pass.ts';

let bad = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok' : 'ПЛОХО'} — ${what}`); if (!ok) bad++; };

const good = 'x'.repeat(MIN_REVIEW_PASSWORD);
check(!reviewPasswordUsable(undefined), 'без пароля в настройках вход закрыт');
check(!reviewPasswordUsable(''), 'пустой пароль не годится');
check(!reviewPasswordUsable('short-password'), 'короткий пароль не годится');
check(reviewPasswordUsable(good), 'длинный пароль годится');
check(samePassword(good, good), 'верный пароль принимается');
check(samePassword(` ${good} `, good), 'пробелы по краям не мешают');
check(!samePassword(good.slice(1), good), 'пароль короче на символ не принимается');
check(!samePassword(good + 'x', good), 'пароль длиннее на символ не принимается');
check(!samePassword('', good), 'пустой ввод не принимается');
check(!samePassword('y' + good.slice(1), good), 'другой первый символ не принимается');

if (bad) process.exit(1);
