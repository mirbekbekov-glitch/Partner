import Link from 'next/link';
import type { PipeStage } from '@/lib/db/dashboard';
import { plural } from '@/lib/plural';

const W = 1000;
const H = 120;

/**
 * Лента воронки: ширина — сколько заявок на этапе, оранжевое — забытые.
 *
 * Ширина по корню, а не по числу: рядом с девятью сотнями двадцать один
 * показ был бы волоском, и вся правая половина слилась бы в черту. Точные
 * числа стоят под лентой, поэтому для чтения вслух она скрыта.
 */
function Band({ stages }: { stages: PipeStage[] }) {
  const most = Math.max(1, ...stages.map((s) => s.n));
  const cell = W / stages.length;
  const at = stages.map((s, i) => {
    const t = s.n === 0 ? 2 : Math.max(5, 108 * Math.sqrt(s.n / most));
    return { x: cell * (i + 0.5), t, cold: s.n === 0 ? 0 : t * (s.quiet / s.n) };
  });
  // До краёв лента доходит прямой: иначе она обрывалась бы на первом числе.
  const all = [{ ...at[0], x: 0 }, ...at, { ...at[at.length - 1], x: W }];
  const f = (v: number) => v.toFixed(1);
  const run = (p: Array<[number, number]>) => p.slice(1).map(([x, y], i) => {
    const [px, py] = p[i];
    const m = f((px + x) / 2);
    return `C${m} ${f(py)} ${m} ${f(y)} ${f(x)} ${f(y)}`;
  }).join('');
  const area = (top: Array<[number, number]>, low: Array<[number, number]>) => {
    const back = [...low].reverse();
    return `M${f(top[0][0])} ${f(top[0][1])}${run(top)}L${f(back[0][0])} ${f(back[0][1])}${run(back)}Z`;
  };
  const up = all.map((p): [number, number] => [p.x, H / 2 - p.t / 2]);
  const low = all.map((p): [number, number] => [p.x, H / 2 + p.t / 2]);
  const cut = all.map((p): [number, number] => [p.x, H / 2 + p.t / 2 - p.cold]);

  return (
    <svg className="pipe-band" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <path className="pipe-all" d={area(up, low)} />
      <path className="pipe-cold" d={area(cut, low)} />
    </svg>
  );
}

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
          <Band stages={stages} />
          <ol style={{ '--n': stages.length } as React.CSSProperties}>
            {stages.map((s) => (
              <li key={s.key}>
                <Link className="pipe-stage" href={`/cabinet/requirements?stage=${s.key}${whose}`}>
                  <span>{s.label}</span>
                  <b>{s.n}</b>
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
