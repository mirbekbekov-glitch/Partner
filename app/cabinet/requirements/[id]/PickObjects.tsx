'use client';

import { useActionState, useMemo, useState } from 'react';
import { offerFromObjects, type OfferResult } from '../offer-actions';

export type PickRow = {
  id: string;
  address: string;
  zone: string | null;
  kind: string;
  rooms: number | null;
  area: number | null;
  price: string;
  matched: boolean;
  /** Черновик в КП не уходит: клиенту показывают то, что опубликовано. */
  draft: boolean;
};

/**
 * ОТБОР ОБЪЕКТОВ В КП — галочками, из одного списка.
 *
 * Собрать КП раньше было нечем: кнопка «Собрать КП» брала все подборы
 * заявки, а подборы заводились по одному, выпадающим списком в другом
 * блоке. Агент видел «Собирает отобранные объекты» и не понимал, где же
 * их отбирать. Теперь отбор и сборка — одно место и одно действие.
 *
 * Фильтр — по строке: адрес, район, вид. Полей отбора здесь нарочно нет,
 * хотя в базе объектов они есть: там выбирают из тысяч, а здесь из того,
 * что вообще можно показать клиенту, и это десятки. Семь полей ради
 * десяти строк — это работа ради формы.
 *
 * Уже подобранные отмечены и не снимаются: подбор — это история того,
 * что клиенту показывали, и снимать его галочкой нельзя. В новое КП они
 * идут вместе с остальными отмеченными.
 */
export function PickObjects({ requirementId, rows }: {
  requirementId: string;
  rows: PickRow[];
}) {
  const [state, run, busy] = useActionState<OfferResult, FormData>(
    async (_prev, fd) => offerFromObjects(fd), { error: null },
  );
  const [q, setQ] = useState('');
  const [ticked, setTicked] = useState<string[]>(
    () => rows.filter((r) => r.matched).map((r) => r.id),
  );

  const found = useMemo(() => {
    const text = q.trim().toLowerCase();
    if (!text) return rows;
    return rows.filter((r) => [r.address, r.zone, r.kind]
      .filter(Boolean).join(' ').toLowerCase().includes(text));
  }, [q, rows]);

  const toggle = (id: string) => setTicked((prev) => (
    prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
  ));

  /* Черновики среди отмеченных — причина, по которой КП не соберётся.
     Сказать это кнопкой, а не ошибкой после нажатия: объект лежит в
     черновиках месяцами, и узнавать об этом в момент отправки клиенту
     поздно. В подборы черновик при этом добавить можно — он уже чей-то
     объект, просто ещё не выставлен. */
  const draftsPicked = rows.filter((r) => r.draft && ticked.includes(r.id)).length;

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

      <div className="field">
        <label className="key" htmlFor="pick-q">Фильтр</label>
        <input id="pick-q" type="search" value={q} placeholder="Адрес, район, вид"
               onChange={(e) => setQ(e.target.value)} autoComplete="off" />
      </div>

      {found.length === 0 ? (
        <p className="tbl-note">По фильтру ничего нет. Очистите строку.</p>
      ) : (
        <div className="picklist">
          {found.map((r) => (
            <label key={r.id} className="pickrow" data-on={ticked.includes(r.id) ? 'true' : undefined}>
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
