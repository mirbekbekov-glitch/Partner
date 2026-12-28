/**
 * Защитные заголовки — на каждый ответ сайта.
 *
 * Стоят в worker/index.ts, а не в next.config: через него проходят и
 * страницы, и снимки, и файлы сборки, и ответы маршрутов.
 */
const HEADERS: ReadonlyArray<readonly [name: string, value: string]> = [
  // Только https, год. Без includeSubDomains: на поддоменах может стоять
  // чужое, и запереть его отсюда нельзя.
  ['strict-transport-security', 'max-age=31536000'],

  // Чужой сайт не может показать кабинет внутри своей страницы и обманом
  // заставить агента нажать. Telegram в списке нарочно: в браузерной
  // версии наше мини-приложение открывается именно так, и общий запрет
  // (X-Frame-Options, где исключений не бывает) отрезал бы вход оттуда.
  //
  // Откуда грузить скрипты и картинки, здесь НЕ ограничено: снимки лежат
  // на house.kg, плитки карты меняются настройкой, и забытый адрес
  // выглядел бы пустым местом у клиента.
  ['content-security-policy',
    "frame-ancestors 'self' https://*.telegram.org; base-uri 'self'; object-src 'none'"],

  // Файл — то, чем назвался: загруженный снимок не исполнится как скрипт.
  ['x-content-type-options', 'nosniff'],

  // Чужому сайту — только наш домен, без адреса страницы: в адресах
  // кабинета и подборок есть то, что посторонним знать незачем. Совсем
  // убрать нельзя: карта OpenStreetMap без источника плиток не отдаёт.
  ['referrer-policy', 'strict-origin-when-cross-origin'],

  // Этим сайт не пользуется. Датчики наклона не тронуты: ими крутят панораму.
  ['permissions-policy', 'camera=(), microphone=(), geolocation=()'],
];

/** Ответ с заголовками. Поставленное самим маршрутом не перебивается. */
export function withSecurity(response: Response): Response {
  // Заголовки бывают неизменяемыми — ответ пересобирается вокруг того же тела.
  const out = new Response(response.body, response);
  for (const [name, value] of HEADERS) {
    if (!out.headers.has(name)) out.headers.set(name, value);
  }
  return out;
}
