'use client';

import { useActionState, useMemo, useState } from 'react';
import { KIND_LABEL } from '@/lib/request-labels';
import { offerFromObjects, type OfferResult } from '../offer-actions';

export type PickRow = {
  id: string;
  address: string;
  zone: string | null;
  kind: string;
  kindCode: string;
  rooms: number | null;
  area: number | null;
  price: string;
  priceValue: number;
  currency: string;
  matched: boolean;
  /** Черновик в КП не уходит: клиенту показывают то, что опубликовано. */
  draft: boolean;
};

export type Ask = {
  kinds: string[];
  budgetMin: number | null;
  budgetMax: number | null;
  currency: string;
  areaMin: number | null;
  areaMax: number | null;
  rooms: number[];
  zones: string[];
};

type Filters = {
  q: string;
  kind: string;
  zone: string;
  cur: string;
  priceFrom: string;
  priceTo: string;
  areaFrom: string;
  areaTo: string;
  rooms: string;
  state: 'all' | 'published' | 'draft';
};

const EMPTY: Filters = {
  q: '', kind: '', zone: '', cur: 'KGS',
  priceFrom: '', priceTo: '', areaFrom: '', areaTo: '', rooms: '', state: 'all',
};

const num = (v: string): number | null => {
  const n = Number(v.trim().replace(',', '.'));
  return v.trim() && Number.isFinite(n) ? n : null;
};

/**
 * ОТБОР ОБЪЕКТОВ В КП — фильтр и галочки.
 *
 * Сначала здесь была одна строка поиска: казалось, что из шести десятков
 * строк выбирают глазами. Оказалось, нет — отбирают так же, как в базе
 * объектов: по площади, бюджету, виду и району, и по одному лишь адресу
 * этого не сделать.
 *
 * Поля те же, что в базе объектов, и ведут себя так же — это один и тот
 * же вопрос «что у нас есть», заданный в двух местах, и отвечать на него
 * по-разному значило бы заставлять агента держать в голове два набора
 * правил.
 *
 * Валюта в условии цены обязательна: в работе и сомы, и доллары, а один
 * и тот же объект в двух валютах не лежит. Поставив «от 50 000 KGS», вы
 * не увидите долларовых — ровно как в базе объектов.
 *
 * Отбор идёт в браузере: объекты уже загружены, и ходить за ними на
 * сервер ради каждой буквы — лишнее ожидание на каждое нажатие.
 */
