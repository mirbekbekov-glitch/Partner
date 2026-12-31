import Link from 'next/link';
import type { PipeStage } from '@/lib/db/dashboard';
import { plural } from '@/lib/plural';
import { Roll } from './Roll';

/** Главный блок дашборда: где сейчас все клиенты и о ком забыли. */
export function Pipeline({ stages, mine }: { stages: PipeStage[]; mine: boolean }) {
  const total = stages.reduce((s, x) => s + x.n, 0);
  const quiet = stages.reduce((s, x) => s + x.quiet, 0);
  const whose = mine ? '&src=me' : '';

  return (
    <section className="pipe">
      <div className="pipe-head">
        <h2>Воронка сейчас</h2>
        <p>
          {total === 0 ? 'Заявок в работе нет'
            : <>В работе <b>{total.toLocaleString('ru-RU')}</b> {plural(total, 'заявка', 'заявки', 'заявок')}</>}
        </p>
        {quiet > 0 ? (
          <Link className="pipe-key" href={`/cabinet/requirements?quiet=1${whose}`}>
            <i aria-hidden />молчим больше месяца — <b>{quiet.toLocaleString('ru-RU')}</b>
          </Link>
        ) : null}
      </div>
      {total === 0 ? null : (
        <>
          <ol style={{ '--n': stages.length } as React.CSSProperties}>
            {stages.map((s) => (
              <li key={s.key}>
                <Link className="pipe-stage" href={`/cabinet/requirements?stage=${s.key}${whose}`}>
                  <span>{s.label}</span>
                  <b><Roll n={s.n} /></b>
                  {/* Вся полоска — заявки этапа, закрашенное — забытые. Числа
                      рядом те же, поэтому для чтения вслух она скрыта. */}
                  <i className="pipe-bar" aria-hidden>
                    {s.quiet > 0 ? <i style={{ width: `${Math.max(3, (s.quiet / s.n) * 100)}%` }} /> : null}
                  </i>
                </Link>
                {s.quiet > 0 ? (
                  <Link className="pipe-quiet" href={`/cabinet/requirements?stage=${s.key}&quiet=1${whose}`}
                    aria-label={`${s.label}: ${s.quiet} без движения больше месяца`}>
                    {s.quiet} {plural(s.quiet, 'забыта', 'забыты', 'забыто')}
                  </Link>
                ) : <span className="pipe-fine">{s.n > 0 ? 'забытых нет' : 'пусто'}</span>}
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
