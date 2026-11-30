/**
 * Совпадает ли объект с заявкой клиента.
 *
 * Чистый предикат для отслеживания: по нему трек-прогон решает, стоит ли
 * заводить агенту задачу «появился объект по заявке». Отдельно от базы,
 * поэтому проверяется без сети и без неё.
 *
 * ПРАВИЛО КОНСЕРВАТИВНОЕ, и это осознанно. Ложное совпадение — это задача
 * агенту о неподходящем объекте, то есть спам, от которого отслеживание
 * быстро выключат. Пропуск — тихая потеря одного объекта, который агент и
 * так увидел бы в общем списке. Поэтому при любой неясности — НЕ
 * совпадает: незаполненная комнатность, непереводимая валюта, нехватка
 * данных толкуются против совпадения, а не за.
 *
 * Бюджет заявки — в долларах: так он и вводится, и показывается в
 * кабинете (money по умолчанию USD). Цену объекта приводим к доллару
 * курсом; нет курса и валюта чужая — бюджет непроверяем, и объект не
 * совпадает.
 */

export type Requirement = {
  deal_type: 'rent' | 'sale';
  /** Бюджет в долларах. */
  budgetMinUsd: number | null;
  budgetMaxUsd: number | null;
  zones: string[];
  rooms: number[];
};

export type MatchObject = {
  deal_type: 'rent' | 'sale';
  address: string;
  zone: string | null;
  rooms: number | null;
  price: number;
  currency: string;
};

function norm(value: string | null | undefined): string {
  return (value ?? '')
    .toLowerCase()
    .replace(/ү/g, 'у').replace(/ө/g, 'о').replace(/ң/g, 'н').replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Цена объекта в долларах; нет курса для чужой валюты — null. */
function priceUsd(o: MatchObject, somPerUsd: number | null): number | null {
  if (o.currency === 'USD') return o.price;
  if (o.currency === 'KGS') {
    if (!somPerUsd || somPerUsd <= 0) return null;
    return o.price / somPerUsd;
  }
  return null;
}

export function objectMatchesRequirement(
  req: Requirement,
  o: MatchObject,
  somPerUsd: number | null,
): boolean {
  if (o.deal_type !== req.deal_type) return false;

  if (req.budgetMinUsd !== null || req.budgetMaxUsd !== null) {
    const usd = priceUsd(o, somPerUsd);
    if (usd === null) return false;
    if (req.budgetMinUsd !== null && usd < req.budgetMinUsd) return false;
    if (req.budgetMaxUsd !== null && usd > req.budgetMaxUsd) return false;
  }

  if (req.rooms.length > 0) {
    // Незаполненная комнатность — это «неизвестно», а для уведомления
    // неизвестное хуже явного несовпадения: промолчать честнее.
    if (o.rooms === null || !req.rooms.includes(o.rooms)) return false;
  }

  if (req.zones.length > 0) {
    const hay = norm(`${o.zone ?? ''} ${o.address}`);
    const hit = req.zones.some((z) => {
      const key = norm(z);
      return key !== '' && hay.includes(key);
    });
    if (!hit) return false;
  }

  return true;
}
