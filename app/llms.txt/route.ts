import { AGENCY_NAME, AGENCY_PHONES, TELEGRAM_GROUP } from '@/lib/agency';
import { AGENCY_ADDRESS, AGENCY_PROFILES } from '@/lib/agency-schema';
import { catalogPage } from '@/lib/db/catalog';
import { publicMoney } from '@/lib/catalog-params';
import { spaceName } from '@/lib/i18n';
import { LANDINGS } from '@/lib/landings';
import { siteUrl } from '@/lib/site';

/**
 * llms.txt: короткая справка о сайте для ChatGPT, Perplexity и других
 * AI-поисковиков (формат llmstxt.org).
 *
 * Робот языковой модели читает страницу целиком, вместе с меню, фильтрами
 * и подвалом, и из этого шума ему надо понять, чем занимается агентство.
 * Здесь то же самое сказано прямо: кто мы, где работаем, как связаться,
 * какие страницы главные, — плюс свежие объекты витрины.
 *
 * Только данные витрины: этот файл публичнее любой страницы.
 */
export const dynamic = 'force-dynamic';

export async function GET() {
  const latest = await catalogPage({ pageSize: 30 }).catch(() => ({ items: [], total: 0 }));

  const lines = [
    `# ${AGENCY_NAME}`,
    '',
    `> ${AGENCY_NAME} — агентство недвижимости в Бишкеке (Кыргызстан). Основная специализация — коммерческая недвижимость: аренда и продажа складов, офисов, торговых и производственных помещений. Также квартиры и дома.`,
    '',
    `Офис: ${AGENCY_ADDRESS.text}.`,
    `Телефоны: ${AGENCY_PHONES.map((p) => p.display).join(', ')}.`,
    `Telegram-группа с объектами: ${TELEGRAM_GROUP.url}`,
    `Сайт: ${siteUrl('/')}`,
    '',
    '## Направления',
    '',
    ...LANDINGS.map((l) => `- [${l.h1}](${siteUrl(`/ru/${l.slug}`)}): ${l.description}`),
    '',
    '## Каталог',
    '',
    `- [Все объекты](${siteUrl('/ru')}): каталог объявлений агентства с ценами и фотографиями.`,
    `- [Оставить заявку](${siteUrl('/ru/request')}): описать, что ищете, — агенты подберут варианты.`,
    `- [Агенты](${siteUrl('/ru/agents')}): кто ведёт объекты.`,
    '',
    ...(latest.items.length > 0
      ? [
          '## Свежие объекты',
          '',
          ...latest.items.map((o) => {
            const what = spaceName('ru', o);
            const area = o.area ? `, ${o.area} м²` : '';
            const deal = o.deal_type === 'sale' ? 'Продажа' : 'Аренда';
            return `- [${deal}: ${what}${area}, ${o.address} — ${publicMoney('ru', o.price, o.currency)}](${siteUrl(`/ru/objects/${o.slug ?? o.id}`)})`;
          }),
          '',
        ]
      : []),
    '## Профили',
    '',
    ...AGENCY_PROFILES.map((u) => `- ${u}`),
    '',
  ];

  return new Response(lines.join('\n'), {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  });
}
