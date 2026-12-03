'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { moveRequirement } from './form-actions';
import { useCardDrag } from '../useCardDrag';
import type { RequirementListItem } from '@/lib/db/cabinet';
import { money, day } from '@/lib/list-params';
import { KIND_LABEL, areaText } from '@/lib/request-labels';

/**
 * Доска потребностей по состояниям.
 *
 * Потребность живёт дольше и тише сделки: она появляется, её уточняют,
 * по ней водят на показы — и в списке всё это выглядит одинаково, строкой
 * с тегом. Доска показывает, где клиент застрял, не читая каждую строку.
 *
 * ТРИ колонки двигаются, четвёртая — нет, и это не недоделка. «В сделке»
 * ставится созданием сделки из подбора (инвариант 2: сделка не бывает без
 * подбора и мандата), и будь эта колонка целью броска, слой доступа
 * отказал бы — то есть доска обещала бы то, чего не делает. Карточка,
 * брошенная на неё, возвращается на место, а под заголовком написано,
 * чем туда попадают.
 *
 * Закрытых и отвалившихся на доске нет вовсе — как и завершённых на
 * доске сделок. Им нужна причина, а причину перетаскиванием не называют;
 * для них есть карточка и фильтр в таблице.
 */
const COLUMNS: { key: string; title: string; note?: string }[] = [
  { key: 'new', title: 'Новая' },
  { key: 'qualified', title: 'Квалифицирована' },
  { key: 'in_showings', title: 'В показах' },
  { key: 'in_deal', title: 'В сделке', note: 'попадают созданием сделки из подбора' },
];

/** Колонки, в которые можно бросить. «В сделке» сюда не входит. */
type Status = 'new' | 'qualified' | 'in_showings';
const KEYS: readonly Status[] = ['new', 'qualified', 'in_showings'];
const MOVABLE = COLUMNS.filter((c) => (KEYS as readonly string[]).includes(c.key));

export function RequirementBoard({ rows }: { rows: RequirementListItem[] }) {
  const [pending, startTransition] = useTransition();
  const [moving, setMoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const move = (id: string, status: Status) => {
    setError(null);
    setMoving(id);
    const fd = new FormData();
    fd.set('id', id);
    fd.set('status', status);
    startTransition(async () => {
      const result = await moveRequirement(fd);
      setMoving(null);
      if (result.error) setError(result.error);
    });
  };

  const { dragging, over, handlers } = useCardDrag<Status>({
    keys: KEYS, onDrop: move, busy: pending,
  });

  return (
    <>
      {error ? <p className="error">{error}</p> : null}

      <div className="board">
        {COLUMNS.map((column) => {
          const cards = rows.filter((r) => r.status === column.key);
          // Целью броска колонка становится только через data-stage:
          // «в сделке» его не получает и поэтому карточку не примет.
          const target = (KEYS as readonly string[]).includes(column.key);

          return (
            <section
              key={column.key}
              className="board-col"
              data-stage={target ? column.key : undefined}
              data-over={over === column.key ? 'true' : undefined}
            >
              <h3 className="board-head">
                {column.title} <span className="key">{cards.length}</span>
              </h3>
              {column.note ? <p className="key board-note">{column.note}</p> : null}

              {cards.length === 0 ? (
                <p className="board-empty">пусто</p>
              ) : (
                cards.map((r) => {
                  // Двигать может ведущий агент или админ — тот же, кому
                  // это позволит слой доступа.
                  const act = r.can_act && column.key !== 'in_deal';

                  return (
                    <article
                      key={r.id}
                      className="board-card"
                      data-grab={act && !pending ? 'true' : undefined}
                      data-dragging={dragging === r.id ? 'true' : undefined}
                      data-busy={moving === r.id ? 'true' : undefined}
                      {...handlers(r.id, r.status as Status, act)}
                    >
                      <p className="board-title-row">
                        {act ? (
                          <span className="board-grip" data-grip aria-hidden="true">⠿</span>
                        ) : null}
                        <Link
                          className="board-title"
                          href={`/cabinet/requirements/${r.id}`}
                        >
                          {money(r.budget_min, r.budget_currency)}
                          {' – '}
                          {money(r.budget_max, r.budget_currency)}
                        </Link>
                      </p>

                      <p className="board-line">
                        {r.client_name
                          ?? <span className="hidden-contact">клиент скрыт</span>}
                      </p>

                      {/* Что ищут — главное на карточке потребности: по
                          этому её и узнают, а не по сумме. */}
                      <p className="key board-line">
                        {[
                          r.deal_type === 'sale' ? 'покупка' : 'аренда',
                          r.zones?.length ? r.zones.join(', ') : null,
                          r.kinds?.length
                            ? r.kinds.map((k) => KIND_LABEL[k] ?? k).join(', ')
                            : null,
                          r.rooms?.length ? `${r.rooms.join(', ')} комн.` : null,
                          areaText(r.area_min, r.area_max) || null,
                        ].filter(Boolean).join(' · ')}
                      </p>

                      <p className="key board-line">
                        ведёт {r.agent_name ?? '—'}
                        {' · '}
                        подборов {r.matches_count}
                        {' · '}
                        показов {r.showings_count}
                        {r.deadline ? ` · до ${day(r.deadline)}` : ''}
                      </p>

                      {act ? (
                        <div className="board-move">
                          {MOVABLE.filter((c) => c.key !== r.status).map((c) => (
                            <button
                              key={c.key}
                              type="button"
                              className="ghost"
                              disabled={pending}
                              onClick={() => move(r.id, c.key as Status)}
                              title={`Перенести в «${c.title}»`}
                            >
                              {c.title}
                            </button>
                          ))}
                        </div>
                      ) : column.key === 'in_deal' ? (
                        <p className="key board-line">дальше ведёт сделка</p>
                      ) : (
                        <p className="key board-line">ведёт другой агент</p>
                      )}
                    </article>
                  );
                })
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
