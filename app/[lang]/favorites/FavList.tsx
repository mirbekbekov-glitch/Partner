'use client';

import Link from 'next/link';
import { useActionState, useEffect, useState } from 'react';
import { clearFavorites, onFavoritesChange, readFavorites } from '../../favorites';
import { FavButton } from '../../FavButton';
import { favoriteItems, sendFavorites, type FavSendResult } from '../../favorites-actions';
import { useToast } from '../../Toaster';
import { Photo } from '../../Photo';
import { t, spaceName, type Lang } from '@/lib/i18n';
import { firstPhoto, publicMoney } from '@/lib/catalog-params';
import { thumbOf } from '@/lib/photo-url';

type Item = Awaited<ReturnType<typeof favoriteItems>>[number];

/**
 * Избранное посетителя.
 *
 * Список клиентский целиком, потому что хранится он в браузере: сервер не
 * знает, что отобрал этот человек, и отдать готовую страницу не может.
 * Поэтому сначала читаются идентификаторы, затем одним вызовом — сами
 * объявления, витринным запросом.
 *
 * Снятые с публикации объекты просто не возвращаются и тихо исчезают из
 * списка: показывать «объявление снято» в подборке, которую человек
 * понесёт агенту, — значит обещать то, чего нет.
 */
export function FavList({ lang }: { lang: Lang }) {
  const d = t(lang);
  const { showToast } = useToast();

  // Ключ — СТРОКА, а не массив. readFavorites() отдаёт новый массив при
  // каждом чтении, и как зависимость эффекта он менялся при каждом
  // событии: эффект перезапускался, прежний помечал себя устаревшим — и
  // загрузка не снималась никогда. Страница так и висела на «загружаем»,
  // хотя объявления с сервера уже пришли.
  const [key, setKey] = useState<string | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [result, send, sending] = useActionState<FavSendResult | null, FormData>(
    sendFavorites, null,
  );

  useEffect(() => {
    const read = () => setKey(readFavorites().join(','));
    read();
    return onFavoritesChange(read);
  }, []);

  useEffect(() => {
    if (key === null) return;
    const ids = key ? key.split(',') : [];
    if (ids.length === 0) { setItems([]); setLoading(false); return; }

    let alive = true;
    setLoading(true);
    // Загрузка снимается в ОБОИХ исходах и даже когда ответ устарел:
    // иначе один устаревший ответ оставляет страницу в «загружаем»
    // навсегда — ровно это и случилось при первой выкладке.
    favoriteItems(ids).then(
      (list) => { if (alive) { setItems(list); setLoading(false); } },
      () => { if (alive) { setItems([]); setLoading(false); } },
    );
    return () => { alive = false; };
  }, [key]);

  const sent = result?.ok ?? false;
  useEffect(() => {
    if (sent) showToast(d.favSent, 'success');
  }, [sent, showToast, d.favSent]);

  if (key === null || (loading && items.length === 0)) {
    return <p className="key">{d.favLoading}</p>;
  }

  if (items.length === 0) {
    return (
      <div className="fav-empty">
        <p><strong>{d.favEmpty}</strong></p>
        <p className="key">{d.favEmptyHow}</p>
        <Link className="pitch-go" href={`/${lang}`}>{d.toAll}</Link>
      </div>
    );
  }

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
      <ul className="fav-list">
        {items.map((o) => {
          const photo = thumbOf(firstPhoto(o.photos) ?? '') || null;
          return (
            <li key={o.id} className="fav-item">
              <Link href={`/${lang}/objects/${o.id}`} className="fav-pic">
                {photo ? <Photo src={photo} fallback={<span className="fav-nopic" />} /> : <span className="fav-nopic" />}
              </Link>
              <div className="fav-body">
                <Link href={`/${lang}/objects/${o.id}`} className="fav-addr">{o.address}</Link>
                <p className="key">
                  {o.deal_type === 'sale' ? d.sale : d.rent} · {spaceName(lang, o)}
                  {o.area ? ` · ${o.area} ${d.sqm}` : ''}
                </p>
                <p className="fav-price num">{publicMoney(lang, o.price, o.currency)}</p>
              </div>
              <FavButton lang={lang} id={o.id} />
            </li>
          );
        })}
      </ul>

      <button type="button" className="btn ghostlink" onClick={() => clearFavorites()}>
        {d.favClear}
      </button>

      {/* Отправка — тот же разговор, что и под объявлением: имя, телефон,
          согласие. Список объектов уходит скрытым полем, а не собирается
          на сервере заново: отправляется ровно то, что человек видит. */}
      <form action={send} className="fav-send">
        <h2>{d.favSend}</h2>
        <p className="key">{d.favSendNote}</p>

        <input type="hidden" name="ids" value={items.map((o) => o.id).join(',')} />
        <input type="hidden" name="lang" value={lang} />
        <input
          type="hidden"
          name="origin"
          value={typeof window === 'undefined' ? '' : window.location.origin}
        />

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

        {/* Поле-приманка: людям оно не видно, роботы его заполняют. */}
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
