'use client';

import { useOptimistic, useRef, useState, useTransition } from 'react';
import { useGlide } from '../glide';
import Link from 'next/link';
import { BoardScroller } from './BoardScroller';
import { KIND_LABEL } from '@/lib/request-labels';
import { moveObjectStage, type MovableIntake } from './supply-actions';
import type { SupplyListItem } from '@/lib/db/cabinet';
import { money } from '@/lib/list-params';

/**
 * Доска воронки предложения: объекты по этапам работы с собственником.
 *
 * Жест тот же, что на досках сделок и спроса, и по той же причине —
 * один кабинет, один способ двигать карточку.
 *
 * Правые две колонки только на чтение. «Без договора» и «Договор
 * подписан» описывают мандат, а мандат заводится отдельным действием с
 * ценой, сроком и агентом: перетащить объект в договор нельзя, договора
 * от этого не появится. Показываем, потому что иначе воронка обрывается
 * там, где начинается заработок.
 */
const STAGES: { key: MovableIntake; title: string }[] = [
  { key: 'new', title: 'Новый объект' },
  { key: 'calling', title: 'Обзвон' },
  { key: 'inspection', title: 'Осмотр и оценка' },
];

const LOCKED: { key: string; title: string; note: string }[] = [
  // «Устная договорённость», а не «Договор не подтверждён». Собственник,
  // который согласен работать, но не подписывает, — обычное дело, и это
  // рабочее состояние, а не недоделка. Пока колонка называлась отрицанием,
  // агенты читали её как «тут ещё ничего не готово» и объект не брали.
  { key: 'no_contract', title: 'Устная договорённость', note: 'ставит договор' },
  { key: 'contract', title: 'Договор подписан', note: 'ставит договор' },
];

const isMovable = (s: string): s is MovableIntake =>
  STAGES.some((x) => x.key === s);

/**
 * Итог колонки — по валютам.
 *
 * Складывается цена объекта: комиссии у предложения до договора ещё нет,
 * а цена есть всегда, и именно она говорит, сколько рынка стоит в
 * колонке.
 */
function columnSum(cards: SupplyListItem[]): string {
  const by = new Map<string, number>();
  for (const o of cards) by.set(o.currency, (by.get(o.currency) ?? 0) + o.price);
  if (by.size === 0) return '—';
  return [...by].map(([cur, sum]) => money(sum, cur)).join(' · ');
}

type Drag = {
  id: string;
  from: MovableIntake;
  el: HTMLElement;
  dx: number;
  dy: number;
  w: number;
  x0: number;
  y0: number;
  started: boolean;
};

