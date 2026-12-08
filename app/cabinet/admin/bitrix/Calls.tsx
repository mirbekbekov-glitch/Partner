'use client';

import { useState } from 'react';
import { callsBoundary, importCallMonth } from './actions';

/**
 * Перенос истории звонков, месяц за месяцем.
 *
 * Работой распоряжается страница, а не сервер, по той же причине, что и
 * пересчёт миниатюр: шестьдесят пять тысяч разговоров в один заход не
 * прочитать — ни время воркера, ни пределы портала этого не позволят.
 * Страница идёт по месяцам и показывает, где находится.
 *
 * Вкладку надо держать открытой. Прервётся — ничего не потеряется:
 * перенесённое уже в базе, а повторный запуск пройдёт те же месяцы
 * заново и ничего не задвоит: ключом стоит номер звонка в Битриксе.
 */

/** С этого месяца начинается журнал телефонии портала. */
const FIRST = '2024-04';

function monthsUntil(untilIso: string): string[] {
  const end = new Date(untilIso);
  const out: string[] = [];
  let [y, m] = FIRST.split('-').map(Number);

  while (y < end.getUTCFullYear() || (y === end.getUTCFullYear() && m <= end.getUTCMonth() + 1)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

export function CallsImport() {
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true); setError(null); setLog([]);

    try {
      const edge = await callsBoundary();
      if (!edge.ok || !edge.until) { setError(edge.text); return; }

      const months = monthsUntil(edge.until);
      setLog([edge.text, `Месяцев к переносу: ${months.length}.`]);

      let read = 0;
      let created = 0;

      for (const [i, month] of months.entries()) {
        setStage(`${i + 1} из ${months.length}: ${month}`);

        const step = await importCallMonth(month, edge.until);
        if (!step.ok) {
          // Месяц не прошёл — это не повод бросать остальные: пропуск
          // виден в списке, и повторный запуск возьмёт его снова.
          setLog((l) => [...l, `${month}: ${step.text}`]);
          continue;
        }

        read += step.read ?? 0;
        created += step.created ?? 0;
        setLog((l) => [...l, step.text]);
      }

      setLog((l) => [...l, '', `Итого: прочитано ${read}, записано новых ${created}.`]);
    } finally {
      setBusy(false);
      setStage(null);
    }
  }

  return (
    <div className="stack">
      <div>
        <button type="button" onClick={run} disabled={busy}>
          {busy ? 'Переносим…' : 'Перенести историю звонков'}
        </button>
      </div>

      {stage ? <p className="key">{stage}</p> : null}
      {error ? <p className="error">{error}</p> : null}

      {log.length ? (
        <pre className="key" style={{ whiteSpace: 'pre-wrap', maxHeight: 320, overflow: 'auto' }}>
          {log.join('\n')}
        </pre>
      ) : null}
    </div>
  );
}
