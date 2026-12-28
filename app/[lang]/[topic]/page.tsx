import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { connection } from 'next/server';
import { catalogPage, type CatalogItem } from '@/lib/db/catalog';
import { firstPhoto, publicMoney } from '@/lib/catalog-params';
import { thumbOf } from '@/lib/photo-url';
import { t, spaceName, type Lang } from '@/lib/i18n';
import { LANDINGS, landingBySlug, type Landing } from '@/lib/landings';
import { agencySchema, jsonLd } from '@/lib/agency-schema';
import { AGENCY_PHONES } from '@/lib/agency';
import { siteUrl } from '@/lib/site';
import { CatalogHeader } from '../../CatalogHeader';
import { CatalogFooter } from '../../CatalogFooter';
import { RequestPitch } from '../../RequestPitch';
import { Facade } from '../../Facade';
import { Photo } from '../../Photo';

/**
 * Страница под поисковый запрос: «аренда складов Бишкек» и соседние.
 * Зачем они и почему только по-русски — см. lib/landings.ts.
 */
// Не force-dynamic: с ним notFound() отдаёт 200 (см. tests/check-notfound.sh).
// Свежесть выборки держит connection() в самой странице.

/** Сколько объектов показываем: страница о теме, а не второй каталог. */
const SHOWN = 12;

function pick(lang: string, topic: string): Landing | null {
  return lang === 'ru' ? landingBySlug(topic) : null;
}

export async function generateMetadata(
  { params }: { params: Promise<{ lang: string; topic: string }> },
): Promise<Metadata> {
  const { lang, topic } = await params;
  const l = pick(lang, topic);
  if (!l) return {};
  return {
    title: l.title,
    description: l.description,
    alternates: { canonical: `/ru/${l.slug}` },
    openGraph: { type: 'website', url: `/ru/${l.slug}`, title: l.title, description: l.description },
  };
}

export default async function LandingPage({
  params,
}: {
  params: Promise<{ lang: Lang; topic: string }>;
}) {
  const { lang, topic } = await params;
  const l = pick(lang, topic);
  if (!l) notFound();
  await connection();
  const d = t(lang);

  // Витрина недоступна — страница остаётся текстом с контактами, а не 500:
  // ради текста её и заводили.
  const found = await catalogPage({ ...l.query, pageSize: SHOWN })
    .catch(() => ({ items: [] as CatalogItem[], total: 0 }));

  const schema = [
    agencySchema(),
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: l.faq.map((f) => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: { '@type': 'Answer', text: f.a },
      })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Liberterra', item: siteUrl('/ru') },
        { '@type': 'ListItem', position: 2, name: l.h1, item: siteUrl(`/ru/${l.slug}`) },
      ],
    },
  ];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(schema) }} />
      <CatalogHeader lang={lang} />
      <div className="wrap">
        <Link className="back" href={`/${lang}`}>{d.toAll}</Link>
        <div className="dhead">
          <h1>{l.h1}</h1>
          {l.intro.map((p) => <p key={p} className="sub">{p}</p>)}
          <p className="sub">
            {AGENCY_PHONES.map((p, i) => (
              <span key={p.href}>
                {i > 0 ? ' · ' : ''}
                <a href={p.href} className="mono">{p.display}</a>
              </span>
            ))}
          </p>
        </div>

        {found.items.length > 0 ? (
          <>
            <h2>Объекты сейчас</h2>
            <div className="grid">
              {found.items.map((o) => {
                const photo = thumbOf(firstPhoto(o.photos) ?? '') || null;
                const facade = <Facade o={o} alt={d.drawingAlt} />;
                const kind = spaceName(lang, o);
                return (
                  <div className="item-wrap" key={o.id}>
                    <Link className="item" href={`/${lang}/objects/${o.slug ?? o.id}`}>
                      <div className="pic">
                        {photo ? <Photo src={photo} fallback={facade} signed /> : facade}
                        <div className="flags">
                          <span className="flag deal">{o.deal_type === 'sale' ? d.sale : d.rent}</span>
                        </div>
                      </div>
                      <div className="info">
                        <span className="price-row">
                          <span className="price num">
                            {publicMoney(lang, o.price, o.currency)}
                            {o.deal_type === 'rent' ? <small>{d.perMonth}</small> : null}
                          </span>
                        </span>
                        <span className="addr" title={o.address}>{o.address}</span>
                        <div className="facts">
                          <span className="fact">{kind.charAt(0).toUpperCase() + kind.slice(1)}</span>
                          {o.area ? <span className="fact">{o.area} {d.sqm}</span> : null}
                        </div>
                      </div>
                    </Link>
                  </div>
                );
              })}
            </div>
            {found.total > found.items.length ? (
              <p><Link href={l.catalog}>Смотреть все объекты ({found.total})</Link></p>
            ) : null}
          </>
        ) : null}

        <section className="landing-faq">
          <h2>Частые вопросы</h2>
          {l.faq.map((f) => (
            <details key={f.q}>
              <summary>{f.q}</summary>
              <p>{f.a}</p>
            </details>
          ))}
        </section>

        <nav className="landing-faq">
          <h2>Другие направления</h2>
          <ul>
            {LANDINGS.filter((x) => x.slug !== l.slug).map((x) => (
              <li key={x.slug}><Link href={`/ru/${x.slug}`}>{x.h1}</Link></li>
            ))}
          </ul>
        </nav>
      </div>
      <RequestPitch lang={lang} />
      <CatalogFooter lang={lang} />
    </>
  );
}
