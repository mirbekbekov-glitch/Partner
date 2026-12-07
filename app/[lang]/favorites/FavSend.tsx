'use client';

import Link from 'next/link';
import { useActionState, useEffect } from 'react';
import { clearFavorites } from '../../favorites';
import { sendFavorites, type FavSendResult } from '../../favorites-actions';
import { useToast } from '../../Toaster';
import { t, type Lang } from '@/lib/i18n';

/**
 * «Отправить агенту» под списком избранного.
 *
 * Клиентская здесь только форма: сам список собирает сервер по адресу
 * страницы. Раньше список тоже грузился из браузера — и завис на
 * «загружаем», хотя ответ с объявлениями приходил. Серверная сборка
 * убирает этот класс поломок целиком: показывать нечего, пока нечего
 * показывать, и ждать тоже нечего.
 */
export function FavSend({ lang, ids }: { lang: Lang; ids: string[] }) {
  const d = t(lang);
  const { showToast } = useToast();
  const [result, send, sending] = useActionState<FavSendResult | null, FormData>(
    sendFavorites, null,
  );

  const sent = result?.ok ?? false;
  useEffect(() => {
    if (sent) {
      showToast(d.favSent, 'success');
      clearFavorites();
    }
  }, [sent, showToast, d.favSent]);

  if (result?.ok) {
    return (
      <div className="fav-empty">
        <p><strong>{d.favSent}</strong></p>
        <p className="key">{d.favSentNote}</p>
        <Link className="pitch-go" href={`/${lang}`}>{d.toAll}</Link>
      </div>
    );
  }

  return (
    <>
      <button type="button" className="btn ghostlink" onClick={() => clearFavorites()}>
        {d.favClear}
      </button>

      <form action={send} className="fav-send">
        <h2>{d.favSend}</h2>
        <p className="key">{d.favSendNote}</p>

        <input type="hidden" name="ids" value={ids.join(',')} />
        <input type="hidden" name="lang" value={lang} />
        <input type="hidden" name="origin"
               value={typeof window === 'undefined' ? '' : window.location.origin} />

        <label className="key" htmlFor="fav-name">{d.yourName}</label>
        <input id="fav-name" name="name" type="text" placeholder={d.namePlaceholder} />

        <label className="key" htmlFor="fav-phone">{d.phone}</label>
        <input id="fav-phone" name="phone" type="tel" required
               placeholder={d.phonePlaceholder} />

        <label className="key" htmlFor="fav-note">{d.messageLabel}</label>
        <textarea id="fav-note" name="note" rows={2}
                  placeholder={d.messagePlaceholder} />

        <label className="check">
          <input type="checkbox" name="consent" defaultChecked /> {d.reqConsent}
        </label>

        {/* Поле-приманка: людям не видно, роботы заполняют. */}
        <label className="trap" aria-hidden="true">
          {d.honeypotLabel}
          <input name="trap" tabIndex={-1} autoComplete="off" />
        </label>

        <button type="submit" disabled={sending}>
          {sending ? d.sending : d.favSend}
        </button>

        {result && !result.ok ? (
          <p className="warn">
            {result.code === 'BAD_PHONE' ? d.errPhone
              : result.code === 'TOO_MANY' ? d.errMany : d.errGeneric}
          </p>
        ) : null}
      </form>
    </>
  );
}
