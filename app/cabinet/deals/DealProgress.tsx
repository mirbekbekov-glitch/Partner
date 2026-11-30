import type { CSSProperties } from 'react';

/**
 * Полоса этапов сделки — те же четыре, что и на канбан-доске
 * (app/cabinet/deals/Board.tsx): аванс → документы → подписание → расчёт.
 *
 * Заполнение едет от 0 до текущего этапа за 400мс при загрузке страницы.
 * Анимация чисто на CSS (scaleX, без reflow): элемент покоится на
 * scaleX(var(--p)), а keyframe тянет его от нуля — см. cabinet.css.
 *
 * «Закрыта» — полоса целиком. «Сорвана» — прогресс обманывал бы, поэтому
 * полоса приглушена и подписана отдельно.
 */
const STAGES = [
  { key: 'deposit', title: 'Аванс' },
  { key: 'documents', title: 'Документы' },
  { key: 'signing', title: 'Подписание' },
  { key: 'settlement', title: 'Расчёт' },
] as const;

export function DealProgress({ status }: { status: string }) {
  const failed = status === 'failed';
  const closed = status === 'closed';
  const idx = STAGES.findIndex((s) => s.key === status);
  // Закрыта — все этапы; активный — по его номеру; сорвана/неизвестно — пусто.
  const reached = closed ? STAGES.length : Math.max(0, idx + 1);
  const p = failed ? 0 : reached / STAGES.length;

  return (
    <div className={`deal-progress${failed ? ' is-failed' : ''}`}
         style={{ '--p': p } as CSSProperties}
         role="group" aria-label="Этап сделки">
      <div className="dp-track"><div className="dp-fill" /></div>
      <ol className="dp-steps">
        {STAGES.map((s, i) => (
          <li key={s.key}
              className={!failed && (closed || i <= idx) ? 'is-done' : undefined}
              aria-current={!failed && !closed && i === idx ? 'step' : undefined}>
            {s.title}
          </li>
        ))}
      </ol>
      {failed ? <p className="dp-note">Сделка сорвана</p> : null}
    </div>
  );
}
