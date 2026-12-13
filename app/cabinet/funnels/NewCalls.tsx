'use client';

import { useActionState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import type { NewCallRow } from '@/lib/db/calls';
import { activityWhen } from '@/lib/activity-format';
import { sortCall, type Sorted } from './call-actions';

/**
 * Колонка новых звонков.
 *
 * Карточка на НОМЕР, а не на звонок: человек, набравший трижды, — это
 * одно дело, и три карточки подряд агенты разбирали бы наперегонки.
 * Сколько раз звонили, видно подписью.
 *
 * Запись разговора прямо здесь: разбирают не номер, а то, о чём
 * говорили, и уходить за этим на другую страницу — значит не слушать
 * вовсе.
 */

const DIRECTION_RU = { in: 'входящий', out: 'исходящий', unknown: 'направление неизвестно' };

const FUNNELS = [
  { key: 'rent_in', label: 'Снять' },
  { key: 'buy', label: 'Купить' },
  { key: 'rent_out', label: 'Сдать' },
  { key: 'sell', label: 'Продать' },
] as const;

function Card({ r }: { r: NewCallRow }) {
  const router = useRouter();
  const [said, action, pending] = useActionState<Sorted | null, FormData>(sortCall, null);

  // Разобранный звонок ведёт туда, где с ним работают дальше: к заявке
  // или к форме объекта. Ждём ответа действия, а не угадываем заранее.
  useEffect(() => { if (said?.ok && said.go) router.push(said.go); }, [said, router]);

  return (
    <article className="card call-new">
      <div className="act-head">
        <span className="tag" data-dir={r.last_direction}>{DIRECTION_RU[r.last_direction]}</span>
        <span className="act-when">{activityWhen(r.last_at)}</span>
        {r.times > 1 ? <span className="warn">звонил {r.times} раза и больше</span> : null}
      </div>

      <p className="call-new-phone">{r.phone}</p>

      <p className="key">
        {r.answered === 1 ? 'разговор состоялся' : 'не ответили'}
        {/* Чьё это — важно администратору: он видит все и разбирает
            зависшее. Своему агенту строка ничего не добавляет, но и не
            мешает: имя у него всегда своё. */}
        {r.agent_name ? ` · номер ${r.agent_name}` : ''}
      </p>

      {r.has_recording === 1 ? (
        <audio className="call-rec" controls preload="none"
               src={`/api/calls/${r.call_id}/recording`} />
      ) : null}

      <form action={action} className="call-new-form">
        <input type="hidden" name="phone" value={r.phone} />
        <input name="name" type="text" placeholder="Имя, если назвался"
               aria-label="Имя звонившего" />

        <div className="call-new-pick">
          {FUNNELS.map((f) => (
            <button key={f.key} type="submit" name="funnel" value={f.key} disabled={pending}>
              {f.label}
            </button>
          ))}
          <button type="submit" name="funnel" value="skip" className="ghost" disabled={pending}>
            не по делу
          </button>
        </div>
      </form>

      {said && !said.ok ? <p className="error">{said.text}</p> : null}
      {pending ? <p className="key">Заводим…</p> : null}
    </article>
  );
}

export function NewCalls({ rows }: { rows: NewCallRow[] }) {
  if (rows.length === 0) {
    return (
      <p className="empty">
        Новых звонков нет. Сюда попадают разговоры на ваш номер с теми,
        кого ещё нет ни у одного контакта: позвонили вам или вы позвонили
        впервые.
      </p>
    );
  }

  return (
    <div className="calls-board">
      {rows.map((r) => <Card key={r.phone_normalized} r={r} />)}
    </div>
  );
}
