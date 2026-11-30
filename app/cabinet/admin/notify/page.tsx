import { requireAdmin } from '@/lib/db/session';
import { leadsChat } from '@/lib/telegram-send';
import { GroupMessageForm } from './GroupMessageForm';

export const metadata = { title: 'Сообщение в группу' };
export const dynamic = 'force-dynamic';

export default async function NotifyGroupPage() {
  // Та же причина, что и на странице миниатюр: отказ перехватывается и
  // показывается строкой, а не улетает пятисоткой. Агенту сюда нельзя —
  // но это принятое решение, а не авария сайта.
  try {
    await requireAdmin();
  } catch (e) {
    return (
      <>
        <h1>Сообщение в группу</h1>
        <p className="error">{e instanceof Error ? e.message : 'Страница недоступна.'}</p>
      </>
    );
  }

  const chat = leadsChat();

  return (
    <>
      <h1>Сообщение в группу</h1>
      <p className="sub">От бота в {chat}</p>

      <div className="card stack">
        <p>
          В эту же группу бот присылает заявки с сайта. Ручное сообщение
          встаёт рядом с ними: пометить заявку тестовой, предупредить о
          работах, позвать к объекту.
        </p>
        <p className="key">
          Отправку нельзя отменить — сообщение сразу видят все, кто в
          группе. Кто и что отправил, остаётся в журнале.
        </p>

        <GroupMessageForm chat={chat} />
      </div>
    </>
  );
}
