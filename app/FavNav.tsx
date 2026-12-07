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
  // Ссылка НЕСЁТ отобранное в адресе: страница избранного собирается на
  // сервере, и список ей приходит отсюда. Так подборка заодно становится
  // ссылкой, которой можно поделиться.
  const [ids, setIds] = useState<string[]>([]);

  useEffect(() => {
    const read = () => setIds(readFavorites());
    read();
    return onFavoritesChange(read);
  }, []);

  if (ids.length === 0) return null;

  return (
    <Link href={`/${lang}/favorites?ids=${ids.join(',')}`} className="nav-link fav-nav">
      {d.favNav}
      <span className="fav-count">{ids.length}</span>
    </Link>
  );
}
