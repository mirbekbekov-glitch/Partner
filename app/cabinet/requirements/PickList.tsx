'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { createMatch } from '../actions';
import { CRITERION_LABEL, type Criterion } from '@/lib/match/requirement';
import { KIND_LABEL } from '@/lib/request-labels';
import { money } from '@/lib/list-params';

export type PickCard = {
  id: string;
  address: string;
  zone: string | null;
  kind: string;
  rooms: number | null;
  area: number | null;
  price: number;
  currency: string;
  listing_agent_name: string | null;
  fits: readonly Criterion[];
  near: readonly Criterion[];
  near_note: string;
};

/**
 * Что предлагает платформа под эту потребность.
 *
 * Два списка, а не один с баллами. Балл пришлось бы объяснять, и первый
 * же вопрос «почему 7, а не 8» остался бы без ответа; а «сошлось всё» и
 * «мимо на одно, и то рядом» объясняют себя сами.
 *
 * У каждого варианта написано, ЧТО именно сошлось. Без этого список —
 * просто другой каталог: агент всё равно открывал бы карточки и сверял
 * глазами, то есть делал работу, ради которой подбор и затевался.
 */
export function PickList({
  requirementId,
  exact,
  close,
  criteria,
  rateMissing,
  looked,
  back,
}: {
  requirementId: string;
  exact: PickCard[];
  close: PickCard[];
  criteria: number;
  rateMissing: boolean;
  looked: number;
  back: string;
}) {
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pick = (objectId: string) => {
    setError(null);
    setBusy(objectId);
    const fd = new FormData();
    fd.set('object_id', objectId);
    fd.set('requirement_id', requirementId);
    fd.set('back', back);
    startTransition(async () => {
      const result = await createMatch(fd);
      setBusy(null);
      if (result.error) setError(result.error);
    });
  };

  // Ни одного условия: подбирать не по чему. Выдать весь каталог под
  // видом подбора было бы обманом — честнее сказать, чего не хватает.
  if (criteria === 0) {
    return (
      <p className="empty">
        Условий не задано — подбирать не по чему. Укажите бюджет, район,
        тип или площадь, и варианты появятся здесь.{' '}
        <Link href={`/cabinet/requirements/${requirementId}/edit`}>Заполнить</Link>
      </p>
    );
  }

  const card = (p: PickCard, kind: 'exact' | 'close') => (
    <div className="card pick-card" key={p.id}>
      <div className="row">
        <Link className="board-title" href={`/cabinet/objects/${p.id}`}>
          {p.address}
        </Link>
        <span>{money(p.price, p.currency)}</span>
      </div>

      <div className="row" style={{ marginTop: 4 }}>
        <span className="key">
          {[
            KIND_LABEL[p.kind] ?? p.kind,
            p.rooms ? `${p.rooms} комн.` : null,
            p.area ? `${p.area} м²` : null,
            p.zone,
          ].filter(Boolean).join(' · ')}
        </span>
      </div>

      {/* Что сошлось — списком, а не галочкой «подходит»: агент должен
          видеть основание, а не вердикт. */}
      <div className="pick-why">
        {p.fits.map((c) => (
          <span key={c} className="pick-fit">{CRITERION_LABEL[c]}</span>
        ))}
        {kind === 'close'
          ? p.near.map((c) => (
              <span key={c} className="pick-near">
                {CRITERION_LABEL[c]}
                {p.near_note ? `: ${p.near_note}` : ''}
              </span>
            ))
          : null}
      </div>

      <div className="row" style={{ marginTop: 6 }}>
        <span className="key">ведёт</span>
        <span>{p.listing_agent_name ?? '—'}</span>
        <button
          type="button"
          className="ghost"
          disabled={pending}
          onClick={() => pick(p.id)}
        >
          {busy === p.id ? 'Подбираем…' : 'Подобрать'}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {error ? <p className="error">{error}</p> : null}

      {/* Курса нет, а сомовые объекты есть: часть бюджетов непроверяема,
          и список неполон. Молчать об этом нельзя — агент решит, что
          подходящего просто нет. */}
      {rateMissing ? (
        <p className="warn">
          Курс доллара не загружен, поэтому объекты в сомах по бюджету не
          проверены и в список не попали.
        </p>
      ) : null}

      {exact.length === 0 && close.length === 0 ? (
        <p className="empty">
          Из {looked} объектов под эти условия не подошёл ни один. Можно
          смягчить условия или подобрать вручную ниже.
        </p>
      ) : null}

      {exact.length > 0 ? (
        <>
          <h3>Сошлось всё ({exact.length})</h3>
          {exact.map((p) => card(p, 'exact'))}
        </>
      ) : null}

      {close.length > 0 ? (
        <>
          <h3>Почти ({close.length})</h3>
          <p className="key">
            Мимо на одно условие, и то рядом. Разговор с клиентом это решает
            чаще, чем кажется.
          </p>
          {close.map((p) => card(p, 'close'))}
        </>
      ) : null}
    </>
  );
}
