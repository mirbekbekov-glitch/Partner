import type { Metadata } from 'next';
import { CatalogHeader } from '../../CatalogHeader';
import { CatalogFooter } from '../../CatalogFooter';
import { EstimateForm } from './EstimateForm';
import { estimateText } from '@/lib/estimate-text';
import { PLACE_NAMES } from '@/lib/market/bishkek-places';
import { isLang, LANGS, type Lang } from '@/lib/i18n';

/** Подвал спрашивает города и агентов у базы на каждый запрос. */
export const dynamic = 'force-dynamic';

export async function generateMetadata(
  { params }: { params: Promise<{ lang: string }> },
): Promise<Metadata> {
  const { lang } = await params;
  const w = estimateText(isLang(lang) ? lang : 'ru');
  return {
    title: w.metaTitle,
    description: w.lede,
    alternates: {
      canonical: `/${lang}/ocenka`,
      languages: Object.fromEntries(LANGS.map((l) => [l, `/${l}/ocenka`])),
    },
  };
}

export default async function EstimatePage({ params }: { params: Promise<{ lang: Lang }> }) {
  const { lang } = await params;
  const w = estimateText(lang);
  return (
    <div className="look">
      <CatalogHeader lang={lang} />
      <section className="hero hero-slim">
        <div className="hero-in wrap">
          <h1>{w.title}</h1>
          <p className="lede">{w.lede}</p>
        </div>
      </section>
      <div className="wrap">
        <div className="console reqconsole es-box">
          <EstimateForm lang={lang} places={PLACE_NAMES} />
        </div>
        <section className="es-how">
          <h2>{w.howTitle}</h2>
          <ol>
            <li><b>{w.how1}</b><span>{w.how1n}</span></li>
            <li><b>{w.how2}</b><span>{w.how2n}</span></li>
            <li><b>{w.how3}</b><span>{w.how3n}</span></li>
          </ol>
        </section>
      </div>
      <CatalogFooter lang={lang} />
    </div>
  );
}
