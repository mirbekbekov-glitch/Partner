'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { onFavoritesChange, readFavorites } from './favorites';
import { t, type Lang } from '@/lib/i18n';

/**
 * «Избранное» в шапке — со счётчиком.
 *
 * Пока ничего не отобрано, ссылки НЕТ вовсе: пустой раздел в шапке
 * каталога — это приглашение в пустую комнату. Появляется с первым
 * сердечком, и появление само по себе говорит, что нажатие запомнилось.
 */
export function FavNav({ lang }: { lang: Lang }) {
  const d = t(lang);
  const [n, setN] = useState(0);

  useEffect(() => {
    const read = () => setN(readFavorites().length);
    read();
    return onFavoritesChange(read);
  }, []);

  if (n === 0) return null;

  return (
    <Link href={`/${lang}/favorites`} className="nav-link fav-nav">
      {d.favNav}
      <span className="fav-count">{n}</span>
    </Link>
  );
}
