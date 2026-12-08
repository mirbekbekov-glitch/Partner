'use server';

import { requireAdmin } from '@/lib/db/session';
import { listHooks, moizvonkiConfig, subscribeFinish } from '@/lib/moizvonki';

/**
 * Подписка МоиЗвонки на завершение звонка.
 *
 * Маршрут для этого есть давно, но закрыт секретом расписания: его
 * знает только владелец, а значит проверить подписку мог только он — и
 * никто ни разу не проверил. Результат виден в данных: из ста
 * шестидесяти трёх звонков декабря НИ ОДИН не пришёл событием, все
 * до единого подобраны пятнадцатиминутным опросом. Вебхук был написан,
 * выложен и не работал, и узнать об этом было неоткуда.
 *
 * Поэтому проверка переезжает сюда, где у неё есть глаза: админ
 * открывает страницу и видит, подписан сервис или нет.
 *
 * СЕКРЕТ НЕ ПОКАЗЫВАЕТСЯ. Адрес подписки содержит
 * MOIZVONKI_WEBHOOK_SECRET, и он же — единственное, что подтверждает
 * подлинность входящего события. Ответ говорит, подписано ли событие,
 * но самого адреса не показывает никогда.
 */

export type Said = { ok: boolean; text: string };

function hookUrl(): { url: string } | { error: string } {
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  if (!site) return { error: 'NEXT_PUBLIC_SITE_URL не задан' };

  const secret = process.env.MOIZVONKI_WEBHOOK_SECRET;
  if (!secret) return { error: 'MOIZVONKI_WEBHOOK_SECRET не задан' };

  return { url: `${site.replace(/\/+$/, '')}/api/moizvonki/webhook?secret=${encodeURIComponent(secret)}` };
}

/** Подписано ли событие. Ответ сервиса приходит в неизвестной форме —
 *  то словарём, то строкой, — поэтому ищем упоминание в тексте. */
const subscribed = (answer: unknown) => JSON.stringify(answer ?? '').includes('call.finish');

/** Куда сервис шлёт события сейчас — и наш ли это адрес. */
export async function hookState(): Promise<Said> {
  try {
    await requireAdmin();

    const settings = moizvonkiConfig();
    if ('error' in settings) return { ok: false, text: settings.error };

    const mine = hookUrl();
    if ('error' in mine) return { ok: false, text: mine.error };

    const answer = await listHooks(settings.config);
    const text = JSON.stringify(answer ?? '');

    if (!subscribed(answer)) {
      return { ok: false, text: 'Сервис ни на что не подписан: звонки приходят только опросом, раз в 15 минут.' };
    }
    // Сравниваем ДО вопросительного знака: секрет в хвосте, и
    // показывать его нельзя, а подменённый адрес так всё равно виден.
    const base = mine.url.split('?')[0];
    return text.includes(base)
      ? { ok: true, text: 'Подписка есть и ведёт на наш адрес — звонки должны приходить сразу.' }
      : { ok: false, text: 'Подписка есть, но ведёт не на наш адрес. Нажмите «Подписать заново».' };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Не вышло.' };
  }
}

/** Подписать на call.finish. */
export async function subscribe(): Promise<Said> {
  try {
    await requireAdmin();

    const settings = moizvonkiConfig();
    if ('error' in settings) return { ok: false, text: settings.error };

    const mine = hookUrl();
    if ('error' in mine) return { ok: false, text: mine.error };

    await subscribeFinish(settings.config, mine.url);
    const after = await listHooks(settings.config);

    return subscribed(after)
      ? { ok: true, text: 'Подписали. Следующий разговор должен появиться через секунды, а не через четверть часа.' }
      : { ok: false, text: 'Сервис принял запрос, но подписки в ответе нет. Опрос продолжает работать.' };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Не вышло.' };
  }
}
