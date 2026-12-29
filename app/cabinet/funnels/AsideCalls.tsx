'use client';

import { useActionState } from 'react';
import type { AsideCallRow } from '@/lib/db/calls';
import { activityWhen } from '@/lib/activity-format';
import { useToast } from '../Toaster';
import { returnCall, type Sorted } from './call-actions';

/**
 * Номера, отложенные как «не по делу».
 *
 * Сюда приходят проверить, не ушёл ли с рекламой настоящий клиент:
 * поэтому запись разговора стоит прямо здесь, а действие одно — вернуть.
 */
const DIRECTION_RU = { in: 'входящий', out: 'исходящий', unknown: 'направление неизвестно' };

function Card({ r }: { r: AsideCallRow }) {
  const { showToast } = useToast();
  const [said, action, pending] = useActionState<Sorted | null, FormData>(
    async (prev, form) => {
      const out = await returnCall(prev, form);
      // Карточка после возврата исчезает вместе со своим ответом —
      // поэтому об успехе говорит всплывающая строка, а не она сама.
      if (out.ok) showToast(out.text);
      return out;
    }, null,
  );
  return (
    <article className="card call-new">
      <div className="act-head">
        <span className="tag" data-dir={r.last_direction}>{DIRECTION_RU[r.last_direction]}</span>
        <span className="act-when">{activityWhen(r.last_at)}</span>
      </div>
      <p className="call-new-phone">{r.phone}</p>
      <p className="key">
        {r.answered === 1 ? 'разговор состоялся' : 'не ответили'}
        {r.agent_name ? ` · номер ${r.agent_name}` : ''}
      </p>
      {r.has_recording === 1 ? (
        <audio className="call-rec" controls preload="none"
               src={`/api/calls/${r.call_id}/recording`} />
      ) : null}
      <p className="key">
        {r.aside_by ? `Отметил ${r.aside_by}` : 'Отмечен'}, {activityWhen(r.aside_at)}
      </p>
      <form action={action} className="call-new-form">
        <input type="hidden" name="phone" value={r.phone} />
        <div className="call-new-pick">
          <button type="submit" name="funnel" value="return" disabled={pending}>
            {pending ? 'Возвращаем…' : 'Вернуть в новые'}
          </button>
        </div>
      </form>
      {said && !said.ok ? <p className="error">{said.text}</p> : null}
    </article>
  );
}

export function AsideCalls({ rows }: { rows: AsideCallRow[] }) {
  if (rows.length === 0) {
    return <p className="empty">Отложенных номеров нет. Сюда попадают те, кого отметили «не по делу».</p>;
  }
  return (
    <div className="calls-board">
      {rows.map((r) => <Card key={r.phone_normalized} r={r} />)}
    </div>
  );
}
