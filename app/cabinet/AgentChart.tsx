'use client';

import { useEffect, useRef, useState } from 'react';
import type { AgentSeries, StatMetric } from '@/lib/db/stats';

const METRICS: Array<{ id: StatMetric; label: string; money: boolean }> = [
  { id: 'fee', label: 'Комиссия', money: true },
  { id: 'objects', label: 'Объекты', money: false },
  { id: 'tasks', label: 'Задачи', money: false },
  { id: 'leads', label: 'Заявки', money: false },
];

const MONTH_RU = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн',
                  'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];

const sp = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/**
 * Сравнение агентов на одном графике.
 *
 * Клиентский, потому что показатель переключается без похода на сервер:
 * все четыре ряда приходят одним запросом, их немного, и перерисовка
 * локальная.
 *
 * Цвета серий — не статусные цвета системы. Те заняты смыслом (успех,
 * предупреждение, отказ), и «агент №4» того же цвета, что «ошибка», однажды
 * собьёт с толку. Набор проверен на различимость при дальтонизме и на
 * контраст с подложкой; в тёмной теме у него свои значения, а не осветление.
 *
 * Имя стоит у конца линии, а не только в легенде: прыгать глазами
 * «линия — легенда — обратно» на четырёх линиях утомительно. Легенда всё
 * равно есть — по ней читается итог за период.
 */
