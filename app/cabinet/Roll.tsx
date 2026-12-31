'use client';

import NumberFlow from '@number-flow/react';

/**
 * Число, которое прокручивается, когда меняется: сменили период — видно,
 * что выросло, а что упало. При открытии страницы стоит на месте.
 */
export function Roll({ n, suffix }: { n: number; suffix?: string }) {
  return <NumberFlow className="roll" value={n} suffix={suffix} locales="ru-RU" />;
}
