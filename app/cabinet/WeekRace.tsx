import type { CSSProperties } from 'react';
import { Handshake, PhoneIncoming, PhoneOutgoing, Trophy, Zap } from 'lucide-react';
import type { WeekRace as Data } from '@/lib/db/week-race';
import { bestIn, champions, onFire, POINTS } from '@/lib/race';
import { plural } from '@/lib/plural';
import { nameShort } from '@/lib/person-name';
import { RunnerToy, SitterToy } from './RaceToys';

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля',
  'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const day = (iso: string) => `${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const pts = (n: number) => `${n} ${plural(n, 'очко', 'очка', 'очков')}`;

/**
 * «Гонка недели»: кто впереди, кто догоняет, и чемпион прошлой недели.
 *
 * С очками бегут, без очков сидят на скамейке — все вместе, одной
 * строкой: по дорожке на каждого ноль занимал бы больше места, чем бег.
 */
export function WeekRace({ r }: { r: Data }) {
  const crowned = champions(r.last);
  const champion = new Set(crowned.map((c) => c.id));
  const rows = r.now.filter((a) => a.points > 0);
  const bench = r.now.filter((a) => a.points === 0);
  const top = Math.max(1, ...rows.map((a) => a.points));
  const started = rows.length > 0;
  const burning = onFire(r.now);
  const best = {
    deals: bestIn(r.now, 'deals'), taken: bestIn(r.now, 'taken'), made: bestIn(r.now, 'made'),
  };

  return (
    <section className="card race">
      <div className="head">
        <h2>Гонка недели</h2>
        <p className="key">{day(r.from)} — {day(r.to)}</p>
      </div>

      {/* Тёмная сцена в светлом кабинете — намеренно: свечение видно только
          на тёмном, и гонка узнаётся как место для азарта, а не работы. */}
      <div className="race-stage">
        {crowned.length > 0 ? (
          <div className="race-champion">
            <span className="race-cup"><Flame /><Trophy size={26} aria-hidden /></span>
            <div>
              <small>
                {crowned.length > 1 ? 'Чемпионы' : 'Чемпион'} прошлой недели, {pts(crowned[0].points)}
              </small>
              <b>{crowned.map((c) => nameShort(c.name)).join(', ')}</b>
            </div>
          </div>
        ) : null}

        {!started ? <p className="race-soon">Неделя только началась: первые очки ещё не набраны.</p> : null}

        <ol className="race-list">
          {rows.map((a) => {
            const share = a.points / top;
            const first = a.place === 1;
            const fire = a.id === burning;
            // Сделка на этой неделе — азот: шаг вдвое быстрее, до её конца.
            const nitro = a.deals > 0;
            const step = (1.05 - share * 0.5) / (nitro ? 2 : 1);
            return (
              <li key={a.id} data-first={first ? '' : undefined} data-fire={fire ? '' : undefined}
                data-nitro={nitro ? '' : undefined}
                /* --at — где бежит, --step — как быстро: ведущий делает
                   шаг за 0,55 с, отстающий заметно ленивее. */
                style={{ '--at': share.toFixed(3), '--step': `${step.toFixed(2)}s` } as CSSProperties}>
                <div className="race-line">
                  <span className="race-place">{a.place}</span>
                  <span className="race-name">
                    {nameShort(a.name)}{a.id === r.me ? <em> (вы)</em> : null}
                    {champion.has(a.id) ? <Badge /> : null}
                  </span>
                  {nitro ? (
                    <span className="race-nitro" title="Закрыл сделку на этой неделе">
                      <Zap size={13} aria-hidden />Азот ×2
                    </span>
                  ) : null}
                  <b>{a.points}</b>
                </div>
                <div className="race-lane" aria-hidden>
                  <RunnerToy>{fire ? <Trail /> : null}{nitro ? <Nitro /> : null}<RunnerFigure nitro={nitro} /></RunnerToy>
                  <span className="race-ground"><span /></span>
                </div>
                <div className="race-facts">
                  <span data-best={best.deals === a.id ? '' : undefined} title="Закрытые сделки">
                    <Handshake size={15} aria-hidden /><span className="sr">сделок</span>{a.deals}
                  </span>
                  <span data-best={best.taken === a.id ? '' : undefined} title="Принятые звонки, разные номера">
                    <PhoneIncoming size={15} aria-hidden /><span className="sr">принято</span>{a.taken}
                  </span>
                  <span data-best={best.made === a.id ? '' : undefined} title="Исходящие звонки, разные номера">
                    <PhoneOutgoing size={15} aria-hidden /><span className="sr">позвонил</span>{a.made}
                  </span>
                  <span className="race-gap">
                    {a.place === 1 ? 'впереди'
                      : a.behind === 0 ? 'вровень' : `догнать: ${a.behind}`}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>

        {bench.length > 0 ? (
          <div className="race-bench">
            <p>Отдыхают: первый звонок — и на дорожку</p>
            <ul>
              {bench.map((a, i) => (
                <li key={a.id} style={{ '--i': i } as CSSProperties}>
                  <SitterToy><SitterFigure /></SitterToy>
                  <span>
                    {nameShort(a.name)}{a.id === r.me ? <em> (вы)</em> : null}
                    {champion.has(a.id) ? <Badge /> : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <details className="race-rule">
        <summary>Как считаются очки</summary>
        <p className="key">
          Сделка — {POINTS.deal} очков, принятый звонок — {POINTS.taken}, исходящий — {POINTS.made}.
          Один номер считается один раз за неделю. Огонь — у кого больше всех звонков.
          Азот — за закрытую сделку: до конца недели бежишь вдвое быстрее.
        </p>
      </details>
    </section>
  );
}

/**
 * Бегун. Каждая линия нарисована дважды: широкая полупрозрачная даёт
 * свечение, узкая — саму фигуру. Фильтром размытия было бы короче, но
 * размытие движущегося пересчитывается на каждом кадре, и телефон на нём
 * греется; сдвиги и повороты почти бесплатны.
 */
function RunnerFigure({ nitro }: { nitro: boolean }) {
  const limb = (d: string) => (
    <><path className="glow wide" d={d} /><path className="glow" d={d} /><path d={d} /></>
  );
  const leg = (side: 'near' | 'far') => (
    <g className={`rf-thigh rf-${side}`}>
      {limb('M44 60V79')}
      <g className="rf-shin">{limb('M44 79V97H53')}</g>
    </g>
  );
  const arm = (side: 'near' | 'far') => (
    <g className={`rf-arm rf-${side}`}>
      {limb('M51 39V52L64 54')}
    </g>
  );
  return (
    <svg className="runner" viewBox="0 0 100 106" width="88" height="93">
      <g className="rf-body">
        {arm('far')}{leg('far')}
        {nitro ? (
          <g className="rf-tank">
            <rect x="30" y="36" width="13" height="23" rx="5" transform="rotate(18 36 47)" />
            <path d="M41 33L43 28" />
          </g>
        ) : null}
        {limb('M52 35L44 60')}
        <circle className="glow wide" cx="57" cy="20" r="13" />
        <circle className="glow" cx="57" cy="20" r="13" />
        <circle cx="57" cy="20" r="13" />
        <path className="rf-face" d="M63.5 17.5v2.5M60 25q4 2 6.5-1.5" />
        {/* Повязка: примета наших бегунов, концы летят за спиной. */}
        <path className="rf-band" d="M45 15.5Q57 10.5 69 15" />
        <path className="rf-band rf-tail" d="M45 15.5Q36 11 27 16M45 15.5Q37 17 30 24" />
        {leg('near')}{arm('near')}
      </g>
    </svg>
  );
}

/** Тот же человечек на скамейке: сидит и качает ногой. */
function SitterFigure() {
  const line = (d: string) => <><path className="glow" d={d} /><path d={d} /></>;
  return (
    <svg className="sitter" viewBox="0 -30 76 114" width="76" height="114" aria-hidden>
      {/* «Алма быш, оозума түш»: сидит и ждёт, когда яблоко созреет и само
          упадёт в рот. Поэтому голова запрокинута к ветке. */}
      <path className="st-twig" d="M78 -27Q66 -30 56 -23" />
      <path className="st-leaf" d="M66 -28Q70 -19 61 -17Q59 -24 66 -28Z" />
      <path className="seat" d="M6 58H70M14 58V80M62 58V80" />
      <g className="st-man">
        {line('M32 52H50V72H57')}
        {line('M32 52L48 54')}
        <g className="st-body">
          {line('M35 30L32 52')}
          {line('M35 34L40 46L50 49')}
          <g className="st-head" transform="rotate(-38 38 17)">
            <circle className="glow" cx="38" cy="17" r="11" /><circle cx="38" cy="17" r="11" />
            <path className="rf-face" d="M42 17h4M42 22.5h3" />
            <path className="rf-band" d="M28 13Q38 9 48 13M28 13Q23 17 24 24M28 13Q26 18 28 23" />
          </g>
        </g>
        <g className="st-leg">{line('M48 54L46 73L53 74')}</g>
        {/* За фигуру берутся где угодно, а не только за линию. */}
        <rect className="st-hit" x="22" y="4" width="38" height="72" />
      </g>
      {/* Яблоко — поверх человечка: его проносят у него перед носом. */}
      <g className="st-pull"><g className="st-fall"><g className="st-apple">
        <circle className="st-hit" cx="55" cy="-8" r="17" />
        <path className="st-twig" d="M56 -23L55 -15" />
        <path className="st-red" d="M55 -14C50 -18 43 -15 44 -8C45 -1 50 2 55 0C60 2 65 -1 66 -8C67 -15 60 -18 55 -14Z" />
        <path className="st-shine" d="M48 -10Q48 -6 50 -4" />
      </g></g></g>
    </svg>
  );
}

function Badge() {
  return (
    <span className="race-badge" title="Чемпион прошлой недели">
      <Trophy size={14} aria-hidden /><span className="sr">чемпион прошлой недели</span>
    </span>
  );
}

/** Огонь за спиной у того, у кого больше всех звонков: языки от плеч до пят, каждый в своём ритме. */
function Trail() {
  const tongue = 'M62 0C44-9 26 6 0-2 20 10 42 11 62 9Z';
  return (
    <svg className="race-trail" viewBox="0 0 70 90" width="62" height="80">
      {[[14, 6, 0.8], [2, 24, 1], [10, 42, 0.86], [0, 58, 0.96], [18, 74, 0.7]].map(([x, y, k], i) => (
        <g key={i} transform={`translate(${x} ${y}) scale(${k})`}>
          <path className="f1" d={tongue} style={{ animationDelay: `${-i * 0.17}s` }} />
          <path className="f2" d={tongue} style={{ animationDelay: `${-i * 0.23}s` }} />
        </g>
      ))}
    </svg>
  );
}

/** Азот: две синие струи из баллона, длиннее и ровнее огня. */
function Nitro() {
  const jet = 'M80 0C54-8 28-5 0 0C28 6 54 9 80 8Z';
  return (
    <svg className="race-jets" viewBox="0 0 90 40" width="84" height="37">
      <g transform="translate(0 8)"><path className="j1" d={jet} /><path className="j2" d={jet} /></g>
      <g transform="translate(16 26) scale(.8)"><path className="j1" d={jet} /><path className="j2" d={jet} /></g>
    </svg>
  );
}

/** Пламя под кубком чемпиона. */
function Flame() {
  return (
    <svg className="race-flame" viewBox="0 0 64 72" width="64" height="72" aria-hidden>
      <path className="f1" d="M32 2c3 12 20 18 20 40 0 16-9 27-20 27S12 58 12 43c0-9 5-13 7-21 4 4 6 7 6 12 6-8 9-19 7-32Z" />
      <path className="f2" d="M33 24c2 8 11 12 11 25 0 11-5 18-12 18s-12-7-12-16c0-7 4-9 5-14 3 3 4 5 4 8 3-5 5-12 4-21Z" />
    </svg>
  );
}
