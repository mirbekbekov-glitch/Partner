import type { Metadata } from 'next';
import { CatalogHeader } from '../../CatalogHeader';
import { CatalogFooter } from '../../CatalogFooter';
import { FavList } from './FavList';
import { t, isLang, type Lang } from '@/lib/i18n';

/**
 * Избранное посетителя.
 *
 * Серверная часть — только рама: шапка, заголовок, подвал. Сам список
 * живёт в браузере, и сервер о нём не знает (см. app/favorites.ts).
 *
 * Страница закрыта от поисковиков: у каждого посетителя за этим адресом
 * своё содержимое, а по этой ссылке робот увидит пустую комнату.
 */
export const dynamic = 'force-static';

export async function generateMetadata(
  { params }: { params: Promise<{ lang: string }> },
): Promise<Metadata> {
  const { lang } = await params;
  const d = t(isLang(lang) ? lang : 'ru');
  return { title: d.favTitle, robots: { index: false, follow: false } };
}

export default async function Favorites(
  { params }: { params: Promise<{ lang: Lang }> },
) {
  const { lang } = await params;
  const d = t(lang);

  return (
    <>
      <CatalogHeader lang={lang} money={null} />
      <div className="wrap fav-page">
        <h1>{d.favTitle}</h1>
        <FavList lang={lang} />
      </div>
      <CatalogFooter lang={lang} />
    </>
  );
}
