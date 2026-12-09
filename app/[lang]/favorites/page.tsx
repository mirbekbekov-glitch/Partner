import Link from 'next/link';
import type { Metadata } from 'next';
import { catalogByIds } from '@/lib/db/catalog';
import { CatalogHeader } from '../../CatalogHeader';
import { CatalogFooter } from '../../CatalogFooter';
import { FavButton } from '../../FavButton';
import { ShareButton } from '../../ShareButton';
import { FavSend } from './FavSend';
import { Photo } from '../../Photo';
import { Facade } from '../../Facade';
import { firstPhoto, publicMoney } from '@/lib/catalog-params';
import { thumbOf } from '@/lib/photo-url';
import { t, spaceName, isLang, type Lang } from '@/lib/i18n';

/**
 * Избранное посетителя.
 *
 * СПИСОК ЕДЕТ В АДРЕСЕ, а собирается на сервере. Первая версия читала
 * идентификаторы из браузера и дозагружала объявления из страницы — и
 * зависала на «загружаем», хотя ответ с объявлениями приходил. Серверная
 * сборка убирает этот класс поломок целиком, работает без JavaScript и
 * заодно делает подборку тем, чем она и должна быть: ссылкой, которой
 * можно поделиться.
 *
 * Сердечки по-прежнему живут в браузере — они и есть источник адреса:
 * ссылку в шапке собирает FavNav из того, что отмечено.
 *
 * Закрыта от поисковиков: за этим адресом у каждого своё.
 */
export async function generateMetadata(
  { params }: { params: Promise<{ lang: string }> },
): Promise<Metadata> {
  const { lang } = await params;
  const d = t(isLang(lang) ? lang : 'ru');
  return { title: d.favTitle, robots: { index: false, follow: false } };
}

export default async function Favorites({
  params, searchParams,
}: {
  params: Promise<{ lang: Lang }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { lang } = await params;
  const d = t(lang);

  const raw = (await searchParams).ids;
  const ids = String(Array.isArray(raw) ? raw[0] : (raw ?? ''))
    .split(',').map((v) => v.trim()).filter(Boolean).slice(0, 60);

  // Сбой выдачи не должен ронять страницу: пустая подборка честнее
  // пятисотой, и сердечки от этого не теряются.
  const items = ids.length > 0 ? await catalogByIds(ids).catch(() => []) : [];

  return (
    <>
      <CatalogHeader lang={lang} money={null} />
      <div className="wrap fav-page">
        <div className="fav-top">
          <h1>{d.favTitle}</h1>
          {items.length > 0 ? <ShareButton lang={lang} title={d.favTitle} /> : null}
        </div>

        {items.length === 0 ? (
          <div className="fav-empty">
            <p><strong>{d.favEmpty}</strong></p>
            <p className="key">{d.favEmptyHow}</p>
            <Link className="pitch-go" href={`/${lang}`}>{d.toAll}</Link>
          </div>
        ) : (
          <>
            <ul className="fav-list">
              {items.map((o) => {
                const photo = thumbOf(firstPhoto(o.photos) ?? '') || null;
                const facade = <Facade o={o} alt={d.drawingAlt} />;
                return (
                  <li key={o.id} className="fav-item">
                    <Link href={`/${lang}/objects/${o.slug ?? o.id}`} className="fav-pic">
                      {photo ? <Photo src={photo} fallback={facade} /> : facade}
                    </Link>
                    <div className="fav-body">
                      <Link href={`/${lang}/objects/${o.slug ?? o.id}`} className="fav-addr">
                        {o.address}
                      </Link>
                      <p className="key">
                        {o.deal_type === 'sale' ? d.sale : d.rent} · {spaceName(lang, o)}
                        {o.area ? ` · ${o.area} ${d.sqm}` : ''}
                      </p>
                      <p className="fav-price num">
                        {publicMoney(lang, o.price, o.currency)}
                      </p>
                    </div>
                    <FavButton lang={lang} id={o.id} />
                  </li>
                );
              })}
            </ul>
            <FavSend lang={lang} ids={items.map((o) => o.id)} />
          </>
        )}
      </div>
      <CatalogFooter lang={lang} />
    </>
  );
}
