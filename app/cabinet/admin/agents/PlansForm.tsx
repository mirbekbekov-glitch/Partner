'use client';

import { useActionState } from 'react';
import { savePlans } from './actions';

/**
 * План по комиссии на месяц — по агенту.
 *
 * Дашборд сравнивает с ним факт и прогноз. Пустое поле — «плана нет», и
 * дашборд тогда не рисует черту плана вовсе: ноль был бы обещанием, что
 * агент заработает ноль, а не отсутствием цели.
 */
export function PlansForm({ month, rows }: {
  month: string;
  rows: Array<{ agent_id: string; name: string; fee: number | null }>;
}) {
  const [state, formAction, pending] = useActionState(savePlans, null);

  return (
    <div className="card" id="plans">
      <div className="head">
        <strong>План по комиссии</strong>
        {/* Месяц меняется обычной отправкой формы: адрес ?plan=2026-12. */}
        <form method="get" className="row">
          <label className="key" htmlFor="plan_month">месяц</label>
          <input id="plan_month" type="month" name="plan" defaultValue={month} />
          <button type="submit" className="ghost">Показать</button>
        </form>
      </div>
      <p className="key">
        В долларах, на агента. Пустое поле — плана нет. Дашборд сравнивает с планом закрытую
        комиссию и прогноз; у команды план — сумма по агентам.
      </p>
      {rows.length === 0 ? (
        <p className="empty">Одобренных агентов нет.</p>
      ) : (
        <form action={formAction} className="stack" style={{ marginTop: 10 }}>
          <input type="hidden" name="month" value={month} />
          <table className="dash-table">
            <tbody>
              {rows.map((r) => (
                <tr key={r.agent_id}>
                  <th scope="row"><label htmlFor={`fee_${r.agent_id}`}>{r.name}</label></th>
                  <td>
                    <input id={`fee_${r.agent_id}`} name={`fee_${r.agent_id}`} inputMode="decimal"
                      defaultValue={r.fee ?? ''} placeholder="нет плана" style={{ maxWidth: 160 }} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row">
            <button type="submit" disabled={pending}>{pending ? 'Сохраняю…' : 'Сохранить план'}</button>
            {state?.error ? <span className="error">{state.error}</span> : null}
            {state?.saved ? <span className="key">Сохранено</span> : null}
          </div>
        </form>
      )}
    </div>
  );
}