export function AgentChart({ months, agents, rate, skipped }: {
  months: string[];
  agents: AgentSeries[];
  rate: number | null;
  skipped: number;
}) {
  const [metric, setMetric] = useState<StatMetric>('objects');
  const [hover, setHover] = useState<number | null>(null);
  const [w, setW] = useState(760);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth || 760));
    ro.observe(el);
    setW(el.clientWidth || 760);
    return () => ro.disconnect();
  }, []);

  const m = METRICS.find((x) => x.id === metric)!;
  const sets = agents.map((a) => ({ id: a.id, name: a.name, data: a[metric] }));
  const labels = months.map((k) => MONTH_RU[Number(k.slice(5, 7)) - 1]);

  const peak = Math.max(0, ...sets.flatMap((s) => s.data));
  const empty = peak === 0;

  const narrow = w < 560;
  const H = narrow ? 190 : 230;
  const padL = narrow ? 36 : 50;
  // Поле справа — под самую длинную подпись, а не под «Мирбек». Имена
  // бывают в два слова, а у агента без имени подписью служит почта, и
  // фиксированные 78 точек такую выносили за край холста.
  const tails = sets.map((s) => shortName(s.name));
  const padR = narrow
    ? 12
    : Math.min(178, Math.max(...tails.map((t) => t.length * 6.6 + 27), 44));
  const padT = 12;
  const padB = 26;
  const iw = Math.max(40, w - padL - padR);
  const ih = H - padT - padB;

  // Потолок от ЧЕТВЕРТИ пика: ось получает ровно четыре шага, и верхняя
  // подпись называет значение, до которого график доходит, а не вдвое большее.
  // Для счётных показателей шаг обязан быть целым: «1.6 объектов» не бывает.
  const max = niceMax(peak, !m.money);
  const x = (i: number) => padL + (months.length < 2 ? iw / 2 : (iw * i) / (months.length - 1));
  const y = (v: number) => padT + ih - (v / max) * ih;

  const fmt = (v: number) => (m.money ? `${sp(v)} $` : sp(v));
  const totals = sets
    .map((s, i) => ({ ...s, i, total: s.data.reduce((a, b) => a + b, 0) }))
    .sort((a, b) => b.total - a.total);

  const ends = sets
    .map((s, i) => ({ name: tails[i], i, y: y(s.data[s.data.length - 1] ?? 0) }))
    .sort((a, b) => a.y - b.y);
  // Имена разъезжаются, когда линии сходятся: иначе подписи наезжают друг
  // на друга и перестают читаться.
  for (let k = 1; k < ends.length; k++) {
    if (ends[k].y - ends[k - 1].y < 13) ends[k].y = ends[k - 1].y + 13;
  }
  // Вылезшую за нижний край стопку поднимаем ЦЕЛИКОМ. Прижимать каждую
  // подпись к краю по отдельности нельзя: у двух агентов с нулём на конце
  // обе прижимались к одной точке и печатались одна поверх другой.
  const over = ends.length ? ends[ends.length - 1].y - (padT + ih) : 0;
  if (over > 0) ends.forEach((e) => { e.y -= over; });

  return (
    <section className="card ag-card">
      <div className="ag-head">
        <div>
          <h2>Агенты между собой</h2>
          <p className="key">
            {m.label} по месяцам, {months.length === 6 ? 'полгода' : `${months.length} мес.`}
          </p>
        </div>
        <div className="ag-seg" role="group" aria-label="Показатель">
          {METRICS.map((x2) => (
            <button
              key={x2.id}
              type="button"
              aria-pressed={metric === x2.id}
              onClick={() => { setMetric(x2.id); setHover(null); }}
            >
              {x2.label}
            </button>
          ))}
        </div>
      </div>

      <div className="ag-plot" ref={box}>
        {empty ? (
          <p className="ag-empty">
            {metric === 'fee'
              ? 'Закрытых сделок за этот период нет — считать комиссию не из чего.'
              : `За этот период ничего не набралось: ${m.label.toLowerCase()} ещё не появились.`}
          </p>
        ) : (
          <svg
            viewBox={`0 0 ${w} ${H}`}
            width={w}
            height={H}
            role="img"
            aria-label={`${m.label} по агентам и месяцам`}
            onMouseLeave={() => setHover(null)}
          >
            {[0, 1, 2, 3, 4].map((g) => {
              const gv = (max * g) / 4;
              return (
                <g key={g}>
                  <line x1={padL} y1={y(gv)} x2={padL + iw} y2={y(gv)}
                        stroke="var(--line)" strokeWidth="1"
                        strokeDasharray={g ? '2 4' : undefined} />
                  <text x={padL - 8} y={y(gv) + 3.5} textAnchor="end" fontSize="10"
                        fontWeight="600" fill="var(--muted)">{axisTxt(gv, m.money)}</text>
                </g>
              );
            })}

            {sets.map((s, i) => (
              <g key={s.id}>
                <path d={smooth(s.data.map((v, k) => [x(k), y(v)]))} fill="none"
                      stroke={`var(--ag${i + 1})`} strokeWidth="2"
                      strokeLinecap="round" strokeLinejoin="round" />
                <circle cx={x(s.data.length - 1)} cy={y(s.data[s.data.length - 1] ?? 0)}
                        r="4" fill={`var(--ag${i + 1})`}
                        stroke="var(--bg)" strokeWidth="2" />
              </g>
            ))}

            {/* Кружок цвета перед именем. Подписи разъезжаются, когда линии
                сходятся, и имя теряет связь со своим концом: по одному
                положению уже не понять, чьё оно. Сам текст остаётся обычным
                цветом — цветной текст на мелком кегле читается хуже. */}
            {!narrow && ends.map((e) => {
              const ly = Math.max(e.y, padT + 4);
              return (
                <g key={e.i}>
                  <circle cx={padL + iw + 11} cy={ly} r="3.5" fill={`var(--ag${e.i + 1})`} />
                  <text x={padL + iw + 19} y={ly + 3.5}
                        fontSize="11" fontWeight="700" fill="var(--fg)">{e.name}</text>
                </g>
              );
            })}

            {labels.map((l, i) => (
              (i % (narrow && labels.length > 7 ? 2 : 1) === 0 || i === labels.length - 1) ? (
                <text key={i} x={x(i)} y={H - 8} textAnchor="middle" fontSize="10"
                      fontWeight="600" fill="var(--muted)">{l}</text>
              ) : null
            ))}

            {hover !== null ? (
              <line x1={x(hover)} y1={padT} x2={x(hover)} y2={padT + ih}
                    stroke="var(--muted)" strokeWidth="1" strokeDasharray="3 3" />
            ) : null}

            {months.map((_, i) => (
              <rect key={i} x={x(i) - iw / Math.max(1, months.length - 1) / 2} y={padT}
                    width={iw / Math.max(1, months.length - 1)} height={ih}
                    fill="transparent" onMouseMove={() => setHover(i)} />
            ))}
          </svg>
        )}

        {hover !== null && !empty ? (
          <div className="ag-tip" style={{
            left: `clamp(80px, ${(x(hover) / w) * 100}%, calc(100% - 80px))`,
          }}>
            <span className="ag-tip-mo">{labels[hover]}</span>
            {sets.map((s, i) => ({ s, i, v: s.data[hover] }))
              .sort((a, b) => b.v - a.v)
              .map(({ s, i, v }) => (
                <span key={s.id} className="ag-tip-row">
                  <i style={{ background: `var(--ag${i + 1})` }} />
                  {s.name}<b>{fmt(v)}</b>
                </span>
              ))}
          </div>
        ) : null}
      </div>

      <div className="ag-legend">
        {totals.map((t) => (
          <span key={t.id}>
            <i style={{ background: `var(--ag${t.i + 1})` }} />
            {t.name} — <b>{fmt(t.total)}</b>
          </span>
        ))}
      </div>

      {metric === 'fee' && (rate || skipped > 0) ? (
        <p className="key ag-note">
          {rate ? `Сомовые сделки сведены к долларам по курсу ${rate.toFixed(2)} с/$. `
                : ''}
          {skipped > 0
            ? `${skipped} сделок пропущено: валюта не доллары, а курса нет. `
            : ''}
          Истории курсов мы не храним, поэтому пересчёт идёт по сегодняшнему —
          для давних сделок это приблизительно.
        </p>
      ) : null}
    </section>
  );
}

