'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { FavNav } from './FavNav';
import { t, type Lang } from '@/lib/i18n';
import { estimateText } from '@/lib/estimate-text';

/**
 * Разделы шапки: три похода каталога, карта, агенты, избранное.
 *
 * «Купить», «Снять» и «Посуточно» ведут в чистый каталог, без прежнего
 * отбора: это вход в раздел, а не переключатель. Переключатель, который
 * отбор сохраняет, — вкладки на пульте поиска, и он остаётся там.
 *
 * Поэтому там, где пульт есть, — на главной и на карте — этих трёх в
 * шапке нет: одни и те же слова стояли бы на экране дважды. На странице
 * объекта, у агентов и в избранном пульта нет, и вход в раздел нужен.
 *
 * На узком экране их нет нигде: строка из шести слов не помещается.
 *
 * Клиентский компонент ради одного: выбранный раздел читается из адреса.
 */
export function NavSections({ lang }: { lang: Lang }) {
  const d = t(lang);
  const path = usePathname();
  const hasConsole = path === `/${lang}` || path === `/${lang}/map`;

  const link = (href: string, label: string, on: boolean, extra = '') => (
    <Link href={href} className={`nav-link${extra}`} aria-current={on ? 'page' : undefined}>
      {label}
    </Link>
  );

  return (
    <nav className="nav-sections">
      {hasConsole ? null : (
        <>
          {link(`/${lang}`, d.tabBuy, false, ' nav-deal')}
          {link(`/${lang}?deal=rent`, d.tabRent, false, ' nav-deal')}
          {link(`/${lang}?deal=daily`, d.tabDaily, false, ' nav-deal')}
        </>
      )}
      {/* Карта — не «ещё один раздел», а второй способ смотреть тот же
          каталог, поэтому стоит сразу за ним. */}
      {link(`/${lang}/map`, d.mapNav, path === `/${lang}/map`)}
      {link(`/${lang}/agents`, d.agentsNav, path.startsWith(`/${lang}/agents`))}
      {link(`/${lang}/ocenka`, estimateText(lang).nav, path === `/${lang}/ocenka`)}
      {/* Появляется с первым сердечком и показывает счёт: пустой раздел
          в шапке — приглашение в пустую комнату. */}
      <FavNav lang={lang} />
    </nav>
  );
}
