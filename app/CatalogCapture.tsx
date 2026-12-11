'use client';

/**
 * Перехват заявки на пустой выдаче.
 *
 * Человек дошёл до конца фильтров — он уже сказал, что ищет. Отправлять
 * его на отдельную страницу, чтобы он повторил это второй раз руками, —
 * значит потерять его на последнем шаге. Условия уходят скрытыми полями,
 * от него остаётся только телефон.
 *
 * Обязателен один телефон. Каждое лишнее поле здесь — потерянная заявка:
 * это не форма знакомства, а последняя возможность не разойтись.
 */

import { useActionState } from 'react';
import { submitRequest, type RequestResult } from './request-actions';

export type CapturePicked = {
  deal: string;
  space_type?: string | null;
  rooms?: number | null;
  city?: string | null;
  district?: string | null;
  budget?: string | null;
  budget_currency?: string | null;
};

export function CatalogCapture(
  { picked, labels }:
  { picked: CapturePicked; labels: { phone: string; go: string; sent: string; fail: string } },
) {
  const [state, action, pending] = useActionState<RequestResult | null, FormData>(
    submitRequest, null,
  );

  if (state?.ok) return <p className="capture-sent">{labels.sent}</p>;

  return (
    <form action={action} className="capture">
      {/* Источник: по нему в кабинете видно, что заявка родилась из
          пустой выдачи, а не из формы на странице заявки. Это разные
          люди — один не нашёл, другой пришёл рассказать, что ищет. */}
      <input type="hidden" name="source" value="catalog-empty" />
      <input type="hidden" name="deal" value={picked.deal} />
      {picked.space_type ? <input type="hidden" name="space_type" value={picked.space_type} /> : null}
      {picked.rooms ? <input type="hidden" name="rooms" value={String(picked.rooms)} /> : null}
      {picked.city ? <input type="hidden" name="city" value={picked.city} /> : null}
      {picked.district ? <input type="hidden" name="district" value={picked.district} /> : null}
      {picked.budget ? <input type="hidden" name="budget" value={picked.budget} /> : null}
      {picked.budget_currency
        ? <input type="hidden" name="budget_currency" value={picked.budget_currency} /> : null}

      {/* Поле-приманка, как в большой форме: заполняют его только
          роботы. Спрятано от глаз и от чтения с экрана, но не
          отключено — выключенное поле робот узнаёт так же легко. */}
      <div className="honeypot" aria-hidden="true">
        <input name="website" tabIndex={-1} autoComplete="off" />
      </div>

      <input
        name="phone" type="tel" required inputMode="tel"
        placeholder={labels.phone} className="capture-phone"
      />
      <button type="submit" className="pitch-go" disabled={pending}>{labels.go}</button>
      {state && !state.ok ? <span className="capture-fail">{labels.fail}</span> : null}
    </form>
  );
}