/**
 * Короткая подпись у конца линии.
 *
 * У графика места на «Ражапов Кайрат» нет, а у агента без имени подписью
 * служит почта целиком. Берём то, по чему человека узнают: имя без фамилии,
 * у почты — часть до собачки. Полное имя никуда не девается — оно в легенде.
 */
function shortName(name: string): string {
  const base = name.includes('@') ? name.slice(0, name.indexOf('@')) : name.split(/\s+/)[0];
  return base.length > 12 ? `${base.slice(0, 11)}…` : base;
}

/**
 * Потолок оси: ровно четыре шага и ни одной подписи выше данных без нужды.
 *
 * integer — для счётных показателей. Объектов, задач и заявок дробное
 * количество не бывает, и ось, размеченная «0.8, 1.6, 2.4», предлагает
 * читателю несуществующие величины. Шаг там округляется вверх до целого.
 */
function niceMax(v: number, integer = false): number {
  if (v <= 0) return 4;
  const raw = v / 4;
  if (integer) {
    const pow = Math.max(1, Math.pow(10, Math.floor(Math.log10(raw))));
    const f = raw / pow;
    const ladder = [1, 2, 3, 4, 5, 6, 8, 10];
    return Math.ceil((ladder.find((s) => s >= f - 1e-9) ?? 10) * pow) * 4;
  }
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / pow;
  const ladder = [1, 1.5, 2, 3, 4, 5, 6, 8, 10];
  const step = ladder.find((s) => s >= f - 1e-9) ?? 10;
  return step * pow * 4;
}

/** Шаг 1,5 даёт половинки тысяч: 1500 обязано читаться «1.5k», а не «2k». */
function axisTxt(v: number, money: boolean): string {
  if (!money) return String(+v.toFixed(2));
  if (v >= 1000) { const k = v / 1000; return `${k % 1 === 0 ? k : +k.toFixed(1)}k`; }
  return String(Math.round(v));
}

/** Catmull-Rom в кубические Безье: линия без изломов на точках. */
function smooth(pts: Array<[number, number]>): string {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]} ${pts[0][1]}` : '';
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += `C${c1x.toFixed(1)} ${c1y.toFixed(1)},${c2x.toFixed(1)} ${c2y.toFixed(1)},`
      + `${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}
