import { denyCron } from '@/lib/cron-auth';
import { listHooks, moizvonkiConfig, subscribeFinish } from '@/lib/moizvonki';

export const dynamic = 'force-dynamic';

/**
 * Оформление подписки на call.finish и проверка, что она есть.
 *
 * Отдельный маршрут, а не кнопка в кабинете, и не часть расписания.
 * Причина: подписка оформляется ОДИН раз на аккаунт — при переезде на
 * новый адрес сайта или при смене секрета. Кнопка в кабинете означала бы
 * экран, права на него и журнал для действия, которое за всё время
 * выполнят дважды.
 *
 * Закрыт тем же секретом, что и расписание: маршрут меняет настройку во
 * внешнем сервисе и знает адрес с секретом вебхука.
 *
 * GET  — что сейчас подписано.
 * POST — подписать на call.finish.
 *
 * СЕКРЕТ НЕ ОТДАЁТСЯ. Адрес подписки содержит MOIZVONKI_WEBHOOK_SECRET,
 * и он же — единственное, что подтверждает подлинность входящего
 * события. Поэтому ответ говорит, подписано ли событие, но никогда не
 * показывает сам адрес: иначе секрет уехал бы в журнал того, кто дёрнул
 * маршрут.
 */

/** Адрес, на который сервис будет присылать события. */
function hookUrl(): { url: string } | { error: string } {
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  if (!site) return { error: 'NEXT_PUBLIC_SITE_URL не задан' };

  const secret = process.env.MOIZVONKI_WEBHOOK_SECRET;
  if (!secret) return { error: 'MOIZVONKI_WEBHOOK_SECRET не задан' };

  const base = site.replace(/\/+$/, '');
  return { url: `${base}/api/moizvonki/webhook?secret=${encodeURIComponent(secret)}` };
}

/**
 * Есть ли подписка на завершение звонка.
 *
 * Ответ сервиса приходит в неизвестной форме — то словарём, то строкой, —
 * поэтому проверяется НАЛИЧИЕ упоминания события в тексте ответа, как это
 * делает и вендорский модуль. Адрес при этом не разбирается и не
 * показывается.
 */
function subscribed(answer: unknown): boolean {
  return JSON.stringify(answer ?? '').includes('call.finish');
}

export async function GET(request: Request) {
  const denied = denyCron(request);
  if (denied) return Response.json({ error: denied }, { status: 401 });

  const settings = moizvonkiConfig();
  if ('error' in settings) return Response.json({ error: settings.error }, { status: 503 });

  try {
    const answer = await listHooks(settings.config);
    return Response.json({ subscribed: subscribed(answer) });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'не удалось прочитать подписки' },
      { status: 502 },
    );
  }
}

export async function POST(request: Request) {
  const denied = denyCron(request);
  if (denied) return Response.json({ error: denied }, { status: 401 });

  const settings = moizvonkiConfig();
  if ('error' in settings) return Response.json({ error: settings.error }, { status: 503 });

  const hook = hookUrl();
  if ('error' in hook) return Response.json({ error: hook.error }, { status: 503 });

  try {
    await subscribeFinish(settings.config, hook.url);

    // Проверяем отдельным запросом, а не верим ответу на подписку: у
    // сервиса он строкой «OK», и отличить принятую подписку от вежливого
    // молчания по ней нельзя.
    const answer = await listHooks(settings.config);
    return Response.json({ subscribed: subscribed(answer) });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'не удалось оформить подписку' },
      { status: 502 },
    );
  }
}