export function PickObjects({ requirementId, rows, ask }: {
  requirementId: string;
  rows: PickRow[];
  ask: Ask;
}) {
  const [state, run, busy] = useActionState<OfferResult, FormData>(
    async (_prev, fd) => offerFromObjects(fd), { error: null },
  );
  const [f, setF] = useState<Filters>(EMPTY);
  const [ticked, setTicked] = useState<string[]>(
    () => rows.filter((r) => r.matched).map((r) => r.id),
  );

  const set = (patch: Partial<Filters>) => setF((prev) => ({ ...prev, ...patch }));

  /* Списки берутся из того, что есть: вид «гараж» в выборе бессмыслен,
     если гаражей у нас нет, а пустой результат выглядит как поломка. */
  const kinds = useMemo(
    () => [...new Set(rows.map((r) => r.kindCode))].sort(),
    [rows],
  );
  const zones = useMemo(
    () => [...new Set(rows.map((r) => r.zone).filter((z): z is string => !!z))].sort(),
    [rows],
  );

  const found = useMemo(() => {
    const text = f.q.trim().toLowerCase();
    const priceFrom = num(f.priceFrom);
    const priceTo = num(f.priceTo);
    const areaFrom = num(f.areaFrom);
    const areaTo = num(f.areaTo);
    const rooms = num(f.rooms);

    return rows.filter((r) => {
      if (text && ![r.address, r.zone, r.kind].filter(Boolean)
        .join(' ').toLowerCase().includes(text)) return false;
      if (f.kind && r.kindCode !== f.kind) return false;
      if (f.zone && r.zone !== f.zone) return false;
      if (f.state === 'published' && r.draft) return false;
      if (f.state === 'draft' && !r.draft) return false;

      if (priceFrom != null || priceTo != null) {
        if (r.currency !== f.cur) return false;
        if (priceFrom != null && r.priceValue < priceFrom) return false;
        if (priceTo != null && r.priceValue > priceTo) return false;
      }

      // Площадь и комнаты не записаны у части объектов, и «не знаем» —
      // это не «не подходит»: такие остаются видны, пока условия нет.
      if (areaFrom != null && (r.area == null || r.area < areaFrom)) return false;
      if (areaTo != null && (r.area == null || r.area > areaTo)) return false;
      if (rooms != null && r.rooms !== rooms) return false;

      return true;
    });
  }, [f, rows]);

  const toggle = (id: string) => setTicked((prev) => (
    prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
  ));

  /* Черновики среди отмеченных — причина, по которой КП не соберётся.
     Сказать это кнопкой, а не ошибкой после нажатия: объект лежит в
     черновиках месяцами, и узнавать об этом в момент отправки поздно. */
  const draftsPicked = rows.filter((r) => r.draft && ticked.includes(r.id)).length;

  const hasAsk = ask.kinds.length > 0 || ask.budgetMax != null
    || ask.areaMin != null || ask.areaMax != null
    || ask.rooms.length > 0 || ask.zones.length > 0;

  const fromAsk = () => set({
    kind: ask.kinds.length === 1 ? ask.kinds[0] : '',
    zone: ask.zones.length === 1 ? ask.zones[0] : '',
    cur: ask.currency || 'KGS',
    priceFrom: ask.budgetMin != null ? String(ask.budgetMin) : '',
    priceTo: ask.budgetMax != null ? String(ask.budgetMax) : '',
    areaFrom: ask.areaMin != null ? String(ask.areaMin) : '',
    areaTo: ask.areaMax != null ? String(ask.areaMax) : '',
    rooms: ask.rooms.length === 1 ? String(ask.rooms[0]) : '',
  });

  if (rows.length === 0) {
    return (
      <p className="tbl-note">
        Показать клиенту нечего: в КП попадают только опубликованные
        объекты того же направления. Опубликуйте подходящие в разделе
        «Объекты» — и они появятся здесь.
      </p>
    );
  }

  return (
    <form action={run}>
      <input type="hidden" name="id" value={requirementId} />
      {ticked.map((id) => (
        <input key={id} type="hidden" name="objects" value={id} />
      ))}

      <div className="pickfilters">
        <div className="field">
          <label className="key" htmlFor="pick-q">Адрес или ориентир</label>
          <input id="pick-q" type="search" value={f.q} placeholder="Чуй, Асанбай"
                 onChange={(e) => set({ q: e.target.value })} autoComplete="off" />
        </div>

        <div className="field">
          <label className="key" htmlFor="pick-kind">Вид</label>
          <select id="pick-kind" value={f.kind}
                  onChange={(e) => set({ kind: e.target.value })}>
            <option value="">любой</option>
            {kinds.map((k) => (
              <option key={k} value={k}>{KIND_LABEL[k] ?? k}</option>
            ))}
          </select>
        </div>

        <div className="field">
          <label className="key" htmlFor="pick-zone">Район</label>
          <select id="pick-zone" value={f.zone}
                  onChange={(e) => set({ zone: e.target.value })}>
            <option value="">любой</option>
            {zones.map((z) => <option key={z} value={z}>{z}</option>)}
          </select>
        </div>

        <div className="field">
          <label className="key" htmlFor="pick-price-from">Цена от</label>
          <input id="pick-price-from" type="text" inputMode="numeric"
                 value={f.priceFrom} onChange={(e) => set({ priceFrom: e.target.value })} />
        </div>

        <div className="field">
          <label className="key" htmlFor="pick-price-to">до</label>
          <input id="pick-price-to" type="text" inputMode="numeric"
                 value={f.priceTo} onChange={(e) => set({ priceTo: e.target.value })} />
        </div>

        <div className="field">
          <label className="key" htmlFor="pick-cur">Валюта</label>
          <select id="pick-cur" value={f.cur}
                  onChange={(e) => set({ cur: e.target.value })}>
            <option value="KGS">сомы</option>
            <option value="USD">доллары</option>
          </select>
        </div>

        <div className="field">
          <label className="key" htmlFor="pick-area-from">Площадь от</label>
          <input id="pick-area-from" type="text" inputMode="numeric"
                 value={f.areaFrom} onChange={(e) => set({ areaFrom: e.target.value })} />
        </div>

        <div className="field">
          <label className="key" htmlFor="pick-area-to">до</label>
          <input id="pick-area-to" type="text" inputMode="numeric"
                 value={f.areaTo} onChange={(e) => set({ areaTo: e.target.value })} />
        </div>

        <div className="field">
          <label className="key" htmlFor="pick-rooms">Комнат</label>
          <input id="pick-rooms" type="text" inputMode="numeric"
                 value={f.rooms} onChange={(e) => set({ rooms: e.target.value })} />
        </div>

        <div className="field">
          <label className="key" htmlFor="pick-state">Состояние</label>
          <select id="pick-state" value={f.state}
                  onChange={(e) => set({ state: e.target.value as Filters['state'] })}>
            <option value="all">любое</option>
            <option value="published">опубликованные</option>
            <option value="draft">черновики</option>
          </select>
        </div>
      </div>

      <p className="statusline">
        <span className="key">
          Показано {found.length} из {rows.length} · отмечено {ticked.length}
        </span>
        {' '}
        <button type="button" className="linklike" onClick={() => setF(EMPTY)}>
          сбросить
        </button>
        {hasAsk ? (
          <>
            {' · '}
            <button type="button" className="linklike" onClick={fromAsk}>
              по условиям заявки
            </button>
          </>
        ) : null}
      </p>

      {found.length === 0 ? (
        <p className="tbl-note">
          По этим условиям ничего нет. Снимите часть — или сбросьте фильтр.
        </p>
      ) : (
        <div className="picklist">
          {found.map((r) => (
            <label key={r.id} className="pickrow"
                   data-on={ticked.includes(r.id) ? 'true' : undefined}>
              <input type="checkbox" checked={ticked.includes(r.id)}
                     disabled={r.matched}
                     onChange={() => toggle(r.id)} />
              <span className="pickmain">
                <b>{r.address}</b>
                <span className="key">
                  {[r.kind, r.zone, r.rooms ? `${r.rooms} комн.` : null,
                    r.area ? `${r.area} м²` : null].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className="pickprice">
                {r.price}
                {r.draft ? <span className="warn"> черновик</span> : null}
                {r.matched ? <span className="key"> уже в подборах</span> : null}
              </span>
            </label>
          ))}
        </div>
      )}

      <div className="field">
        <label className="key" htmlFor="pick-note">Что написать клиенту</label>
        <input id="pick-note" name="note" type="text"
               placeholder="Посмотрите, пожалуйста, эти четыре — все свободны с января" />
      </div>

      <p className="statusline">
        <button type="submit" disabled={busy || ticked.length === 0 || draftsPicked > 0}>
          {busy ? 'Собираем…' : `Собрать КП из отмеченных (${ticked.length})`}
        </button>
        {' '}
        {/* Второе действие тише первого: чаще отбирают, чтобы отправить. */}
        <button type="submit" name="what" value="match" className="ghost"
                disabled={busy || ticked.length === 0}>
          Только добавить в подборы
        </button>
      </p>

      {draftsPicked > 0 ? (
        <p className="warn">
          Отмечено черновиков: {draftsPicked}. В КП идут только
          опубликованные — опубликуйте их или снимите отметку. В подборы
          добавить можно и черновик.
        </p>
      ) : null}
      {state.error ? <p className="warn">{state.error}</p> : null}
    </form>
  );
}
