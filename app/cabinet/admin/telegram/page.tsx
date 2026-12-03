import { hookStatus } from '@/lib/db/telegram-webhook';
import { leadsChat } from '@/lib/telegram-send';
import { PointWebhook } from './PointWebhook';
import { GroupMessageForm } from './GroupMessageForm';

export const metadata = { title: 'Telegram' };
export const dynamic = 'force-dynamic';

export default async function TelegramPage() {
  // Проверка здесь, а не только в действии: иначе обычный агент увидел бы
  // кнопку, которая ему ответит отказом. Отказ перехватывается и
  // показывается строкой — как на соседних админских страницах: улетевшее
  // исключение дало бы «This page couldn't load» с кодом 500, то есть
  // соврало бы дважды — ничего не сломано, человеку просто сюда нельзя.
  let status;
  try {
    status = await hookStatus();
  } catch (e) {
    return (
      <>
        <h1>Telegram</h1>
        <p className="error">{e instanceof Error ? e.message : 'Страница недоступна.'}</p>
      </>
    );
  }

  return (
    <>
      <h1>Telegram</h1>
      <p className="sub">Какому боту принадлежит токен и куда нацелен обработчик</p>

      <div className="card stack">
        <p className="row">
          <span className="key">Бот</span>
          <span>{status.bot ? `@${status.bot}` : 'Telegram не ответил — проверьте токен'}</span>
        </p>
        <p className="row">
          <span className="key">Обработчик</span>
          <span>{status.url ?? 'не назначен'}</span>
        </p>
        <p className="row">
          <span className="key">В очереди</span>
          <span>{status.pending ?? '—'}</span>
        </p>
        {status.lastError ? (
          <p className="row">
            <span className="key">Последняя ошибка</span>
            <span>{status.lastError}</span>
          </p>
        ) : null}

        {status.here ? (
          <p className="key">
            Обработчик нацелен сюда — привязка Telegram агентами работает.
          </p>
        ) : (
          <p className="error">
            Обработчик нацелен не на этот сайт. Агенты не смогут привязать
            Telegram: бот не получит их код, и напоминания о задачах и показах
            им приходить не будут. На вход в кабинет это не влияет — он
            проверяет подпись сам, без обработчика.
          </p>
        )}

        {status.here && !status.buttons ? (
          <p className="error">
            Нажатия на кнопки Telegram сюда не присылает. Сообщения доходят, а
            решения админа по новичкам приходят именно нажатием — значит,
            кнопки под извещением будут молчать. Лечится здесь же: нажмите
            «Назначить заново».
          </p>
        ) : null}

        {status.secretSet ? null : (
          <p className="error">
            TELEGRAM_WEBHOOK_SECRET не задан на Worker. Без него обработчик
            отвечает отказом и тела запроса не читает — это защита, а не
            поломка, но привязка работать не будет, пока секрет не задан.
          </p>
        )}

        <PointWebhook here={status.here} />
      </div>

      <div className="card stack">
        <p className="key">
          Перевести обработчик можно только отсюда. Для этого нужны оба
          секрета сразу — токен бота и TELEGRAM_WEBHOOK_SECRET, — а второй
          хранится в Cloudflare зашифрованным и обратно не читается никем,
          включая владельца. Единственный, у кого на руках оба значения, —
          сам сайт. Наружу они не выходят: выше показаны только имя бота и
          адрес обработчика, и то и другое видно в Telegram и так.
        </p>
        <p className="key">
          Меняя бота, меняйте ПАРУ: секрет TELEGRAM_BOT_TOKEN на Worker и
          переменную TELEGRAM_BOT_USERNAME, а потом нажимайте кнопку выше.
          Площадка уже держала двух ботов сразу, и вход через Telegram при
          этом не мог работать в принципе: подпись ставит один бот, а
          проверяется она токеном другого.
        </p>
      </div>

      {/* Сообщение в группу — здесь же, а не отдельным пунктом меню: это
          та же страница про бота, только с другой стороны. Выше — что с
          ним, ниже — что ему сказать. */}
      <h2>Сообщение в группу</h2>
      <div className="card stack">
        <p>
          В эту же группу бот присылает заявки с сайта и объявления об
          объектах. Ручное сообщение встаёт рядом с ними: пометить заявку
          тестовой, предупредить о работах, позвать к объекту.
        </p>
        <p className="key">
          Отправку нельзя отменить — сообщение сразу видят все, кто в
          группе. Кто и что отправил, остаётся в журнале.
        </p>

        <GroupMessageForm chat={leadsChat()} />
      </div>
    </>
  );
}
