'use client';

import { useOptimistic, useRef, useState, useTransition } from 'react';
import { useGlide } from '../glide';
import Link from 'next/link';
import { advanceDeal } from './actions';
import type { DealListItem } from '@/lib/db/cabinet';
import { money } from '@/lib/list-params';
import { plural } from '@/lib/plural';

/** Неделя на одном этапе — уже повод вмешаться. */
const STUCK_DAYS = 7;

function StageAge({ since }: { since: string }) {
  const days = Math.max(0, Math.floor((Date.now() - Date.parse(since)) / 86_400_000));
  return (
    <p className={`board-age${days >= STUCK_DAYS ? ' stuck' : ''}`} suppressHydrationWarning>
      {days === 0 ? 'на этапе с сегодня' : `${days} ${plural(days, 'день', 'дня', 'дней')} на этапе`}
    </p>
  );
}

/**
 * Доска сделок по этапам.
 *
 * Этапы те же четыре, что принимает слой доступа: закрытие и срыв сюда не
 * попадают намеренно. Закрытие требует финальной цены и фиксирует
 * комиссию, срыв — причины; перетаскиванием такое не делается, для них
 * есть карточка сделки.
 *
 * Перетаскивание — удобство, а не единственный путь: у каждой карточки
 * есть кнопки перехода. Мышь есть не у всех, и клавиатура с пальцем
 * должны уметь то же самое.
 *
 * Захват на Pointer Events, а НЕ на штатном HTML5 drag-and-drop. Тот на
 * тач-экранах не срабатывает вовсе: ни draggable, ни dragstart там не
 * возникают, и доска на телефоне превращалась в список с кнопками.
 *
 * Пальцем карточка берётся за ручку ⠿ — только у неё снят touch-action.
 * Будь перетаскиваемой вся карточка, колонку нельзя было бы прокрутить:
 * любое движение пальца уходило бы в перетаскивание. Мышью можно тянуть
 * за что угодно, кроме ссылки и кнопок.
 */
const STAGES: { key: Stage; title: string }[] = [
  { key: 'deposit', title: 'Аванс' },
  { key: 'documents', title: 'Документы' },
  { key: 'signing', title: 'Подписание' },
  { key: 'settlement', title: 'Расчёт' },
];

type Stage = 'deposit' | 'documents' | 'signing' | 'settlement';

/**
 * Итог колонки — по валютам, через разделитель.
 *
 * Пусто показывается прочерком, а не нулём: ноль утверждает, что денег
 * на этапе нет, а их там не посчитано — карточек нет вовсе. Разница
 * видна на закрытой сделке без комиссии: она на доску и не попадает, но
 * повод различать эти два случая остаётся.
 */
function columnSum(cards: DealListItem[]): string {
  const by = new Map<string, number>();
  for (const d of cards) {
    if (d.commission_total == null) continue;
    by.set(d.currency, (by.get(d.currency) ?? 0) + d.commission_total);
  }
  if (by.size === 0) return '—';
  return [...by].map(([cur, sum]) => money(sum, cur)).join(' · ');
}

type Drag = {
  id: string;
  from: Stage;
  el: HTMLElement;
  dx: number;
  dy: number;
  w: number;
  x0: number;
  y0: number;
  started: boolean;
};

