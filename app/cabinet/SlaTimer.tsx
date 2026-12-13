'use client';

import { useEffect, useState } from 'react';
import { plural } from '@/lib/plural';

const span = (min: number) => {
  if (min < 60) return `${min} ${plural(min, 'минуту', 'минуты', 'минут')}`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 24) return m ? `${h} ч ${m} мин` : `${h} ч`;
  const d = Math.floor(h / 24);
  return `${d} ${plural(d, 'день', 'дня', 'дней')}`;
};

/**
 * Таймер первого ответа: сколько осталось до нормы или насколько она
 * пройдена. Тикает раз в 30 секунд — минута точности агенту не нужна,
 * а вот «осталось 5 минут» должно меняться само, без перезагрузки.
 *
 * Сервер рисует то же самое по своему времени; расхождение в секунды
 * гасит suppressHydrationWarning.
 */
export function SlaTimer({ since, normMinutes = 60 }: { since: string; normMinutes?: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const passed = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000));
  const left = normMinutes - passed;
  const state = left < 0 ? 'late' : left <= 15 ? 'soon' : 'ok';

  return (
    <span className="sla" data-state={state} suppressHydrationWarning>
      {left < 0 ? `просрочена на ${span(-left)}` : `осталось ${span(left)}`}
    </span>
  );
}
