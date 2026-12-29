import Link from 'next/link';
import { doneText, type TeamDay } from '@/lib/db/team-digest';
import { hhmm } from '@/lib/db/digest';
import { nameShort } from '@/lib/person-name';

/**
 * «Команда сегодня» — у кого копится и кто прочитал утреннюю сводку.
 *
 * Те же числа, что в сообщении бота администратору, из того же расчёта.
 * Только администратору: проверку делает слой данных.
 *
 * Строками — те, у кого что-то есть. Остальные одной фразой под таблицей:
 * три строки нулей отодвигали бы тех, ради кого сюда смотрят.
 */
export function TeamToday({ t }: { t: TeamDay }) {
  const busy = t.people.filter((p) => p.busy);
  const idle = t.people.filter((p) => !p.busy);
  const unlinked = idle.filter((p) => !p.linked).map((p) => nameShort(p.name));
  const quiet = idle.filter((p) => p.linked).map((p) => nameShort(p.name));

  return (
    <section className="card team-today">
      <div className="head">
        <h2>Команда сегодня</h2>
        <p className="key">Сводка бота и у кого копится, {hhmm(t.at)}</p>
      </div>
      {busy.length === 0 ? (
        <p className="key dash-empty">Ни у кого ничего не ждёт.</p>
      ) : (
        <div className="dash-table-wrap">
          <table className="dash-table">
            <thead>
              <tr>
                <th>Агент</th><th>Сводка</th><th>Ждут звонки</th><th>Просрочено</th><th>Забыты после КП</th>
                <th>Разобрал вчера</th><th>Сегодня</th>
              </tr>
            </thead>
            <tbody>
              {busy.map((p) => (
                <tr key={p.id}>
                  <th scope="row">{nameShort(p.name)}</th>
                  <td data-l="Сводка"><span className="tag" data-tone={p.state.tone}>{p.state.text}</span></td>
                  <td data-l="Ждут звонки">
                    {p.calls > 0
                      ? <Link href={`/cabinet/funnels?f=calls&cagent=${p.id}`}>{p.calls}</Link> : '0'}
                  </td>
                  <td data-l="Просрочено задач">{p.late}</td>
                  <td data-l="Забыты после КП">
                    {p.forgotten}{p.recalled > 0 ? `, сегодня вспомнил ${p.recalled}` : ''}
                  </td>
                  <Done label="Разобрал вчера" text={doneText(p.callsBefore, p.tasksBefore)} />
                  <Done label="Разобрал сегодня" text={doneText(p.callsToday, p.tasksToday)} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {quiet.length > 0 ? <p className="key">Ничего не ждёт: {quiet.join(', ')}</p> : null}
      {unlinked.length > 0 ? (
        <p className="key">Дел нет, но Telegram не привязан: {unlinked.join(', ')}</p>
      ) : null}
    </section>
  );
}

function Done({ label, text }: { label: string; text: string | null }) {
  return <td data-l={label} data-none={text === null ? '' : undefined}>{text ?? 'ничего'}</td>;
}