export function Board({ rows }: { rows: DealListItem[] }) {
  const [pending, startTransition] = useTransition();
  const [dragging, setDragging] = useState<string | null>(null);
  /* Карточка встаёт на новый этап сразу, не дожидаясь ответа: раньше она
     прыгала назад и секунду спустя оказывалась в новой колонке. Отказал
     сервер — React сам возвращает её на прежнее место, рядом причина. */
  const [shown, place] = useOptimistic(rows, (list, to: { id: string; status: string }) =>
    list.map((x) => (x.id === to.id ? { ...x, status: to.status } as typeof x : x)));
  const snap = useGlide('.board', `${dragging} ${shown.map((x) => x.id + x.status).join()}`);
  const [over, setOver] = useState<Stage | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  // Перетаскивание кончается кликом по той же точке. Без этого отпускание
  // карточки над ссылкой уводило бы на страницу сделки.
  const justDragged = useRef(false);
  const dropped = useRef(false);

  const move = (id: string, status: Stage) => {
    setError(null);
    setMoving(id);
    const fd = new FormData();
    fd.set('id', id);
    fd.set('status', status);
    // После броска снимок уже снят — вместе с местом под курсором.
    if (!dropped.current) snap();
    dropped.current = false;
    startTransition(async () => {
      place({ id, status });
      const result = await advanceDeal(fd);
      setMoving(null);
      if (result.error) setError(result.error);
    });
  };

  const stageUnder = (x: number, y: number): Stage | null => {
    const el = document.elementFromPoint(x, y);
    const col = el instanceof Element ? el.closest('[data-stage]') : null;
    const key = col?.getAttribute('data-stage');
    return STAGES.some((s) => s.key === key) ? (key as Stage) : null;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLElement>, d: DealListItem) => {
    if (!d.can_act || pending) return;
    if (e.button) return;
    const t = e.target as HTMLElement;
    if (t.closest('button') || t.closest('a')) return;
    // Пальцем — только за ручку, иначе колонка перестанет прокручиваться.
    if (e.pointerType === 'touch' && !t.closest('[data-grip]')) return;

    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    drag.current = {
      id: d.id, from: d.status as Stage, el, w: r.width,
      dx: e.clientX - r.left, dy: e.clientY - r.top,
      x0: e.clientX, y0: e.clientY, started: false,
    };
    // Захват указателя: события продолжают приходить карточке, даже когда
    // палец ушёл за её границы. В обёртке, потому что брошенное здесь
    // исключение оставило бы карточку намертво приклеенной к курсору.
    try { el.setPointerCapture(e.pointerId); } catch { /* обойдёмся без захвата */ }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const g = drag.current;
    if (!g) return;
    if (!g.started) {
      // Порог: иначе обычное нажатие по карточке считалось бы перетаскиванием.
      if (Math.abs(e.clientX - g.x0) + Math.abs(e.clientY - g.y0) < 6) return;
      g.started = true;
      g.el.style.width = `${g.w}px`;
      setDragging(g.id);
    }
    e.preventDefault();
    g.el.style.left = `${e.clientX - g.dx}px`;
    g.el.style.top = `${e.clientY - g.dy}px`;
    setOver(stageUnder(e.clientX, e.clientY));
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    const g = drag.current;
    if (!g) return;
    drag.current = null;
    if (!g.started) { setDragging(null); setOver(null); return; }

    snap();
    g.el.style.width = '';
    g.el.style.left = '';
    g.el.style.top = '';
    justDragged.current = true;
    setDragging(null);
    setOver(null);

    // Отпустили мимо колонки — карточка возвращается на место, а не теряется.
    const to = stageUnder(e.clientX, e.clientY);
    if (to && to !== g.from) { dropped.current = true; move(g.id, to); }
  };

  return (
    <>
      {error ? <p className="error">{error}</p> : null}

      <div className="board">
        {STAGES.map((stage) => {
          const cards = shown.filter((d) => d.status === stage.key);

          return (
            <section
              key={stage.key}
              className="board-col"
              data-stage={stage.key}
              data-over={over === stage.key ? 'true' : undefined}
            >
              <h3 className="board-head">
                {stage.title} <span className="key">{cards.length}</span>
              </h3>

              {/* Сколько денег стоит на этапе. Агент смотрит на доску не
                  чтобы пересчитать карточки, а чтобы увидеть, где лежит
                  выручка: колонка из восьми мелких аренд и колонка из
                  одной продажи выглядят одинаково, пока не сложить.

                  Складывается КОМИССИЯ, а не цена объекта: на карточке
                  стоит она же, и два разных числа под одной подписью
                  заставляли бы гадать, какое из них про что.

                  По валютам раздельно. Сложить доллары с сомами нельзя,
                  а пересчитать нечем: курс сюда не приходит, и сумма по
                  старому курсу была бы придуманной. */}
              <p className="board-sum">{columnSum(cards)}</p>

              {cards.length === 0 ? (
                <p className="board-empty">пусто</p>
              ) : (
                cards.map((d) => (
                  <article
                    key={d.id}
                    className="board-card"
      data-glide={d.id}
                    data-grab={d.can_act && !pending ? 'true' : undefined}
                    data-dragging={dragging === d.id ? 'true' : undefined}
                    data-busy={moving === d.id ? 'true' : undefined}
                    onPointerDown={(e) => onPointerDown(e, d)}
                    onPointerMove={onPointerMove}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                    onClickCapture={(e) => {
                      if (!justDragged.current) return;
                      justDragged.current = false;
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                  >
                    <p className="board-title-row">
                      {d.can_act ? (
                        <span className="board-grip" data-grip aria-hidden="true">⠿</span>
                      ) : null}
                      <Link className="board-title" href={`/cabinet/deals/${d.id}`}>
                        {d.address}
                      </Link>
                    </p>

                    <p className="board-line">
                      {d.client_name ?? <span className="hidden-contact">клиент скрыт</span>}
                    </p>

                    <p className="board-money">
                      {money(d.commission_total, d.currency)}
                      {d.is_indicative ? <span className="key"> индикативно</span> : null}
                    </p>

                    {/* Сколько сделка стоит на этапе. Неделя без движения —
                        повод позвонить, и видно это должно быть на доске,
                        а не в карточке, до которой ещё надо дойти. */}
                    <StageAge since={d.stage_since} />

                    {/* Подвал — за чертой: сверху то, по чему сделку
                        узнают, снизу то, что смотрят, уже выбрав её. */}
                    <div className="board-foot">
                    <p className="key board-line">
                      {d.deal_type === 'sale' ? 'продажа' : 'аренда'}
                      {' · '}
                      {money(d.final_price ?? d.object_price, d.currency)}
                    </p>

                    {/* Переставить сделку может только её участник: слой
                        доступа всё равно откажет, но кнопка, которая
                        заведомо не сработает, — обман. */}
                    {d.can_act ? (
                      <div className="board-move">
                        {STAGES.filter((s) => s.key !== d.status).map((s) => (
                          <button
                            key={s.key}
                            type="button"
                            className="ghost"
                            disabled={pending}
                            onClick={() => move(d.id, s.key)}
                            title={`Перенести в «${s.title}»`}
                          >
                            {s.title}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="key board-line">вы не участник</p>
                    )}
                    </div>
                  </article>
                ))
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
