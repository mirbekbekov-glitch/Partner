import Link from 'next/link';
import { estimateText } from '@/lib/estimate-text';
import type { Lang } from '@/lib/i18n';

/** Полоса на главной для того, у кого квартира есть, а не ищется. */
export function EstimateBand({ lang }: { lang: Lang }) {
  const w = estimateText(lang);
  return (
    <section className="wrap">
      <div className="es-band">
        <div><h2>{w.bandTitle}</h2><p>{w.bandLede}</p></div>
        <Link href={`/${lang}/ocenka`}>{w.go}</Link>
      </div>
    </section>
  );
}
