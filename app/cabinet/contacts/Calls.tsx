import type { CallRow } from '@/lib/db/calls';
import { activityWhen } from '@/lib/activity-format';

/**
 * Звонки контакта: что было на линии.
 *
 * Серверный компонент: здесь нечего нажимать. Это осознанно — звонками
 * нельзя управлять из CRM, их привозит МоиЗвонки, и любая кнопка тут
 * обещала бы влияние, которого нет.
 *
 * Рядом с «Записями» (активностями), а не вместо них, и это разные вещи:
 * активность — то, что агент решил записать, звонок — то, что произошло.
 * Пропущенный звонок в двух строках ниже есть, а записи о нём нет и быть
 * не может.
 */

const DIRECTION_RU: Record<CallRow['direction'], string> = {
  in: 'входящий',
  out: 'исходящий',
  // Сервис прислал направление, которого мы не знаем. Честнее сказать
  // так, чем показать «входящий» наугад.
  unknown: 'направление неизвестно',
};

/**
 * Длительность разговора словами.
 *
 * Ноль и отсутствие — РАЗНЫЕ случаи: ноль означает «соединились, но не
 * говорили», а пусто — «сервис не сказал». Прочерк на оба сделал бы их
 * неотличимыми.
 */
function spoken(seconds: number | null): string {
  if (seconds == null) return '—';
  if (seconds === 0) return '0 с';

  const min = Math.floor(seconds / 60);
  const sec = seconds % 60;
  if (min === 0) return `${sec} с`;
  if (sec === 0) return `${min} мин`;
  return `${min} мин ${sec} с`;
}

export function Calls({ rows }: { rows: CallRow[] }) {
  return (
    <>
      <h2>Звонки ({rows.length})</h2>

      {rows.length === 0 ? (
        <p className="empty">
          Звонков по номерам этого контакта нет. Они появляются сами, когда
          телефония МоиЗвонки записала разговор по одному из его номеров.
        </p>
      ) : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Когда</th>
                <th>Направление</th>
                <th>Номер</th>
                <th>Разговор</th>
                <th>Кто</th>
                <th>Запись</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <span className="nowrap">{activityWhen(r.started_at)}</span>
                  </td>
                  <td data-l="Направление">
                    <span className="tag">{DIRECTION_RU[r.direction]}</span>
                  </td>
                  <td data-l="Номер">
                    <span className="nowrap">{r.client_phone}</span>
                  </td>
                  <td data-l="Разговор">
                    {r.answered === 1 ? (
                      <span className="nowrap">{spoken(r.duration)}</span>
                    ) : (
                      <span className="warn">не ответили</span>
                    )}
                  </td>
                  <td data-l="Кто">
                    {/* Имя агента, а если звонок сделал тот, кого в CRM нет,
                        то его почта из МоиЗвонки: «чей это звонок» должно
                        иметь ответ в любом случае. */}
                    {r.agent_name ?? r.user_account ?? '—'}
                  </td>
                  <td data-l="Запись">
                    {/* Свой маршрут, а не ссылка МоиЗвонки. Ссылка провайдера
                        открывается без авторизации — попав в разметку, она
                        уходит дальше копированием, и разговор клиента
                        слушают уже без всякой CRM. Поэтому в компонент
                        приходит только признак has_recording, а запись
                        отдаётся потоком через маршрут, который спрашивает
                        право на контакт. */}
                    {r.has_recording === 1 ? (
                      <a href={`/api/calls/${r.id}/recording`} target="_blank" rel="noopener">
                        прослушать
                      </a>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
