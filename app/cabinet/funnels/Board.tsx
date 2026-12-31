'use client';

import { whenDate } from '@/lib/when';
import { useOptimistic, useRef, useState, useTransition } from 'react';
import { useGlide } from '../glide';
import Link from 'next/link';
import { BoardScroller } from './BoardScroller';
import { moveRequirement, type MovableStage } from './actions';
import type { RequirementListItem } from '@/lib/db/cabinet';
import { money } from '@/lib/list-params';
import { clientWish, missingLine } from '@/lib/requirement-title';
import { clientTitle } from '@/lib/client-title';
import {
  DEMAND_FINAL, DEMAND_STAGES, KIND_LABEL, areaText, demandStageOf,
  splitRequirementText,
} from '@/lib/request-labels';
import { telHref, phoneText } from '@/lib/contact-links';

/**
 * Доска воронки спроса: потребности по этапам.
 *
 * Взаимодействие повторяет доску сделок намеренно — это один жест в
 * одном кабинете, и расходиться им незачем. Захват на Pointer Events, а
 * не на HTML5 drag-and-drop: тот не срабатывает на тач-экранах вовсе.
 * Пальцем карточка берётся за ручку ⠿, иначе колонку нельзя прокрутить.
 *
 * «В сделке» — колонка только на чтение. Этот этап ставится созданием
 * сделки из подбора (инвариант 2): перетащи его человек рукой, мандат и
 * подбор разошлись бы со сделкой. Показываем, но не даём бросить.
 *
 * Колонок у завершённых этапов нет: доска показывает работу, а
 * закрытая заявка — уже не работа, и колонка на тысячу закрытых сделок
 * растянула бы доску ни для чего. Но ИСХОД С ДОСКИ СТАВИТСЯ — списком
 * этапа на самой карточке. Раньше его там не было, потому что исход
 * требовал причины, а перетаскиванием её не спросишь; теперь причина и
 * есть название этапа: «Закрыто нами», «Нашли сами», «Отказ от
 * сотрудничества». Выбрал — карточка ушла с доски.
 */
/**
 * «В сделке» КОЛОНКИ НЕ ИМЕЕТ.
 *
 * Этап настоящий: его ставит создание сделки из подбора (инвариант 2),
 * и руками он не двигается. Но на доске он стоял посреди пути и был
 * пуст — сделок пока не завели ни одной, — а доска и без того в девять
 * колонок и прокручивается вбок. Пустая колонка на полпути стоит
 * дороже, чем польза от неё.
 *
 * Заявки в сделке от этого не пропадают: ниже доски появляется строка
 * со ссылкой на доску сделок, где с ними и работают. Появляется только
 * когда такие заявки есть.
 */

/**
 * ЧЕМ КОНЧИЛОСЬ — две колонки в конце доски.
 *
 * Раньше их не было: доска показывает работу, а закрытая заявка — уже
 * не работа. Но воронку открывают и затем, чтобы увидеть, чем всё
 * кончилось, а исходы были двумя числами под доской: «закрыто 120 ·
 * потеряно 377». Сколько — видно, какие именно — нет. Теперь это
 * колонки: те же карточки, с теми же именами и суммами.
 *
 * Провал — одна колонка. Отчего проиграли — «нашли сами», «отказ от
 * сотрудничества», причина из Битрикса — достаётся отбором в списке
 * потребностей, а не местом на доске.
 *
 * Бросать в них нельзя, как и в «В сделке». Исход ставится списком на
 * самой карточке, где у провала спрашивается причина; перетаскиванием
 * причину не спросишь, а «проигранная» без причины — это потерянное
 * знание о том, почему ушёл клиент.
 */
const OUTCOMES: Array<{ key: string; title: string; stages: string[] }> = [
  // НАЗВАНИЯ БЕРУТСЯ ИЗ ОБЩЕГО СПИСКА, а не пишутся здесь своими
  // словами. Именно так доска и карточка и разошлись: на доске стояло
  // «Успешная сделка», на карточке «Закрыто нами», и агент видел два
  // названия у одного состояния.
  { key: 'closed', title: finalTitle('closed'), stages: ['closed'] },
  // Один ключ, а не три: «нашли сами» и «отказ» приходят сюда уже
  // сведёнными в «проигранную» (demandStageOf), и перечислять их тут
  // значило бы держать правило в двух местах.
  { key: 'lost', title: finalTitle('lost'), stages: ['lost'] },
];

