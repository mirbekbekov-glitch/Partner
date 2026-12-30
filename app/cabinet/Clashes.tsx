import Link from 'next/link';
import { Users } from 'lucide-react';
import type { ClashNotice } from '@/lib/db/clashes';
import { clashSeen } from './clash-actions';

/**
 * «Один клиент у двух агентов» — висит, пока не нажмут «Понятно».
 *
 * Стоит на дашборде и над новыми звонками: второй агент ищет свой звонок
 * именно там, а его там нет — номер уже записан за коллегой.
 */
export function Clashes({ rows }: { rows: ClashNotice[] }) {
  if (rows.length === 0) return null;
  return (
    <section className="card clash" aria-labelledby="clash-h">
      <div className="head">
        <h2 id="clash-h"><Users size={20} aria-hidden /> Один клиент у двух агентов</h2>
      </div>
      <ul>
        {rows.map((r) => (
          <li key={r.id}>
            <p>{r.body}</p>
            <div className="row">
              {r.path ? <Link className="btn" href={r.path}>Открыть карточку</Link> : null}
              <form action={clashSeen}>
                <input type="hidden" name="id" value={r.id} />
                <button type="submit" className="ghost">Понятно</button>
              </form>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
