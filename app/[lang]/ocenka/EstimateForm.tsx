'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { ZonePick } from '../../ZonePick';
import { askEstimate, sendEstimate, type EstimateState } from '../../estimate-actions';
import { publicMoney } from '@/lib/catalog-params';
import { estimateText } from '@/lib/estimate-text';
import { t, type Lang } from '@/lib/i18n';

/**
 * Оценка: сперва ответ, потом просьба о номере.
 *
 * Номер до ответа не спрашиваем: «оставьте телефон, и мы скажем цену»
 * читается как ловушка, и человек уходит. Увидев вилку, он сам хочет
 * узнать, где в ней его квартира, — тут агент и нужен.
 */
export function EstimateForm({ lang, places }: { lang: Lang; places: readonly string[] }) {
  const d = t(lang);
  const w = estimateText(lang);
  const [state, ask, pending] = useActionState<EstimateState, FormData>(askEstimate, null);
  // В состоянии, а не в разметке: React сбрасывает форму после отправки, и
  // человек, поправивший площадь, заполнял бы всё заново.
  const [v, setV] = useState({ deal: 'sale', place: '', rooms: '', area: '', floor: '', condition: '' });
  const set = (k: keyof typeof v, value: string) => setV((p) => ({ ...p, [k]: value }));
  const [round, setRound] = useState(0);

  const answer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!state) return;
    setRound((n) => n + 1);
    answer.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    answer.current?.focus({ preventScroll: true });
  }, [state]);

  return (
    <>
      <form className="reqform" action={ask}>
        <fieldset className="seg" key={`d${round}`}>
          <legend>{w.deal}</legend>
          {([['sale', w.sell], ['rent', w.let]] as const).map(([k, label]) => (
            <label key={k}>
              <input type="radio" name="offer_deal" value={k} checked={v.deal === k}
                     onChange={() => set('deal', k)} />
              {label}
            </label>
          ))}
        </fieldset>

        <div className="reqgrid">
          <ZonePick name="place" label={w.place} value={v.place}
                    options={places.map((zone) => ({ zone, n: 0 }))}
                    onPick={(z) => set('place', z)} anyLabel={w.placeAny}
                    searchHint={d.zoneSearch} emptyHint={w.placeNone} />
          <div className="cell">
            <label htmlFor="es-rooms">{w.rooms} *</label>
            <select id="es-rooms" name="rooms" required key={`r${round}`} value={v.rooms}
                    onChange={(e) => set('rooms', e.target.value)}>
              <option value="" />
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <div className="cell">
            <label htmlFor="es-area">{w.area} *</label>
            <input id="es-area" name="area" type="number" required min={10} max={1000} step="any"
                   inputMode="decimal" value={v.area} onChange={(e) => set('area', e.target.value)} />
          </div>
          <div className="cell">
            <label htmlFor="es-floor">{w.floor}</label>
            <input id="es-floor" name="floor" type="number" min={1} max={60} inputMode="numeric"
                   placeholder={w.optional} value={v.floor}
                   onChange={(e) => set('floor', e.target.value)} />
          </div>
          <div className="cell">
            <label htmlFor="es-cond">{w.condition}</label>
            <select id="es-cond" name="condition" key={`c${round}`} value={v.condition}
                    onChange={(e) => set('condition', e.target.value)}>
              <option value="">{w.condAny}</option>
              <option value="repair">{w.condRepair}</option>
              <option value="shell">{w.condShell}</option>
            </select>
          </div>
        </div>

        <button className="go" type="submit" disabled={pending}>{pending ? w.going : w.go}</button>
        {state?.state === 'bad' ? <p className="error" role="alert">{w.bad}</p> : null}
      </form>

      <div ref={answer} tabIndex={-1} className="es-out" aria-live="polite">
        {state && state.state !== 'bad' ? (
          <>
            <Answer lang={lang} state={state} />
            <LeadPart lang={lang} state={state} key={JSON.stringify(state.spec)} />
          </>
        ) : null}
      </div>
    </>
  );
}

type Done = Exclude<EstimateState, null | { state: 'bad' }>;