/** Название исхода из общего списка — чтобы его нельзя было переписать здесь. */
function finalTitle(key: string): string {
  return DEMAND_FINAL.find((s) => s.key === key)?.title ?? key;
}

/**
 * Итог колонки — по валютам, через разделитель.
 *
 * Складывается верхняя граница бюджета: это то, на что потребность
 * рассчитана, и именно её сравнивают с ценой объекта. Нижняя сказала бы
 * про колонку меньше, чем в ней есть.
 *
 * Пусто — прочерк, а не ноль: ноль утверждал бы, что бюджета нет, тогда
 * как его просто не указали.
 */
/**
 * В колонке успешных считается не бюджет, а комиссия.
 *
 * Бюджет — то, что клиент собирался потратить; после закрытия он уже
 * ничего не объясняет. Заработало агентство другое число, и на доске
 * ему самое место: ради него всю воронку и ведут.
 *
 * Считается по видимым карточкам — их шестьдесят последних, — поэтому
 * подписано «из показанных»: иначе сумма читалась бы как весь доход за
 * всю историю, а это неправда.
 */
function feeSum(cards: RequirementListItem[]): string {
  const by = new Map<string, number>();
  let blank = 0;
  for (const r of cards) {
    if (r.fee_minor == null) { blank++; continue; }
    const cur = r.fee_currency ?? 'USD';
    by.set(cur, (by.get(cur) ?? 0) + r.fee_minor / 100);
  }
  if (by.size === 0) {
    return cards.length === 0 ? 'комиссии нет' : 'комиссия не записана';
  }
  const sums = [...by].map(([cur, sum]) => money(sum, cur)).join(' · ');
  return blank > 0 ? `${sums} · без комиссии: ${blank}` : sums;
}

function columnSum(cards: RequirementListItem[]): string {
  const by = new Map<string, number>();
  for (const r of cards) {
    if (r.budget_max == null) continue;
    by.set(r.budget_currency, (by.get(r.budget_currency) ?? 0) + r.budget_max);
  }
  // Ни у одной карточки бюджета нет. Прочерк на этом месте читается как
  // сбой — будто сумма должна быть и не посчиталась. Пишем словами.
  if (by.size === 0) return 'бюджет не назван';
  return [...by].map(([cur, sum]) => money(sum, cur)).join(' · ');
}

/** Бюджет карточки: вилка, одна граница или прочерк. */
const hasBudget = (r: RequirementListItem) => r.budget_min != null || r.budget_max != null;

/** Слова клиента без справки о переносе из Битрикса, коротко. */
function wishOf(r: RequirementListItem): string {
  const wish = clientWish(
    splitRequirementText(r.requirements_text).wish, r.client_name !== null);
  return wish.length > 110 ? `${wish.slice(0, 107).trimEnd()}…` : wish;
}

/** Что именно: аренда или покупка, вид, площадь, район, комнаты. */
function whatOf(r: RequirementListItem): string {
  return [
    r.deal_type === 'sale' ? 'покупка' : 'аренда',
    r.kinds.length ? r.kinds.map((k) => KIND_LABEL[k] ?? k).join(', ') : '',
    areaText(r.area_min, r.area_max) ?? '',
    r.zones.length ? r.zones.join(', ') : '',
    r.rooms.length ? `${r.rooms.join(', ')} комн.` : '',
  ].filter(Boolean).join(' · ');
}

function budget(r: RequirementListItem): string {
  const { budget_min: lo, budget_max: hi, budget_currency: cur } = r;
  if (lo != null && hi != null) return `${money(lo, cur)} — ${money(hi, cur)}`;
  if (hi != null) return `до ${money(hi, cur)}`;
  if (lo != null) return `от ${money(lo, cur)}`;
  return 'бюджет не указан';
}

type Drag = {
  id: string;
  from: MovableStage;
  el: HTMLElement;
  dx: number;
  dy: number;
  w: number;
  x0: number;
  y0: number;
  started: boolean;
};

