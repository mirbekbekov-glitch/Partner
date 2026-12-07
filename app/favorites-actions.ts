'use server';

import { catalogByIds, type CatalogItem } from '@/lib/db/catalog';
import { submitRequest } from '@/lib/db/requests';
import { Invalid } from '@/lib/db/errors';

/**
 * Избранное посетителя: показать и отправить агенту.
 *
 * Идентификаторы приходят ИЗ БРАУЗЕРА, то есть снаружи, и ничего о правах
 * не доказывают. Поэтому читаем их только через catalogByIds — витринный
 * запрос, который отдаёт исключительно опубликованные объекты и ровно те
 * поля, что видит любой посетитель. Ни адреса, ни собственника, ни
 * комиссии здесь нет и быть не может: подборкой человек делится.
 */
export async function favoriteItems(ids: string[]): Promise<CatalogItem[]> {
  if (!Array.isArray(ids)) return [];
  return catalogByIds(ids).catch(() => []);
}

export type FavSendResult = { ok: boolean; code: 'BAD_PHONE' | 'TOO_MANY' | 'OTHER' | null };

/**
 * Подборка уходит агенту обычной заявкой.
 *
 * Отдельной сущности «подборка клиента» здесь нет намеренно: агенту
 * нужна заявка — строка в ленте с телефоном, которую он берёт в работу.
 * Отобранные объекты уходят в пожелания ссылками, и агент открывает их
 * из карточки заявки.
 *
 * Все проверки — телефон, длина, частота, приманка — лежат в
 * submitRequest и остаются общими с остальными формами сайта.
 */
export async function sendFavorites(
  _prev: FavSendResult | null,
  formData: FormData,
): Promise<FavSendResult> {
  const ids = String(formData.get('ids') ?? '')
    .split(',').map((v) => v.trim()).filter(Boolean).slice(0, 60);

  try {
    const items = await catalogByIds(ids);
    const origin = String(formData.get('origin') ?? '').trim();
    const lang = String(formData.get('lang') ?? 'ru').trim() || 'ru';

    // Список — текстом, по строке на объект: агент читает заявку глазами,
    // и «ориентир, цена, ссылка» отвечает на всё, прежде чем он куда-то
    // перейдёт.
    const lines = items.map((o) => {
      const money = `${new Intl.NumberFormat('ru-RU').format(Math.round(o.price))} ${o.currency}`;
      const link = origin ? ` ${origin}/${lang}/objects/${o.id}` : '';
      return `• ${o.address} — ${money}${link}`;
    });

    const note = String(formData.get('note') ?? '').trim();
    const wishes = [
      `Подборка с сайта: ${items.length} объект(ов).`,
      ...lines,
      note ? `\nОт клиента: ${note}` : '',
    ].filter(Boolean).join('\n').slice(0, 2000);

    await submitRequest({
      phone: String(formData.get('phone') ?? ''),
      name: String(formData.get('name') ?? ''),
      wishes,
      consent: formData.get('consent') === 'on',
      source: 'избранное на сайте',
      trap: String(formData.get('trap') ?? ''),
    });

    return { ok: true, code: null };
  } catch (e) {
    if (e instanceof Invalid) {
      const text = String((e as Error).message ?? '');
      if (text.includes('телефон')) return { ok: false, code: 'BAD_PHONE' };
      if (text.includes('Слишком')) return { ok: false, code: 'TOO_MANY' };
    }
    return { ok: false, code: 'OTHER' };
  }
}
