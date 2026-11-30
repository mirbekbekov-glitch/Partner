'use server';

import { submitRequest as acceptRequest } from '@/lib/db/requests';
import { BudgetTooLow, Invalid } from '@/lib/db/errors';
import { toMinor } from '@/lib/db/money';
import { waitUntil } from 'cloudflare:workers';
import { sendTelegram } from '@/lib/telegram-send';

/**
 * Код причины, а не готовая фраза: язык страницы знает форма, а не сервер.
 */
export type RequestError = 'BAD_PHONE' | 'BAD_INPUT' | 'TOO_MANY' | 'LOW_BUDGET' | 'OTHER';

/**
 * Ответ формы.
 *
 * `floor` заполняется только у LOW_BUDGET: форме нужны ЧИСЛА — порог,
 * валюта и число объявлений, — чтобы сказать человеку, сколько стоит
 * искомое, и предложить подставить. Разбирать их из фразы значило бы
 * писать разборщик собственных сообщений, который сломается на первом же
 * переводе.
 */
export type RequestResult = {
  ok: boolean;
  code: RequestError | null;
  floor?: { amount: number; currency: string; basedOn: number };
};

/**
 * Приём заявки с публичной страницы — и «что я ищу», и «что я отдаю».
 *
 * Здесь ничего не решается: все проверки живут в слое доступа
 * (lib/db/requests.ts) — границы полей, нормализация телефона, склейка
 * повторов, частота. Форма это удобство, а не защита, и проверка, живущая
 * только в этом файле, не значила бы ничего.
 *
 * Подпись с первым аргументом — требование useActionState. Благодаря ей
 * форма отправляется как POST и БЕЗ JavaScript: раньше при неудачной
 * загрузке скриптов браузер отправлял её обычным GET, и телефон человека
 * уезжал в адресную строку, в историю браузера и в журналы сервера.
 */
export async function submitRequest(
  _prev: RequestResult | null,
  formData: FormData,
): Promise<RequestResult> {
  const str = (k: string) => {
    const v = String(formData.get(k) ?? '').trim();
    return v === '' ? null : v;
  };
  const num = (k: string) => {
    const v = Number.parseInt(String(formData.get(k) ?? ''), 10);
    return Number.isFinite(v) && v > 0 ? v : null;
  };

  try {
    const phone      = String(formData.get('phone') ?? '');
    const name       = str('name');
    const deal       = str('deal');
    const offerDeal  = str('offer_deal');
    const spaceType  = str('space_type');
    const rooms      = num('rooms');
    const district   = str('district');
    const budget     = str('budget');
    const currency   = str('budget_currency') ?? 'USD';
    const wishes     = str('wishes');
    const whatsapp   = formData.get('whatsapp') === 'on';

    await acceptRequest({
      phone,
      name,
      deal,
      // Сторона заявки. Отдельного поля «сторона» в базе нет: заполненный
      // offer_deal и означает, что заявку оставил собственник.
      offer_deal: offerDeal,
      address: str('address'),
      // Подробный тип. housing_type слой доступа выводит из него сам —
      // два поля из формы разошлись бы, и заявка на кабинет приехала бы
      // заявкой на квартиру.
      space_type: spaceType,
      term_days_min: num('term_days_min'),
      term_days_max: num('term_days_max'),
      rooms,
      district,
      // Человек вводит бюджет в долларах или сомах, а в базе деньги целые
      // и минорные — перевод здесь, на границе формы.
      budget_minor: toMinor(budget),
      budget_currency: currency,
      wishes,
      consent: formData.get('consent') === 'on',
      whatsapp_on_phone: whatsapp,
      source: str('source'),
      // Приманка для ботов: поле скрыто от человека, но живо в разметке.
      // Заполнено — значит заполнял не человек. Слой доступа ответит как
      // при успехе, чтобы бот не знал, по какому признаку его отличили.
      trap: String(formData.get('website') ?? ''),
    });

    // Нотификация в Telegram-группу. Не блокирует ответ форме: ошибка
    // доставки не отменяет принятую заявку — заявка уже в базе.
    //
    // Но неудача записывается в журнал, и вот зачем. Это единственное
    // место, где поломка не видна НИКОМУ: человек получил «спасибо»,
    // заявка легла в базу, а в группу не пришло ничего — и узнать об
    // этом неоткуда, пока кто-нибудь не хватится заявки вручную.
    // Достаточно сменить бота и забыть позвать его в группу.
    //
    // waitUntil, а не голый вызов: Worker вправе оборвать незавершённое
    // вместе с ответом. Тогда не уходит ни сообщение, ни запись о том,
    // что оно не ушло, — то есть запись без waitUntil ничего бы не
    // гарантировала.
    const leadsChat = process.env.TELEGRAM_LEADS_CHAT ?? '@NedvizhimostKGZ';
    waitUntil(
      sendTelegram(leadsChat, buildLeadMessage({
        phone, name, deal, offerDeal, spaceType, rooms, district,
        budget, currency, wishes, whatsapp,
      })).then((error) => {
        if (error) {
          console.error(`заявка не ушла в группу ${leadsChat} — ${error}`);
        }
      }),
    );

    return { ok: true, code: null };
  } catch (e) {
    // По ТИПУ ошибки, а не по тексту: тип переживает перевод, текст нет.
    // Остальные ветки ниже всё ещё опознаются по фразе — это наследство,
    // и трогать его заодно значило бы менять то, о чём не просили.
    if (e instanceof BudgetTooLow) {
      return {
        ok: false,
        code: 'LOW_BUDGET',
        floor: { amount: e.floor, currency: e.currency, basedOn: e.basedOn },
      };
    }

    if (e instanceof Invalid) {
      const text = e.message;
      if (text.includes('номер телефона')) return { ok: false, code: 'BAD_PHONE' };
      if (text.includes('Слишком много')) return { ok: false, code: 'TOO_MANY' };
      return { ok: false, code: 'BAD_INPUT' };
    }
    return { ok: false, code: 'OTHER' };
  }
}

function buildLeadMessage(p: {
  phone: string; name: string | null;
  deal: string | null; offerDeal: string | null;
  spaceType: string | null; rooms: number | null;
  district: string | null; budget: string | null; currency: string;
  wishes: string | null; whatsapp: boolean;
}): string {
  const side = p.offerDeal
    ? (p.offerDeal === 'sale' ? 'Продаёт' : 'Сдаёт')
    : (p.deal === 'rent'     ? 'Ищет аренду' : 'Покупает');
  const lines: string[] = ['🏠 Новая заявка с liberterra.kg', '', `Сделка: ${side}`];
  if (p.spaceType) lines.push(`Тип: ${p.spaceType}${p.rooms ? `, ${p.rooms} ком.` : ''}`);
  if (p.district)  lines.push(`Район: ${p.district}`);
  if (p.budget)    lines.push(`Бюджет: ${Number(p.budget).toLocaleString('ru')} ${p.currency === 'KGS' ? 'сом' : '$'}`);
  lines.push('');
  if (p.name)  lines.push(`👤 ${p.name}`);
  lines.push(`📞 ${p.phone}${p.whatsapp ? ' ✅ WhatsApp' : ''}`);
  if (p.wishes) lines.push('', `💬 ${p.wishes}`);
  return lines.join('\n');
}
