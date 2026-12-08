import { requireAdmin } from '@/lib/db/session';
import { Hook } from './Hook';

export const metadata = { title: 'Звонки' };
export const dynamic = 'force-dynamic';

export default async function CallsAdminPage() {
  try {
    await requireAdmin();
  } catch (e) {
    return (
      <>
        <h1>Звонки</h1>
        <p className="error">{e instanceof Error ? e.message : 'Страница недоступна.'}</p>
      </>
    );
  }

  return (
    <>
      <h1>Звонки</h1>
      <p className="sub">Почему разговор появляется не сразу</p>

      <div className="card stack">
        <p>
          Звонки попадают в CRM двумя путями. Первый — опрос: раз в
          пятнадцать минут мы сами спрашиваем МоиЗвонки, что нового.
          Второй — событие: сервис стучится к нам сразу, как разговор
          закончился.
        </p>
        <p className="key">
          Опрос работает всегда и ничего не теряет, но разговор виден в
          карточке не раньше, чем через четверть часа. Событие приносит
          его за секунды — если подписка на него оформлена. Проверить
          это можно здесь.
        </p>

        <Hook />
      </div>
    </>
  );
}