export function SupplyBoard(
  { rows, isAdmin = false }: { rows: SupplyListItem[]; isAdmin?: boolean },
) {
  const [pending, startTransition] = useTransition();
  const [dragging, setDragging] = useState<string | null>(null);
  /* Карточка встаёт на новый этап сразу, не дожидаясь ответа: раньше она
     прыгала назад и секунду спустя оказывалась в новой колонке. Отказал
     сервер — React сам возвращает её на прежнее место, рядом причина. */
  const [shown, place] = useOptimistic(rows, (list, to: { id: string; stage: string }) =>
    list.map((x) => (x.id === to.id ? { ...x, stage: to.stage } as typeof x : x)));
  const snap = useGlide('.board', `${dragging} ${shown.map((x) => x.id + x.stage).join()}`);
  const [over, setOver] = useState<MovableIntake | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  const justDragged = useRef(false);
  const dropped = useRef(false);

  // 'verbal' — не этап, а заключение устного договора: доска шлёт его тем
  // же путём, что и перенос, потому что для агента это один щелчок по
  // такой же кнопке. Разбирает их действие на сервере.
  const move = (id: string, stage: MovableIntake | 'verbal') => {
    setError(null);
    setMoving(id);
    const fd = new FormData();
    fd.set('id', id);
    fd.set('stage', stage);
    // После броска снимок уже снят — вместе с местом под курсором.
    if (!dropped.current) snap();
    dropped.current = false;
    startTransition(async () => {
      if (stage !== 'verbal') place({ id, stage });
      const result = await moveObjectStage(fd);
      setMoving(null);
      if (result.error) setError(result.error);
    });
  };

  const stageUnder = (x: number, y: number): MovableIntake | null => {
    const el = document.elementFromPoint(x, y);
    const col = el instanceof Element ? el.closest('[data-stage]') : null;
    const key = col?.getAttribute('data-stage');
    return key && isMovable(key) ? key : null;
  };

  /* Админ двигает и чужие: слой доступа пускает «того, кто завёл,
     listing-агента договора или админа», а доска спрашивала только
     «моё». Расхождение стало заметно, когда объекты раздали агентам:
     у админа перестала двигаться вся доска. */
  const canMove = (o: SupplyListItem) =>
    (o.mine || isAdmin) && !o.has_mandate && isMovable(o.stage);

  const onPointerDown = (e: React.PointerEvent<HTMLElement>, o: SupplyListItem) => {
    if (!canMove(o) || pending) return;
    if (e.button) return;
    const t = e.target as HTMLElement;
    if (t.closest('button') || t.closest('a')) return;
    if (e.pointerType === 'touch' && !t.closest('[data-grip]')) return;

    const el = e.currentTarget;
    const box = el.getBoundingClientRect();
    drag.current = {
      id: o.id, from: o.stage as MovableIntake, el, w: box.width,
      dx: e.clientX - box.left, dy: e.clientY - box.top,
      x0: e.clientX, y0: e.clientY, started: false,
    };
    try { el.setPointerCapture(e.pointerId); } catch { /* обойдёмся без захвата */ }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const g = drag.current;
    if (!g) return;
    if (!g.started) {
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

    const to = stageUnder(e.clientX, e.clientY);
    if (to && to !== g.from) { dropped.current = true; move(g.id, to); }
  };

  const card = (o: SupplyListItem, movable: boolean) => (
    <article
      key={o.id}
      className="board-card"
      data-glide={o.id}
      data-grab={movable && canMove(o) && !pending ? 'true' : undefined}
      data-dragging={dragging === o.id ? 'true' : undefined}
      data-busy={moving === o.id ? 'true' : undefined}
      onPointerDown={movable ? (e) => onPointerDown(e, o) : undefined}
      onPointerMove={movable ? onPointerMove : undefined}
      onPointerUp={movable ? endDrag : undefined}
      onPointerCancel={movable ? endDrag : undefined}
      onClickCapture={(e) => {
        if (!justDragged.current) return;
        justDragged.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <p className="board-title-row">
        {movable && canMove(o) ? (
          <span className="board-grip" data-grip aria-hidden="true">⠿</span>
        ) : null}
        {/* draggable=false: иначе браузер тащит ссылку, а не карточку. */}
        <Link className="board-title" draggable={false} href={`/cabinet/objects/${o.id}`}>
          {o.address}
        </Link>
      </p>

      <p className="board-money">{money(o.price, o.currency)}</p>

      <p className="key board-line">
        {/* «Не привязан», а не «скрыт»: имя собственника доска не
            прячет ни от кого — его просто нет, пока объект не связан с
            контактом. «Скрыт» отправляло агентов просить доступ там,
            где надо было завести владение. */}
        {o.owner_name ?? <span className="hidden-contact">собственник не привязан</span>}
        {` · ${KIND_LABEL[o.kind] ?? o.kind}`}
        {o.zone ? ` · ${o.zone}` : null}
        {o.rooms ? ` · ${o.rooms} комн.` : null}
        {o.area ? ` · ${o.area} м²` : null}
      </p>

      {/* Публикация — отдельная ось от этапа: объект может вестись без
          договора и при этом висеть на сайте. Видно это только здесь.
          Остаётся НАД чертой: это состояние объекта, а не служебная
          пометка, и по нему карточку выбирают. */}
      <p className="board-line">
        <span className="tag" data-tone={o.publication_state === 'published' ? 'ok' : 'muted'}>
          {o.publication_state === 'published' ? 'на сайте' : 'не опубликован'}
        </span>
      </p>

      {/* Подвал — за чертой: сверху то, по чему объект узнают, снизу
          то, что смотрят, уже выбрав его. */}
      <div className="board-foot">

      {/* Кто ведёт объект. Доска запрашивала это имя у базы и не
          показывала: на экране не было ответа на первый вопрос, с
          которым к доске подходят. */}
      <p className="key board-line">ведёт {o.agent_name ?? '—'}</p>

      {movable && canMove(o) ? (
        <div className="board-move">
          {STAGES.filter((s) => s.key !== o.stage).map((s) => (
            <button
              key={s.key}
              type="button"
              className="ghost"
              disabled={pending}
              onClick={() => move(o.id, s.key)}
              title={`Перенести в «${s.title}»`}
            >
              {s.title}
            </button>
          ))}
          {/* Выход из ранних этапов одним щелчком. Собственник согласился
              работать — объект уходит в «Устную договорённость» и перестаёт
              выглядеть недоделанным. Переносом это сделать было нельзя: ту
              колонку ставит договор, а его ещё нет. */}
          <button
            type="button"
            className="ghost"
            disabled={pending}
            onClick={() => move(o.id, 'verbal')}
            title="Записать устную договорённость: неэксклюзив по базовому правилу, без бумаги"
          >
            Договорились устно
          </button>
        </div>
      ) : movable ? (
        <p className="key board-line">
          {o.has_mandate ? 'этап ставит договор' : 'объект коллеги'}
        </p>
      ) : (
        <p className="key board-line">этап ставит договор</p>
      )}
      </div>
    </article>
  );

  const column = (
    key: string,
    title: string,
    cards: SupplyListItem[],
    movable: boolean,
    note?: string,
  ) => (
    // data-locked: запертый этап не принимает перенос, поэтому data-stage у
    // него нет — а цвет колонке всё равно нужен, глазами её ищут так же.
    <section
      key={key}
      className="board-col"
      data-stage={movable ? key : undefined}
      data-locked={movable ? undefined : key}
      data-over={over === key ? 'true' : undefined}
    >
      <h3 className="board-head">
        {title} <span className="key">{cards.length}</span>
      </h3>
      <p className="board-sum">{columnSum(cards)}</p>
      {note ? <p className="key board-line">{note}</p> : null}
      {cards.length === 0
        ? <p className="board-empty">пусто</p>
        : cards.map((o) => card(o, movable))}
    </section>
  );

  return (
    <>
      {error ? <p className="error">{error}</p> : null}

      <BoardScroller>
        {STAGES.map((s) =>
          column(s.key, s.title, shown.filter((o) => o.stage === s.key), true))}
        {LOCKED.map((s) =>
          column(s.key, s.title, shown.filter((o) => o.stage === s.key), false, s.note))}
      </BoardScroller>
    </>
  );
}
