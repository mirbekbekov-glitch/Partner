import Link from 'next/link';
import { headers } from 'next/headers';
import { t, isLang, DEFAULT_LANG } from '@/lib/i18n';
import { CatalogHeader } from '../../../CatalogHeader';

export default async function ObjectNotFound() {
  const raw = (await headers()).get('x-lang');
  const lang = isLang(raw) ? raw : DEFAULT_LANG;
  const d = t(lang);
  return (
    <>
      <CatalogHeader lang={lang} />
      <div className="wrap" style={{ paddingBlock: 64 }}>
        <h1>{d.notFound}</h1>
        <p className="sub">{d.notFoundLedeObject}</p>
        <p><Link href={`/${lang}`}>{d.seeWhatIsThere}</Link></p>
      </div>
    </>
  );
}
