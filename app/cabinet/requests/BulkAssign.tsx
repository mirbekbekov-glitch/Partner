'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { archiveRequests, assignRequests } from './actions';
import { ARCHIVE_REASONS } from '@/lib/request-reasons';
import { plural } from '@/lib/plural';

import { BULK_REQUESTS_FORM as BULK_FORM } from '@/lib/bulk-forms';

/**
 * Панель массового назначения свободных заявок.
 *
 * Галочки стоят в строках таблицы и привязаны к этой форме атрибутом
 * form — таблица остаётся серверной, клиентская здесь только панель.
 * Агент берёт отмеченные себе; администратор может отдать их коллеге.
 */
export function BulkAssign({ admin, colleagues }: {
  admin: boolean; colleagues: Array<{ id: string; full_name: string }>;
}) {
  const router = useRouter();
  const [count, setCount] = useState(0);
  const [total, setTotal] = useState(0);
  const [to, setTo] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [reason, setReason] = useState<string>('overdue');
  const [pending, start] = useTransition();

  useEffect(() => {
    const recount = () => {
      setCount(document.querySelectorAll(`input[form="${BULK_FORM}"][name="ids"]:checked`).length);
      setTotal(document.querySelectorAll(`input[form="${BULK_FORM}"][name="ids"]`).length);
    };
    document.addEventListener('change', recount);
    recount();
    return () => document.removeEventListener('change', recount);
  }, []);

  const toggleAll = (on: boolean) => {
    document.querySelectorAll<HTMLInputElement>(`input[form="${BULK_FORM}"][name="ids"]`)
      .forEach((i) => { i.checked = on; });
    setCount(on ? total : 0);
  };

  const marked = () => [...document.querySelectorAll<HTMLInputElement>(
    `input[form="${BULK_FORM}"][name="ids"]:checked`,
  )].map((i) => i.value);

  const close = () => {
    const ids = marked();
    if (ids.length === 0) return;
    start(async () => {
      const r = await archiveRequests(ids, reason);
      setMsg(
        `Закрыто: ${r.done} ${plural(r.done, 'заявка', 'заявки', 'заявок')}`
        + (r.done > 0 ? '. Вернуть можно на вкладке «Закрытые»' : '')
        + (r.failed.length ? `. Не вышло: ${r.failed.join('; ')}` : ''),
      );
      setClosing(false);
      toggleAll(false);
      router.refresh();
    });
  };

  return (
    <form
      id={BULK_FORM}
      className="bulk-bar"
      data-active={count > 0 ? 'true' : undefined}
      onSubmit={(e) => {
        e.preventDefault();
        // Enter в списке причин отправил бы форму и НАЗНАЧИЛ отмеченное.
        if (closing) return;
        const ids = new FormData(e.currentTarget).getAll('ids').map(String);
        if (ids.length === 0) return;
        start(async () => {
          const r = await assignRequests(ids, to || null);
          setMsg(
            `Назначено: ${r.done} ${plural(r.done, 'заявка', 'заявки', 'заявок')}`
            + (r.failed.length ? `. Не вышло: ${r.failed.join('; ')}` : ''),
          );
          toggleAll(false);
          router.refresh();
        });
      }}
    >
      <label className="bulk-all">
        <input type="checkbox" onChange={(e) => toggleAll(e.target.checked)}
               checked={count > 0 && count === total}
               aria-label="Отметить все свободные" />
        <span>{count > 0 ? `Отмечено: ${count}` : 'Отметьте свободные заявки'}</span>
      </label>
      {/* Закрытие спрашивает причину и заменяет собой назначение: два
          списка и две кнопки рядом читались бы как одно действие. */}
      {closing ? (
        <>
          <select value={reason} onChange={(e) => setReason(e.target.value)}
                  aria-label="Причина закрытия">
            {ARCHIVE_REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <button type="button" className="btn primary" onClick={close}
                  disabled={count === 0 || pending}>
            {pending ? 'Закрываем…' : `Закрыть ${count}`}
          </button>
          <button type="button" className="btn ghost" onClick={() => setClosing(false)}>Отмена</button>
        </>
      ) : null}
      {admin && !closing ? (
        <button type="button" className="btn ghost" disabled={count === 0 || pending}
                onClick={() => setClosing(true)}>
          Закрыть
        </button>
      ) : null}
      {admin && !closing ? (
        <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="Кому назначить">
          <option value="">себе</option>
          {colleagues.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
        </select>
      ) : null}
      {closing ? null : (
        <button type="submit" className="btn primary" disabled={count === 0 || pending}>
          {pending ? 'Назначаем…' : to ? 'Назначить' : 'Взять себе'}
        </button>
      )}
      {msg ? <span className="bulk-msg" role="status">{msg}</span> : null}
    </form>
  );
}
