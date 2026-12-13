'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setLeadsStatus } from './actions';
import { plural } from '@/lib/plural';

import { BULK_LEADS_FORM as LEADS_FORM } from '@/lib/bulk-forms';
const SEL = `input[form="${LEADS_FORM}"][name="ids"]`;

/** Панель массовых действий над заявками: галочки в строках привязаны к ней атрибутом form. */
export function BulkLeads() {
  const router = useRouter();
  const [count, setCount] = useState(0);
  const [total, setTotal] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    const recount = () => {
      setCount(document.querySelectorAll(`${SEL}:checked`).length);
      setTotal(document.querySelectorAll(SEL).length);
    };
    document.addEventListener('change', recount);
    recount();
    return () => document.removeEventListener('change', recount);
  }, []);

  const toggleAll = (on: boolean) => {
    document.querySelectorAll<HTMLInputElement>(SEL).forEach((i) => { i.checked = on; });
    setCount(on ? total : 0);
  };

  const apply = (status: string) => {
    const ids = [...document.querySelectorAll<HTMLInputElement>(`${SEL}:checked`)].map((i) => i.value);
    if (ids.length === 0) return;
    start(async () => {
      const r = await setLeadsStatus(ids, status);
      setMsg(`Готово: ${r.done} ${plural(r.done, 'заявка', 'заявки', 'заявок')}`
        + (r.failed.length ? `. Не вышло: ${r.failed.join('; ')}` : ''));
      toggleAll(false);
      router.refresh();
    });
  };

  return (
    <form id={LEADS_FORM} className="bulk-bar" data-active={count > 0 ? 'true' : undefined}
          onSubmit={(e) => e.preventDefault()}>
      <label className="bulk-all">
        <input type="checkbox" checked={count > 0 && count === total}
               onChange={(e) => toggleAll(e.target.checked)} aria-label="Отметить все" />
        <span>{count > 0 ? `Отмечено: ${count}` : 'Отметьте заявки для действия'}</span>
      </label>
      <button type="button" className="btn primary" disabled={count === 0 || pending}
              onClick={() => apply('in_work')}>Взять в работу</button>
      <button type="button" className="btn" disabled={count === 0 || pending}
              onClick={() => apply('done')}>Отработаны</button>
      <button type="button" className="btn" disabled={count === 0 || pending}
              onClick={() => apply('spam')}>Спам</button>
      {msg ? <span className="bulk-msg" role="status">{msg}</span> : null}
    </form>
  );
}
