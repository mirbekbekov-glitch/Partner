'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { addStageTasks, logCall, type CallOutcome } from '../activity-actions';

/**
 * Быстрые действия карточки сделки: итог звонка в один клик и задачи
 * этапа. Записи ложатся в ленту ниже обычными звонками и задачами.
 */
export function CallOutcomeBar({ dealId }: { dealId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);

  const go = (outcome: CallOutcome, done: string) =>
    start(async () => {
      const r = await logCall('deal', dealId, outcome, note);
      if (r.error) {
        setMsg({ text: r.error, bad: true });
        return;
      }
      setNote('');
      setMsg({ text: done, bad: false });
      router.refresh();
    });

  return (
    <section className="quick-card" aria-label="Итог звонка">
      <div className="quick-head">
        <strong>Итог звонка</strong>
        <span className="quick-hint">одна кнопка вместо формы</span>
      </div>
      <input
        className="quick-note" value={note} onChange={(e) => setNote(e.target.value)}
        placeholder="коротко, о чём договорились (необязательно)" maxLength={500}
        aria-label="Комментарий к звонку"
      />
      <div className="quick-btns">
        <button type="button" className="btn primary" disabled={pending}
                onClick={() => go('reached', 'Звонок записан')}>
          Дозвонился
        </button>
        <button type="button" className="btn" disabled={pending}
                onClick={() => go('missed', 'Записано. Задача перезвонить стоит на завтра, 10:00')}>
          Не дозвонился
        </button>
        <button type="button" className="btn" disabled={pending}
                onClick={() => go('callback', 'Записано. Задача перезвонить стоит на завтра, 10:00')}>
          Просили перезвонить
        </button>
      </div>
      {msg ? (
        <p className={msg.bad ? 'warn' : 'quick-ok'} role="status">{msg.text}</p>
      ) : null}
    </section>
  );
}

export type StageItem = { body: string; state: 'done' | 'open' | 'none' };

export function StageChecklist({ dealId, stage, items }: {
  dealId: string; stage: string; items: StageItem[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const missing = items.filter((i) => i.state === 'none').length;
  const done = items.filter((i) => i.state === 'done').length;

  return (
    <section className="quick-card" aria-label={`Чек-лист этапа ${stage}`}>
      <div className="quick-head">
        <strong>Чек-лист этапа «{stage}»</strong>
        <span className="quick-hint">{done} из {items.length}</span>
      </div>
      <ul className="stage-list">
        {items.map((i) => (
          <li key={i.body} data-state={i.state}>
            <span className="stage-mark" aria-hidden="true">
              {i.state === 'done' ? '✓' : i.state === 'open' ? '•' : ''}
            </span>
            <span>{i.body}</span>
            <span className="stage-state">
              {i.state === 'done' ? 'сделано' : i.state === 'open' ? 'в задачах' : 'не поставлено'}
            </span>
          </li>
        ))}
      </ul>
      {missing > 0 ? (
        <button type="button" className="btn" disabled={pending}
                onClick={() => start(async () => {
                  const r = await addStageTasks(dealId);
                  setError(r.error);
                  if (!r.error) router.refresh();
                })}>
          {pending ? 'Ставим…' : `Поставить задачами (${missing})`}
        </button>
      ) : null}
      {error ? <p className="warn" role="status">{error}</p> : null}
    </section>
  );
}
