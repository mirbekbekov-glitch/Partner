/**
 * Разметка самого агентства: schema.org RealEstateAgent.
 *
 * Объявления размечены давно (lib/listing-schema.ts), а агентство — нет,
 * и поисковик видел на liberterra.kg объявления без владельца. Карточка
 * агентства в выдаче Google и ответы ChatGPT/Perplexity на вопрос «какие
 * агентства в Бишкеке занимаются складами» строятся как раз из такой
 * разметки плюс упоминаний на других сайтах.
 *
 * sameAs — профили, которые точно наши. Поисковик склеивает по ним
 * сущность «Liberterra» из разных сайтов в одну. Чужой или
 * непроверенный адрес сюда не добавлять: он склеит нас с другой фирмой.
 *
 * Адреса офиса здесь нет намеренно: его нет и на сайте. Когда появится
 * (и тот же будет в Google Business Profile и 2ГИС), его надо добавить
 * в address — совпадение адреса во всех местах важнее самого адреса.
 */
import { AGENCY_NAME, AGENCY_PHONES, TELEGRAM_GROUP } from './agency';
import { siteUrl } from './site';

/** Профили агентства на других сайтах. Только проверенные. */
export const AGENCY_PROFILES = [
  TELEGRAM_GROUP.url,
  'https://t.me/Liberterra_kg_bot',
  'https://www.house.kg/liberterra',
  'https://stroka.kg/agency/2ca47fbc-0093-4b99-ad4d-c7186fe33f06',
  'https://www.instagram.com/liberterra.kg/',
  // Второй сайт агентства. Подтверждён владельцем 17 декабря 2026.
  'https://liberterra.city',
];

export function agencySchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'RealEstateAgent',
    '@id': siteUrl('/#agency'),
    name: AGENCY_NAME,
    url: siteUrl('/'),
    logo: siteUrl('/icon.png'),
    description:
      'Агентство недвижимости в Бишкеке: аренда и продажа коммерческой недвижимости (склады, офисы, торговые помещения, производство), квартир и домов.',
    telephone: AGENCY_PHONES.map((p) => p.href.replace('tel:', '')),
    areaServed: [
      { '@type': 'City', name: 'Бишкек' },
      { '@type': 'AdministrativeArea', name: 'Чуйская область' },
    ],
    address: { '@type': 'PostalAddress', addressLocality: 'Бишкек', addressCountry: 'KG' },
    knowsAbout: [
      'аренда складов', 'коммерческая недвижимость', 'аренда офисов',
      'продажа коммерческой недвижимости', 'аренда квартир', 'продажа квартир',
    ],
    knowsLanguage: ['ru', 'ky', 'en'],
    sameAs: AGENCY_PROFILES,
  };
}

/** JSON для <script type="application/ld+json">: «<» закрыл бы тег. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
