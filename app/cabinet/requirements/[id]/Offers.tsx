'use client';

import { when } from '@/lib/when';
import { useActionState, useState } from 'react';
import { buildOffer, dropOffer, type OfferResult } from '../offer-actions';
import type { OfferSummary } from '@/lib/db/offers';

/**
 * Коммерческие предложения заявки.
 *
 * КП — это подборы клиента, собранные в одну ссылку: агент кидает её в
 * WhatsApp, клиент отмечает, что подходит, и отметки возвращаются сюда
 * статусами подборов.
 *
 * Ссылка показана целиком и копируется кнопкой: её несут в чужое
 * приложение, и «скопировать» — единственное, что с ней делают.
 */
export function Offers({
  requirementId, offers, origin,
}: {
  requirementId: string;
  offers: OfferSummary[];
  origin: string;
}) {
  const [made, build, building] = useActionState<OfferResult, FormData>(
    async (_prev, fd) => buildOffer(fd), { error: null },
  );
  const [dropped, drop, dropping] = useActionState<OfferResult, FormData>(
    async (_prev, fd) => dropOffer(fd), { error: null },
  );
  const [copied, setCopied] = useState<string | null>(null);

  const linkOf = (token: string) => `${origin}/ru/kp/${token}`;

  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h2>Коммерческое предложение</h2>
      <p className="key">
        Собирает отобранные объекты в одну ссылку. Клиент открывает её без
        регистрации и отмечает, что подходит, — отметки вернутся сюда,
        в подборы. Точный адрес в КП не показывается.
      </p>

      <form action={build} className="terms-form">
        <input type="hidden" name="id" value={requirementId} />
        <div className="field s4">
          <label className="key" htmlFor="offer-note">Что написать клиенту</label>
          <input id="offer-note" name="note" type="text"
                 placeholder="Посмотрите, пожалуйста, эти четыре — все свободны с января" />
        </div>
        <button type="submit" disabled={building}>
          {building ? 'Собираем…' : 'Собрать КП'}
        </button>
      </form>
      {made.error ? <p className="warn">{made.error}</p> : null}
      {dropped.error ? <p className="warn">{dropped.error}</p> : null}

      {offers.length === 0 ? null : (
        <ul className="offer-list">
          {offers.map((o) => (
            <li key={o.id} className="offer-row">
              <div className="offer-link">
                <code>{linkOf(o.token)}</code>
                <button type="button" className="btn ghostlink"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(linkOf(o.token));
                            setCopied(o.id);
                          } catch { /* буфер недоступен — ссылка видна целиком */ }
                        }}>
                  {copied === o.id ? 'скопировано' : 'скопировать'}
                </button>
              </div>
              <p className="key">
                {o.items} объект(ов)
                {o.liked > 0 ? ` · нравится ${o.liked}` : ''}
                {o.rejected > 0 ? ` · не подошло ${o.rejected}` : ''}
                {' · '}
                {o.opened_at
                  ? `открыто ${when(o.opened_at)}`
                  : 'клиент ещё не открывал'}
              </p>
              <form action={drop} style={{ display: 'inline' }}
                    onSubmit={(e) => {
                      if (!window.confirm('Удалить КП? Ссылка перестанет открываться, и ответы клиента по ней пропадут.')) {
                        e.preventDefault();
                      }
                    }}>
                <input type="hidden" name="id" value={requirementId} />
                <input type="hidden" name="offer_id" value={o.id} />
                <button type="submit" className="ghost" disabled={dropping}>
                  Удалить
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
