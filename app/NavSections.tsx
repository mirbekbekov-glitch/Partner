'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { FavNav } from './FavNav';
import { t, type Lang } from '@/lib/i18n';

/**
 * Разделы шапки: три похода каталога, карта, агенты, избранное.
 *
 * «Купить», «Снять» и «Посуточно» ведут в чистый каталог, без прежнего
 * отбора: это вход в раздел, а не переключатель. Переключатель, который
 * отбор сохраняет, — вкладки на пульте поиска, и он остаётся там.
 *
 * На узком экране этих трёх нет: строка из шести слов не помещается, а
 * те же вкладки стоят в пульте на той же странице.
 *
 * Клиентский компонент ради одного: выбранный раздел читается из адреса.
 */
export function NavSections({ lang }: { lang: Lang }) {
  const d = t(lang);
  const path = usePathname();
  const deal = useSearchParams().get('deal');
  const home = path === `/${lang}`;

  const link = (href: string, label: string, on: boolean, extra = '') => (
    <Link href={href} className={`nav-link${extra}`} aria-current={on ? 'page' : undefined}>
      {label}
    </Link>
  );

  return (
    <nav className="nav-sections">
      {link(`/${lang}`, d.tabBuy, home && deal !== 'rent' && deal !== 'daily', ' nav-deal')}
      {link(`/${lang}?deal=rent`, d.tabRent, home && deal === 'rent', ' nav-deal')}
      {link(`/${lang}?deal=daily`, d.tabDaily, home && deal === 'daily', ' nav-deal')}
      {/* Карта — не «ещё один раздел», а второй способ смотреть тот же
          каталог, поэтому стоит сразу за ним. */}
      {link(`/${lang}/map`, d.mapNav, path === `/${lang}/map`)}
      {link(`/${lang}/agents`, d.agentsNav, path.startsWith(`/${lang}/agents`))}
      {/* Появляется с первым сердечком и показывает счёт: пустой раздел
          в шапке — приглашение в пустую комнату. */}
      <FavNav lang={lang} />
    </nav>
  );
}
