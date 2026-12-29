'use client';

import { useRef, useState, useTransition } from 'react';
import { isLeadCode, LEAD_SOURCES, leadSourceTitle } from '@/lib/lead-source';
import { useToast } from '../Toaster';
import { saveClientAbout } from './actions';

const OTHER = 'other';

/** Выбор источника: список и своё слово, если в нём нет нужного. */
export function LeadSourcePick({ id, value, onPick, name, disabled, ask }: {
  id: string; value: string; name?: string; disabled?: boolean;
  /** Вопрос первой строкой списка — там, где подписи над полем нет. */
  ask?: string;
  /** Готовое значение: код, слово или пусто. */
  onPick?: (v: string) => void;
}) {
  const custom = value !== '' && !isLeadCode(value);
  const [pick, setPick] = useState(custom ? OTHER : value);
  const [words, setWords] = useState(custom ? value : '');

  return (
    <>
      <select id={id} name={name && pick !== OTHER ? name : undefined} value={pick} disabled={disabled}
        aria-label={ask}
        onChange={(e) => {
          setPick(e.target.value);
          if (e.target.value !== OTHER) onPick?.(e.target.value);
        }}>
        <option value="">{ask ?? 'не указано'}</option>
        {LEAD_SOURCES.map(([code, title]) => <option key={code} value={code}>{title}</option>)}
        <option value={OTHER}>Другое…</option>
      </select>
      {pick === OTHER ? (
        <input name={name} type="text" value={words} maxLength={60} autoComplete="off" autoFocus={!custom}
          aria-label="Откуда пришёл, своими словами" placeholder="Напишите откуда" disabled={disabled}
          onChange={(e) => setWords(e.target.value)}
          onBlur={() => { if (words.trim()) onPick?.(words.trim()); }}
          onKeyDown={(e) => { if (onPick && e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />
      ) : null}
    </>
  );
}

/**
 * Компания клиента и откуда он пришёл — прямо в карточке, без кнопки.
 *
 * Спрятанное за «Изменить имя, роли, заметку» не заполнял никто: источник
 * там стоял с самого начала и за всё время не записан ни разу. Поэтому
 * сохраняется само: выбрал из списка или вышел из поля.
 */
export function ClientAbout({ id, company, lead, canEdit, isCompany = false }: {
  id: string; company: string | null; lead: string | null; canEdit: boolean;
  /** Сама запись — компания: её название уже стоит именем. */
  isCompany?: boolean;
}) {
  const [text, setText] = useState(company ?? '');
  const saved = useRef({ company: company ?? '', lead_source: lead ?? '' });
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const { showToast } = useToast();

  if (!canEdit) {
    if (!company && !lead) return null;
    return (
      <dl className="obj-facts client-facts">
        {company ? <div><dt>Компания</dt><dd>{company}</dd></div> : null}
        {lead ? <div><dt>Откуда пришёл</dt><dd>{leadSourceTitle(lead)}</dd></div> : null}
      </dl>
    );
  }

  const save = (what: 'company' | 'lead_source', value: string) => {
    if (value === saved.current[what]) return;
    start(async () => {
      setError(null);
      try {
        const r = await saveClientAbout(id, { [what]: value });
        if (r.error) { setError(r.error); return; }
        saved.current[what] = value;
        showToast(what === 'company' ? 'Компания записана' : 'Источник записан', 'success');
      } catch {
        setError('Не записалось. Проверьте связь и попробуйте ещё раз.');
      }
    });
  };

  return (
    <div className="client-about">
      {isCompany ? null : (
        <div>
          <label className="key" htmlFor={`company-${id}`}>Компания</label>
          <input id={`company-${id}`} type="text" value={text} maxLength={120} autoComplete="off"
            placeholder="ОсОО Ромашка"
            onChange={(e) => setText(e.target.value)}
            onBlur={() => save('company', text.trim())}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />
        </div>
      )}
      <div>
        <label className="key" htmlFor={`lead-${id}`}>Откуда пришёл</label>
        <LeadSourcePick id={`lead-${id}`} value={lead ?? ''} onPick={(v) => save('lead_source', v)} />
      </div>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </div>
  );
}
