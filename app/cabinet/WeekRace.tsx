import { Handshake, PhoneIncoming, PhoneOutgoing, Trophy } from 'lucide-react';
import type { WeekRace as Data } from '@/lib/db/week-race';
import { bestIn, champions, POINTS } from '@/lib/race';
import { plural } from '@/lib/plural';

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля',
  'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const day = (iso: string) => `${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const pts = (n: number) => `${n} ${plural(n, 'очко', 'очка', 'очков')}`;

/**
 * «Гонка недели»: кто впереди, кто догоняет, и чемпион прошлой недели.
 *
 * Показываются те, у кого есть очки, и сам смотрящий — даже с нулём.
 * Чужие нули списком были бы доской позора, а не гонкой.
 */
export function WeekRace({ r }: { r: Data }) {
  const crowned = champions(r.last);
  const champion = new Set(crowned.map((c) => c.id));
  const rows = r.now.filter((a) => a.points > 0 || a.id === r.me);
  const top = Math.max(1, ...rows.map((a) => a.points));
  const started = rows.some((a) => a.points > 0);
  const best = {
    deals: bestIn(r.now, 'deals'), taken: bestIn(r.now, 'taken'), made: bestIn(r.now, 'made'),
  };

  return (
    <section className="card race">
      <div className="head">
        <h2>Гонка недели</h2>
        <p className="key">{day(r.from)} — {day(r.to)}, итог в воскресенье вечером</p>
      </div>

      {crowned.length > 0 ? (
        <div className="race-champion">
          <span className="race-cup"><Trophy size={26} aria-hidden /></span>
          <div>
            <small>{crowned.length > 1 ? 'Чемпионы прошлой недели' : 'Чемпион прошлой недели'}</small>
            <b>{crowned.map((c) => c.name).join(', ')}</b>
            <small>
              {pts(crowned[0].points)}
              {crowned.length === 1
                ? `: сделок ${crowned[0].deals}, принято ${crowned[0].taken}, позвонил ${crowned[0].made}` : ''}
            </small>
          </div>
        </div>
      ) : null}

      {!started ? <p className="key">Неделя только началась: первые очки ещё не набраны.</p> : null}

      <ol className="race-list">
        {rows.map((a) => (
          <li key={a.id} data-first={a.place === 1 && a.points > 0 ? '' : undefined}>
            <div className="race-line">
              <span className="race-place">{a.points > 0 ? a.place : '–'}</span>
              <span className="race-name">
                {a.name}{a.id === r.me ? <em> (вы)</em> : null}
                {champion.has(a.id) ? (
                  <span className="race-badge" title="Чемпион прошлой недели">
                    <Trophy size={14} aria-hidden /><span className="sr">чемпион прошлой недели</span>
                  </span>
                ) : null}
              </span>
              <b>{a.points}</b>
            </div>
            <span className="race-track">
              {a.points > 0 ? <span style={{ width: `${Math.max(3, (a.points / top) * 100)}%` }} /> : null}
            </span>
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
                {a.points === 0 ? 'пока без очков'
                  : a.place === 1 ? 'впереди'
                  : a.behind === 0 ? 'вровень' : `догнать: ${a.behind}`}
              </span>
            </div>
          </li>
        ))}
      </ol>

      <p className="key race-rule">
        Сделка — {POINTS.deal} очков, принятый звонок — {POINTS.taken}, исходящий — {POINTS.made}.
        Один номер считается один раз за неделю.
      </p>
    </section>
  );
}
