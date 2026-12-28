import { Moon, Sun } from 'lucide-react';
import { SLOTS, type Dial } from '@/lib/day-dial';
import { plural } from '@/lib/plural';

const C = 180;
/** Входящие растут наружу от этой окружности, исходящие — внутрь к центру. */
const IN_R = 112; const IN_LEN = 44;
const OUT_R = 102; const OUT_LEN = 24;

const point = (r: number, deg: number) => {
  // Полдень наверху, полночь внизу — как солнце, а не как на часах.
  const a = ((deg + 90) * Math.PI) / 180;
  return [C + r * Math.cos(a), C + r * Math.sin(a)] as const;
};
/** Деление круга: дольки между двумя радиусами. */
function wedge(slot: number, r0: number, r1: number): string {
  const step = 360 / SLOTS;
  const a0 = slot * step + 1.1; const a1 = (slot + 1) * step - 1.1;
  const f = ([x, y]: readonly [number, number]) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  return `M${f(point(r0, a0))}L${f(point(r1, a0))}A${r1} ${r1} 0 0 1 ${f(point(r1, a1))}L${f(point(r0, a1))}A${r0} ${r0} 0 0 0 ${f(point(r0, a0))}Z`;
}
const clock = (slot: number) =>
  `${String(Math.floor(slot / 2)).padStart(2, '0')}:${slot % 2 ? '30' : '00'}`;

/**
 * Круг суток: сколько звонят в каждые полчаса и сколько из этого без
 * ответа. Вывод стоит словами под кругом — он и есть смысл картинки, и
 * его слышит тот, кто картинки не видит.
 */
export function DayDial({ d, periodLabel }: {
  d: Dial & { whose: 'mine' | 'team' }; periodLabel: string;
}) {
  const top = Math.max(1, ...d.taken.map((n, i) => n + d.missed[i]));
  const topOut = Math.max(1, ...d.out);
  const hour = (h: number) => `${String(h % 24).padStart(2, '0')}:00`;

  return (
    <div className="dial">
      <div className="head">
        <h2>Когда звонят</h2>
        <p className="key">
          {d.whose === 'team' ? 'Вся команда' : 'Ваши звонки'}, {periodLabel}. Длиннее полоска — больше звонков
        </p>
      </div>
      <div className="dial-body">
        <svg viewBox="0 0 360 360" role="img"
             aria-label={`Звонки по часам суток: входящих ${d.totalIn}, из них без ответа ${d.totalMissed}, исходящих ${d.totalOut}`}>
          <circle className="dial-ring" cx={C} cy={C} r={IN_R - 5} />
          {d.taken.map((n, i) => {
            const all = n + d.missed[i];
            const r1 = IN_R + (n / top) * IN_LEN;
            const r2 = IN_R + (all / top) * IN_LEN;
            const out = (d.out[i] / topOut) * OUT_LEN;
            return (
              <g key={i}>
                <title>{`${clock(i)}–${clock((i + 1) % SLOTS)}: входящих ${all}, без ответа ${d.missed[i]}, исходящих ${d.out[i]}`}</title>
                {/* Пустые полчаса — тонкая черта: ночь должна читаться
                    как «никто не звонил», а не как дыра в круге. */}
                {all === 0 ? <path className="dial-none" d={wedge(i, IN_R, IN_R + 3)} /> : null}
                {n ? <path className="dial-taken" d={wedge(i, IN_R, r1)} /> : null}
                {d.missed[i] ? <path className="dial-missed" d={wedge(i, r1, r2)} /> : null}
                {out ? <path className="dial-out" d={wedge(i, OUT_R - out, OUT_R)} /> : null}
              </g>
            );
          })}
          {[3, 6, 9, 15, 18, 21].map((h) => {
            const [x, y] = point(170, h * 15);
            return <text key={h} x={x} y={y} className="dial-hour">{h}</text>;
          })}
          <Sun x={C - 9} y={1} width={18} height={18} className="dial-sky" aria-hidden />
          <Moon x={C - 8} y={342} width={16} height={16} className="dial-sky" aria-hidden />
          <text x={C} y={C - 2} className="dial-n">{d.totalIn}</text>
          <text x={C} y={C + 22} className="dial-t">{plural(d.totalIn, 'входящий', 'входящих', 'входящих')}</text>
        </svg>
        <div className="dial-side">
          <ul className="dial-legend">
            <li><i className="dial-taken" />Ответили<b>{d.totalIn - d.totalMissed}</b></li>
            <li><i className="dial-missed" />Без ответа<b>{d.totalMissed}</b></li>
            <li><i className="dial-out" />Звонили сами<b>{d.totalOut}</b></li>
          </ul>
          <p className="dial-say">
            {d.totalIn + d.totalOut === 0
              ? 'За этот период звонков не было.'
              : d.worst
                ? <>Чаще всего не отвечаем <b>с {hour(d.worst.hour)} до {hour(d.worst.hour + 1)}</b>: {d.worst.missed} из {d.worst.of}</>
                : 'Часа, в который звонки пропадают чаще других, пока нет.'}
          </p>
        </div>
      </div>
    </div>
  );
}
