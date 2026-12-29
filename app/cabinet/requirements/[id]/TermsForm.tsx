'use client';

import { startTransition as startSave, useActionState, useState } from 'react';
import { KIND_LABEL } from '@/lib/request-labels';
import { useToast } from '../../Toaster';
import { saveTerms, type TermsResult } from '../form-actions';
import { RoomChips, ZoneChips } from '../ZoneChips';

/**
 * Условия клиента — прямо в карточке, во время разговора.
 *
 * За бюджетом и районом уходили на отдельную страницу с двадцатью полями,
 * и потому их не вписывали вовсе: у семисот заявок из восьмисот бюджета
 * нет. Здесь только то, по чему ищет подбор; остальное — в «Редактировать».
 */
export type Terms = {
  id: string; deal_type: 'rent' | 'sale';
  kinds: string[]; zones: string[]; rooms: number[];
  budget_min: number | null; budget_max: number | null; budget_currency: string;
  area_min: number | null; area_max: number | null;
};

export function TermsForm({ terms, gaps }: { terms: Terms; gaps: boolean }) {
  const [open, setOpen] = useState(false);
  const [zones, setZones] = useState(terms.zones);
  const { showToast } = useToast();
  const [state, action, pending] = useActionState<TermsResult, FormData>(async (_p, fd) => {
    const out = await saveTerms(fd);
    if (!out.error) { setOpen(false); showToast('Условия сохранены.'); }
    return out;
  }, { error: null });

  if (!open) {
    return (
      <button type="button" className="ghost" style={{ marginTop: 12 }}
              onClick={() => { setZones(terms.zones); setOpen(true); }}>
        {gaps ? 'Заполнить условия' : 'Изменить условия'}
      </button>
    );
  }

  const range = (name: string, title: string, min: number | null, max: number | null) => (
    <>
      <input name={`${name}_min`} inputMode="decimal" defaultValue={min ?? ''} aria-label={`${title} от`} placeholder="от" />
      <span className="dash" aria-hidden="true">—</span>
      <input name={`${name}_max`} inputMode="decimal" defaultValue={max ?? ''} aria-label={`${title} до`} placeholder="до" />
    </>
  );

  return (
    // onSubmit, а не action: форма с action после ответа сбрасывает поля, и
    // при ошибке пропало бы всё, что набрали.
    <form className="terms" onSubmit={(e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      startSave(() => action(fd));
    }}>
      <input type="hidden" name="id" value={terms.id} />
      <fieldset className="field">
        <legend className="key">{terms.deal_type === 'rent' ? 'Бюджет в месяц' : 'Бюджет'}</legend>
        <div className="range">
          {range('budget', 'Бюджет', terms.budget_min, terms.budget_max)}
          <select name="budget_currency" aria-label="Валюта бюджета" defaultValue={terms.budget_currency}>
            <option value="USD">$</option>
            <option value="KGS">сом</option>
          </select>
        </div>
      </fieldset>
      <fieldset className="field">
        <legend className="key">Площадь, м²</legend>
        <div className="range">{range('area', 'Площадь', terms.area_min, terms.area_max)}</div>
      </fieldset>
      <fieldset className="field">
        <legend className="key">Тип</legend>
        <div className="choices">
          {Object.entries(KIND_LABEL).map(([code, label]) => (
            <label key={code} className="choice">
              <input type="checkbox" name="kinds" value={code} defaultChecked={terms.kinds.includes(code)} />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <RoomChips initial={terms.rooms} />
      <ZoneChips value={zones} onChange={setZones} />
      {state.error ? <p className="error" role="alert">{state.error}</p> : null}
      <div className="terms-acts">
        <button type="submit" disabled={pending}>{pending ? 'Сохраняем…' : 'Сохранить'}</button>
        <button type="button" className="ghost" onClick={() => setOpen(false)}>Отмена</button>
      </div>
    </form>
  );
}