function Answer({ lang, state }: { lang: Lang; state: Done }) {
  const w = estimateText(lang);
  if (state.state !== 'ok') {
    return (
      <section className="es-card es-none">
        <h2>{state.state === 'few' ? w.fewTitle : w.busyTitle}</h2>
        <p>{state.state === 'few' ? w.few : w.busy}</p>
      </section>
    );
  }
  const { answer: a, spec } = state;
  const rent = spec.deal === 'rent';
  const money = (minor: number) => publicMoney(lang, minor / 100, a.currency);
  // Середина рынка редко лежит ровно посередине вилки, и отметка стоит там,
  // где она на самом деле. Края отступают, чтобы подпись не вылезала.
  const at = a.highMinor > a.lowMinor
    ? ((a.midMinor - a.lowMinor) / (a.highMinor - a.lowMinor)) * 100 : 50;

  return (
    <section className="es-card">
      <p className="es-over">{rent ? w.rangeRent : w.range}</p>
      <h2 className="es-range num">
        {money(a.lowMinor)} — {money(a.highMinor)}{rent ? <small>{w.perMonth}</small> : null}
      </h2>
      <div className="es-scale" aria-hidden="true">
        <i style={{ left: `${Math.min(96, Math.max(4, at))}%` }} />
        <span>{w.low}</span><span>{w.high}</span>
      </div>
      <p className="es-mid num">
        {w.mid}: <b>{money(a.midMinor)}</b>
        <span>{money(a.perMetreMinor)} {w.perMeter}</span>
      </p>
      <p className="es-basis">
        <b>{w.basedOn(a.count)}.</b>{' '}
        {a.scope === 'place' ? w.scopePlace(spec.place ?? '')
          : a.scope === 'near' ? w.scopeNear(spec.place ?? '')
            : spec.place ? w.scopeCityInstead(spec.place) : w.scopeCity}
        {a.skipped.includes('floor') ? ` ${w.skipFloor}` : ''}
        {a.skipped.includes('condition') ? ` ${w.skipCondition}` : ''}
      </p>
      <p className="es-honest">{w.honest}</p>
    </section>
  );
}

function LeadPart({ lang, state }: { lang: Lang; state: Done }) {
  const d = t(lang);
  const w = estimateText(lang);
  const [result, send, pending] = useActionState(sendEstimate, null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(true);
  const s = state.spec;

  if (result?.ok) {
    return (
      <div className="sent-plate" role="status">
        <strong>{d.reqSent}</strong>
        <p>{w.sentNote}</p>
      </div>
    );
  }
  const error = !result ? null
    : result.code === 'BAD_PHONE' ? d.reqErrPhone
      : result.code === 'TOO_MANY' ? d.reqErrMany
        : result.code === 'BAD_INPUT' ? d.reqErrInput : d.reqErrGeneric;

  return (
    <form className="reqform es-card es-lead" action={send}>
      <div><h2>{w.leadTitle}</h2><p>{w.lead}</p></div>
      <input type="hidden" name="offer_deal" value={s.deal} />
      <input type="hidden" name="place" value={s.place ?? ''} />
      <input type="hidden" name="rooms" value={s.rooms} />
      <input type="hidden" name="area" value={s.area} />
      <input type="hidden" name="floor" value={s.floor ?? ''} />
      <input type="hidden" name="condition" value={s.condition ?? ''} />
      <div className="honeypot" aria-hidden="true">
        <label htmlFor="es-website">{d.honeypotLabel}</label>
        <input id="es-website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>
      <div className="reqgrid">
        <div className="cell">
          <label htmlFor="es-name">{d.yourName}</label>
          <input id="es-name" name="name" type="text" maxLength={120} autoComplete="name"
                 placeholder={d.namePlaceholder} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="cell">
          <label htmlFor="es-phone">{d.phone} *</label>
          <input id="es-phone" name="phone" type="tel" required autoComplete="tel"
                 placeholder={d.phonePlaceholder} value={phone} onChange={(e) => setPhone(e.target.value)} />
        </div>
      </div>
      <label className="consent">
        <input type="checkbox" name="consent" checked={consent}
               onChange={(e) => setConsent(e.target.checked)} />
        <span>{d.reqConsent}</span>
      </label>
      <button className="go" type="submit" disabled={pending}>{pending ? d.reqSending : w.send}</button>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </form>
  );
}