export function Board(
  { rows, isAdmin = false, deal, counts = {} }: {
    rows: RequirementListItem[];
    isAdmin?: boolean;
    /** Направление доски: у аренды и покупки этапы различаются хвостом. */
    deal: 'rent' | 'sale';
    /** Полный счёт каждой колонки: на доске показана только её часть. */
    counts?: Record<string, number>;
  },
) {
  const STAGES = DEMAND_STAGES[deal];
  const isMovable = (s: string) => STAGES.some((x) => x.key === s);
  /* КОГО ПУСКАТЬ ДВИГАТЬ. Доска спрашивала только «моё», а слой доступа
     пускает ещё и админа: «вести потребность может её агент или админ».
     Из-за расхождения админ видел чужие карточки намертво приклеенными,
     хотя сервер принял бы перенос. */
  const mayMove = (r: RequirementListItem) => r.mine || isAdmin;
  const [pending, startTransition] = useTransition();
  const [dragging, setDragging] = useState<string | null>(null);
  /* Карточка встаёт на новый этап сразу, не дожидаясь ответа: раньше она
     прыгала назад и секунду спустя оказывалась в новой колонке. Отказал
     сервер — React сам возвращает её на прежнее место, рядом причина. */
  const [shown, place] = useOptimistic(rows, (list, to: { id: string; stage: string }) =>
    list.map((x) => (x.id === to.id ? { ...x, stage: to.stage } as typeof x : x)));
  const snap = useGlide('.board', `${dragging} ${shown.map((x) => x.id + x.stage).join()}`);
  const [over, setOver] = useState<MovableStage | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  // Перетаскивание кончается кликом по той же точке: без этого отпускание
  // карточки над ссылкой уводило бы на страницу потребности.
  const justDragged = useRef(false);
  const dropped = useRef(false);

  const move = (id: string, status: MovableStage) => {
    setError(null);
    setMoving(id);
    const fd = new FormData();
    fd.set('id', id);
    fd.set('stage', status);
    // После броска снимок уже снят — вместе с местом под курсором.
    if (!dropped.current) snap();
    dropped.current = false;
    startTransition(async () => {
      place({ id, stage: status });
      const result = await moveRequirement(fd);
      setMoving(null);
      if (result.error) setError(result.error);
    });
  };

  const stageUnder = (x: number, y: number): MovableStage | null => {
    const el = document.elementFromPoint(x, y);
    const col = el instanceof Element ? el.closest('[data-stage]') : null;
    const key = col?.getAttribute('data-stage');
    return key && isMovable(key) ? key : null;
  };

  const onPointerDown = (
    e: React.PointerEvent<HTMLElement>,
    r: RequirementListItem,
  ) => {
    if (!mayMove(r) || pending || !isMovable(r.stage)) return;
    if (e.button) return;
    const t = e.target as HTMLElement;
    if (t.closest('button') || t.closest('a') || t.closest('select, label')) return;
    if (e.pointerType === 'touch' && !t.closest('[data-grip]')) return;

    const el = e.currentTarget;
    const box = el.getBoundingClientRect();
    drag.current = {
      id: r.id, from: r.stage, el, w: box.width,
      dx: e.clientX - box.left, dy: e.clientY - box.top,
      x0: e.clientX, y0: e.clientY, started: false,
    };
    // В обёртке: исключение отсюда оставило бы карточку приклеенной к курсору.
    try { el.setPointerCapture(e.pointerId); } catch { /* обойдёмся без захвата */ }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const g = drag.current;
    if (!g) return;
    if (!g.started) {
      // Порог: иначе обычное нажатие считалось бы перетаскиванием.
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

    // Отпустили мимо колонки — карточка возвращается, а не теряется.
    const to = stageUnder(e.clientX, e.clientY);
    if (to && to !== g.from) { dropped.current = true; move(g.id, to); }
  };

  const card = (r: RequirementListItem, movable: boolean) => (
    <article
      key={r.id}
      className="board-card"
      data-glide={r.id}
      data-grab={movable && mayMove(r) && !pending ? 'true' : undefined}
      data-dragging={dragging === r.id ? 'true' : undefined}
      data-busy={moving === r.id ? 'true' : undefined}
      onPointerDown={movable ? (e) => onPointerDown(e, r) : undefined}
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
        {movable && mayMove(r) ? (
          <span className="board-grip" data-grip aria-hidden="true">⠿</span>
        ) : null}
        {/* draggable=false: иначе браузер начинает тащить саму ссылку —
            на экране появляется её адрес, а карточка остаётся на месте. */}
        {/* ЗАГЛУШКА ВМЕСТО ИМЕНИ ПОКАЗАНА КАК ОТСУТСТВИЕ ИМЕНИ. В поле
            имени у половины базы записано «Без имени», и в начертании
            ссылки это читается как имя человека: агент на доске
            пробегает шестьдесят заголовков и видит шестьдесят
            «клиентов», которых так зовут. Серое «без имени» строчными
            говорит то, что есть, а узнают запись по номеру — он строкой
            ниже и никуда не делся. Правится тут же: в форме заявки поле
            имени у таких пустое и просит вписать. */}
        <Link className="board-title" draggable={false} href={`/cabinet/requirements/${r.id}`}>
          {r.client_name === null
            ? <span className="hidden-contact">клиент скрыт</span>
            : clientTitle(r.client_name, r.client_company)
              ?? <span className="stub-name">без имени</span>}
        </Link>
      </p>

      {/* ЧТО ИЩЕТ — главное на карточке спроса. Раньше крупно стоял
          бюджет, а он пуст у подавляющего большинства заявок: карточка
          кричала «бюджет не указан» и молчала о том, что клиенту нужно. */}
      {wishOf(r) ? <p className="board-wish">{wishOf(r)}</p> : null}

      {whatOf(r) ? <p className="board-line board-what">{whatOf(r)}</p> : null}

      {hasBudget(r) ? <p className="board-money">{budget(r)}</p> : null}

      {/* Чего не хватает подбору — только у живых: проигранную никто
          дозаполнять не станет. */}
      {r.status !== 'closed' && r.status !== 'lost' && missingLine(r)
        ? <p className="board-line board-gap">{missingLine(r)}</p> : null}

      {r.client_phone ? (
        <p className="board-line board-phone">
          <a href={telHref(r.client_phone)} draggable={false}>{phoneText(r.client_phone) ?? r.client_phone}</a>
        </p>
      ) : null}

      {/* ПОДВАЛ — всё служебное одной группой, за чертой.
          До него карточка была ровной стеной из семи строк одного веса:
          имя, запрос, тип, бюджет, телефон, счётчики, кто ведёт, этап. На
          доске в шестьдесят карточек глазу не за что зацепиться, и
          приходится читать каждую целиком. Теперь сверху — то, по чему
          карточку узнают и выбирают, снизу — то, что смотрят, уже выбрав. */}
      <div className="board-foot">
        {/* Подборы и показы — то, по чему видно, ведут потребность или она
            просто лежит. Этап этого не говорит: «показы» без единого
            состоявшегося показа выглядят как работа, а её не было. */}
        <p className="key board-line">
          подборов {r.matches_count} · показов {r.showings_count}
          {r.deals_count ? ` · сделок ${r.deals_count}` : null}
        </p>

        {/* Кто ведёт и с какого дня заявка висит: давность видна сразу,
            без захода в карточку. */}
        <p className="key board-line">
          ведёт {r.agent_name ?? '—'} · с {whenDate(r.origin_at ?? r.created_at)}
        </p>

        {/* ЭТАП — одним списком, а не рядом кнопок. Пока этапов было три,
            на карточке стояли две кнопки; с этапами из Битрикса их стало
            пять-шесть, и они забивали карточку, которую только что
            расчистили. Перетаскивание никуда не делось, список — для тех,
            кому удобнее выбрать, и для телефона. */}
        {/* СПИСОК ЕСТЬ И У ЗАВЕРШЁННЫХ. Пока исход ставила сделка,
            здесь стояла честная подпись «этап ставит сделка». Теперь
            исход ставит агент щелчком, и подпись начала врать: заявку,
            закрытую по ошибке или перенесённую с чужой стадией, с доски
            было не вернуть — только открывать карточку. А возвращают
            именно отсюда, глядя на соседние.
            «В сделке» — единственное исключение: его по-прежнему ставит
            сделка, созданная из подбора (инвариант 2). Проверяется по
            самой заявке, а не по колонке: колонка говорит, куда можно
            БРОСИТЬ карточку, а это другой вопрос. */}
        {r.status !== 'in_deal' && mayMove(r) ? (
          <label className="board-stage">
            <span className="key">этап</span>
            <select
              value={demandStageOf(r.status, r.stage)}
              disabled={pending}
              onChange={(e) => move(r.id, e.target.value)}
            >
              {STAGES.map((s) => (
                <option key={s.key} value={s.key}>{s.title}</option>
              ))}
              {/* Исходы — отдельной группой, чтобы щелчок по «Успешной
                  сделке» не случался при попытке попасть в «Показы».
                  Их два, и оба ставятся руками. */}
              <optgroup label="чем кончилось">
                {DEMAND_FINAL.map((s) => (
                  <option key={s.key} value={s.key}>{s.title}</option>
                ))}
              </optgroup>
            </select>
          </label>
        ) : r.status === 'in_deal' ? (
          <p className="key board-line">этап ставит сделка</p>
        ) : (
          <p className="key board-line">потребность коллеги</p>
        )}
      </div>
    </article>
  );

  /**
   * Куда идти за остатком колонки.
   *
   * «Проигранная», «Успешная» и «В сделке» — состояния, у таблицы для
   * них свой отбор по статусу; у рабочих этапов отбор по этапу. Через
   * статус идут ещё и потому, что проигранная колонка сводит три этапа,
   * и ссылка по одному из них показала бы треть.
   */
  const restHref = (key: string) => {
    const byStatus = key === 'closed' || key === 'lost' || key === 'in_deal';
    const p = new URLSearchParams({ deal });
    p.set(byStatus ? 'status' : 'stage', key);
    return `/cabinet/requirements?${p}`;
  };

  const column = (
    key: string,
    title: string,
    cards: RequirementListItem[],
    movable: boolean,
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
        {title} <span className="key">{counts[key] ?? cards.length}</span>
      </h3>
      <p className="board-sum">
        {key === 'closed' ? feeSum(cards) : columnSum(cards)}
      </p>
      {cards.length === 0
        ? <p className="board-empty">пусто</p>
        : cards.map((r) => card(r, movable))}
      {/* ХВОСТ КОЛОНКИ. Колонка грузит шестьдесят карточек, а в
          заголовке стоит полный счёт — в «проигранной» это шестьдесят
          из четырёх тысяч. Без этой строки доска молча обрывала список:
          счёт честный, но до шестьдесят первой записи с доски не
          добраться и ничто об этом не говорит. Кнопки «показать ещё»
          здесь нет намеренно — в четырёх тысячах это шестьдесят семь
          нажатий, и такие списки читают отбором в таблице, а не глазами
          по доске. */}
      {(counts[key] ?? 0) > cards.length ? (
        <p className="board-rest">
          показаны {cards.length} из {counts[key]} ·{' '}
          <Link href={restHref(key)}>остальные в таблице</Link>
        </p>
      ) : null}
    </section>
  );

  // Заявки в сделке: по статусу, а не по этапу. Этап у них сведён в
  // «in_deal» выражением доски, но статус — первоисточник, и спрашивать
  // надо его.
  const inDeal = shown.filter((r) => r.status === 'in_deal');

  return (
    <>
      {error ? <p className="error">{error}</p> : null}

      <BoardScroller>
        {STAGES.map((s) =>
          column(s.key, s.title, shown.filter((r) => r.stage === s.key), true))}
        {OUTCOMES.map((o) => column(o.key, o.title,
          shown.filter((r) => o.stages.includes(r.stage)), false))}
      </BoardScroller>

      {/* ЗАЯВКИ В СДЕЛКЕ — строкой, а не колонкой.
          Колонка «В сделке» стояла посреди доски и была пуста: сделку
          заводят из подбора, и пока ни одной не завели, она девятая по
          счёту колонка, через которую приходится прокручивать доску.
          Но молча убрать её нельзя — тогда заявка, по которой сделку
          всё-таки завели, исчезла бы с доски без следа. Поэтому здесь
          строка, которая появляется, только если такие заявки есть, и
          ведёт туда, где с ними работают. */}
      {inDeal.length > 0 ? (
        <p className="key">
          {inDeal.length === 1 ? 'Одна заявка в сделке' : `Заявок в сделке: ${inDeal.length}`}
          {' — '}
          <Link href="/cabinet/deals">на доске сделок →</Link>
        </p>
      ) : null}
    </>
  );
}
