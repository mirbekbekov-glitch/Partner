import 'server-only';
import { one } from './sql';
import { Forbidden } from './errors';
import { verifiedTelegramId } from '../telegram-initdata';
import { startSession, type Agent } from './session';

/**
 * Вход через Telegram: без письма и без пароля.
 *
 * Зачем. Вход по ссылке на почту требует круга «ввести адрес — открыть
 * ящик — найти письмо — успеть за 15 минут», и повторять его приходится
 * на каждом устройстве. При этом кнопка бота открывает сайт прямо внутри
 * Telegram, у которого своё хранилище cookie: там этот круг начинается
 * заново, а ссылка из письма открывается вообще в другом окне.
 *
 * Как. Открывая мини-приложение, Telegram кладёт в адрес строку initData,
 * подписанную ключом бота. В ней — настоящий идентификатор отправителя.
 * Подделать её нельзя, не зная токена бота, поэтому подписи достаточно,
 * чтобы считать человека тем, кем он назвался. Дальше telegram_id ищется
 * среди агентов — привязка уже делается в профиле ради напоминаний.
 *
 * Сама проверка подписи живёт в lib/telegram-initdata.ts: там она без
 * базы и потому испытана отдельно.
 *
 * Почта никуда не девается: это второй вход, а не замена. Агент без
 * привязанного Telegram входит как раньше.
 */
export async function loginByTelegram(initData: string): Promise<Agent> {
  const telegramId = await verifiedTelegramId(
    initData, process.env.TELEGRAM_BOT_TOKEN ?? '',
  );

  if (telegramId === null) {
    throw new Forbidden('Telegram не подтвердил, кто вы. Войдите по почте.');
  }

  const agent = await one<Agent>(
    'select * from agents where telegram_id = ?', telegramId,
  );

  // Отказы намеренно разные по тексту: «подпись не сошлась» и «этот
  // Telegram ни к кому не привязан» лечатся по-разному, и молчать об
  // этом значит оставить человека гадать. Перебрать по ним чужие
  // учётные записи нельзя: чтобы дойти до второго ответа, нужна
  // подпись Telegram, а её без токена бота не собрать.
  if (!agent) {
    throw new Forbidden(
      'Этот Telegram ни к кому не привязан. Войдите по почте и привяжите его в профиле.',
    );
  }

  if (agent.status === 'blocked') {
    throw new Forbidden('Доступ отозван.');
  }

  // Ожидающего одобрения впускаем так же, как впускает письмо: сессия
  // есть, кабинет ещё закрыт, и экран ожидания скажет ему об этом сам.
  await startSession(agent.id);
  return agent;
}
