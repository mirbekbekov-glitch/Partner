import Link from 'next/link';
import type { Metadata } from 'next';
import { markOfferOpened, offerByToken } from '@/lib/db/offers';
import { CatalogHeader } from '../../../CatalogHeader';
import { CatalogFooter } from '../../../CatalogFooter';
import { Photo } from '../../../Photo';
import { Facade } from '../../../Facade';
import { Reactions } from './Reactions';
import { firstPhoto, publicMoney } from '@/lib/catalog-params';
import { thumbOf } from '@/lib/photo-url';
import { AGENCY_PHONES } from '@/lib/agency';
import { t, spaceName, isLang, type Lang } from '@/lib/i18n';

/**
 * Коммерческое предложение по ссылке.
 *
 * Открывается БЕЗ ВХОДА: клиент не регистрируется, иначе КП никто не
 * откроет. Ключ один — токен, и он длинный и случайный, потому что
 * ссылку пересылают.
 *
 * Страница всегда показывает то, что в базе сейчас: цена поменялась —
 * клиент видит новую, объект сняли — он уходит из подборки. Этим ссылка
 * и отличается от PDF, который устаревает в момент отправки.
 *
 * Закрыта от поисковиков и не кешируется: за каждым адресом свой клиент.
 */
export const dynamic = 'force-dynamic';

export async function generateMetadata(
  { params }: { params: Promise<{ lang: string }> },
): Promise<Metadata> {
  const { lang } = await params;
  const d = t(isLang(lang) ? lang : 'ru');
  return { title: d.kpTitle, robots: { index: false, follow: false } };
}

export default async function OfferPage({
  params,
}: {
  params: Promise<{ lang: Lang; token: string }>;
}) {
  const { lang, token } = await params;
  const d = t(lang);

  const offer = await offerByToken(token).catch(() => null);

  // Устаревшая ссылка — не «страница не найдена». Клиент получил её от
  // человека, и голая 404 читается как «вас обманули». Говорим, что
  // случилось, и что делать дальше.
  if (!offer) {
    return (
      <>
        <CatalogHeader lang={lang} money={null} />
        <div className="wrap fav-page">
          <h1>{d.kpTitle}</h1>
          <div className="fav-empty">
            <p className="key">{d.kpGone}</p>
            <Link className="pitch-go" href={`/${lang}`}>{d.toAll}</Link>
          </div>
        </div>
        <CatalogFooter lang={lang} />
      </>
    );
  }

  // Отметка об открытии не должна ронять страницу: клиент пришёл
  // смотреть квартиры, а не вести нашу статистику.
  await markOfferOpened(token).catch(() => {});

  return (
    <>
      <CatalogHeader lang={lang} money={null} />
      <div className="wrap fav-page">
        <h1>{d.kpTitle}</h1>
        {offer.agent_name ? (
          <p className="key">{d.kpFrom(offer.agent_name)}</p>
        ) : null}
        {offer.note ? <p className="kp-note">{offer.note}</p> : null}
        <p className="key">{d.kpLead}</p>

        <ul className="fav-list">
          {offer.items.map(({ item_id, reaction, object: o }) => {
            const photo = thumbOf(firstPhoto(o.photos) ?? '') || null;
            const facade = <Facade o={o} alt={d.drawingAlt} />;
            return (
              <li key={item_id}
                  className={`fav-item kp-item${reaction ? ` is-${reaction}` : ''}`}>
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
                  <p className="fav-price num">{publicMoney(lang, o.price, o.currency)}</p>
                  <Reactions lang={lang} token={offer.token}
                             itemId={item_id} reaction={reaction} />
                </div>
              </li>
            );
          })}
        </ul>

        <p className="key">
          {d.kpCall}: <a href={AGENCY_PHONES[0].href}>{AGENCY_PHONES[0].display}</a>
        </p>
      </div>
      <CatalogFooter lang={lang} />
    </>
  );
}
