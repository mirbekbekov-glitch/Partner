'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { ExternalLink, PanelLeftOpen, Store, User } from 'lucide-react';
import mark from '../../public/liberterra.png';
import markDark from '../../public/liberterra-dark.png';
import type { NavBadges, NavGroup } from './CabinetSidebar';

/** Сколько курсор должен постоять на разделе, прежде чем меню сменится. */
const HOVER_MS = 110;

/**
 * ПОЛОСА РАЗДЕЛОВ — меню кабинета на широком экране.
 *
 * Крупный значок своего цвета, под ним подпись, на нём число того, что
 * ждёт. Пункты раздела открываются карточкой рядом со значком и не
 * закрывают страницу целиком.
 *
 * ОТКРЫВАЕТСЯ И НАВЕДЕНИЕМ, И НАЖАТИЕМ. Наведение — только мышью: палец
 * на планшете шлёт то же событие вместе с нажатием, и карточка
 * открывалась бы и тут же закрывалась. Нажатие мышью открытое не
 * закрывает: курсор уже навёл, и щелчок «чтобы открыть» захлопывал бы то,
 * что человек только что увидел.
 *
 * ЗАДЕРЖКА — ради движения наискосок. От значка к нижнему пункту карточки
 * курсор проходит по соседнему значку, и без задержки карточка менялась
 * бы под рукой.
 */
export function NavRail({ groups, badges, fullName, isActive, pathname, hidden, onPin, footer }: {
  groups: readonly NavGroup[];
  badges: NavBadges;
  fullName: string | null;
  isActive: (href: string, exact?: boolean) => boolean;
  pathname: string;
  /** Меню закреплено списком — полоса не нужна. */
  hidden: boolean;
  onPin: () => void;
  footer: React.ReactNode;
}) {
  const [fly, setFly] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const byMouse = useRef(false);

  const later = (next: string | null) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setFly(next), HOVER_MS);
  };
  const stay = () => { if (timer.current) clearTimeout(timer.current); };
  useEffect(() => stay, []);
  useEffect(() => { stay(); setFly(null); }, [pathname]);

  useEffect(() => {
    if (!fly) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setFly(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Фокус внутри карточки вернём на значок: иначе он пропадёт вместе
      // с карточкой, и Tab начнёт страницу сначала.
      const tile = root.current?.querySelector<HTMLElement>(`[data-key="${fly}"] > button`);
      if (tile?.parentElement?.contains(document.activeElement)) tile.focus();
      setFly(null);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [fly]);

  /** Раздел с карточкой: значок-кнопка и всё, что открывается рядом. */
  const tile = (key: string, o: {
    label: string; title: string; hue: string; here: boolean; face: React.ReactNode;
    badge?: { n: number; say: string }; up?: boolean; body: React.ReactNode;
  }) => {
    const open = fly === key;
    return (
      <div key={key} className="rail-item" data-key={key} data-hue={o.hue}
           data-here={o.here ? 'true' : 'false'} data-up={o.up ? 'true' : undefined}
           onPointerEnter={(e) => { if (e.pointerType === 'mouse') later(key); }}
           onPointerLeave={(e) => { if (e.pointerType === 'mouse') later(null); }}
           onBlur={(e) => {
             if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) {
               setFly((was) => (was === key ? null : was));
             }
           }}>
        <button type="button" className="rail-tile" aria-expanded={open}
                aria-label={o.badge?.n ? `${o.title}: ${o.badge.say}` : o.title}
                onPointerDown={(e) => { byMouse.current = e.pointerType === 'mouse'; }}
                onClick={() => {
                  stay();
                  setFly(byMouse.current || !open ? key : null);
                  byMouse.current = false;
                }}>
          <span className="nav-mark">
            {o.face}
            {o.badge?.n ? <span className="nav-badge" data-late={o.title === 'Работа' || undefined}>{o.badge.n > 99 ? '99+' : o.badge.n}</span> : null}
          </span>
          <span className="rail-name">{o.label}</span>
        </button>
        {open ? (
          <div className="rail-fly">
            <div className="rail-card">
              <p className="rail-title">{o.title}</p>
              {o.badge?.n ? <p className="rail-say" data-late={o.title === 'Работа' || undefined}>{o.badge.say}</p> : null}
              {o.body}
            </div>
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <aside className="crm-rail" ref={root} data-off={hidden ? 'true' : 'false'}>
      {/* Логотип — такой же плиткой, как разделы под ним: знак на подложке и
          подпись. Без них он висел над меню отдельной деталью. */}
      <div className="rail-head" data-hue="rose">
        <Link className="rail-tile" href="/cabinet" aria-label="Liberterra CRM, дашборд">
          <span className="nav-mark">
            <span className="brand rail-logo">
              <Image src={mark} alt="" className="on-light" priority />
              <Image src={markDark} alt="" className="on-dark" priority />
            </span>
          </span>
          <span className="rail-name">Liberterra</span>
        </Link>
      </div>

      <nav className="rail-nav" aria-label="Разделы кабинета">
        {groups.map((g, n) => {
          if (!g.title) {
            const [home] = g.items;
            return (
              <div key="top" className="rail-item" data-hue={g.hue}
                   data-here={isActive(home.href, home.exact) ? 'true' : 'false'}>
                <Link className="rail-tile" href={home.href} title={home.hint}
                      aria-current={isActive(home.href, home.exact) ? 'page' : undefined}>
                  <span className="nav-mark"><g.icon size={26} aria-hidden="true" /></span>
                  <span className="rail-name">{g.short}</span>
                </Link>
              </div>
            );
          }
          return tile(g.title, {
            label: g.short, title: g.title, hue: g.hue, badge: badges[g.title],
            here: g.items.some((i) => isActive(i.href, i.exact)),
            face: <g.icon size={26} aria-hidden="true" />,
            // Нижним разделам карточке вниз не хватает места.
            up: n >= 4,
            body: g.items.map((i) => (
              <Link key={i.href} className="rail-link" href={i.href}
                    onClick={() => setFly(null)}
                    aria-current={isActive(i.href, i.exact) ? 'page' : undefined}>
                <span className="nav-mark"><i.icon size={20} aria-hidden="true" /></span>
                <span>
                  <b>{i.label}</b>
                  <small>{i.hint}</small>
                </span>
              </Link>
            )),
          });
        })}
      </nav>

      <div className="rail-foot">
        <div className="rail-item" data-hue="steel" data-here="false">
          <a className="rail-tile" href="/" target="_blank" rel="noopener"
             title="Сайт глазами клиента, в новой вкладке">
            <span className="nav-mark"><Store size={24} aria-hidden="true" /></span>
            <span className="rail-name">Каталог <ExternalLink size={12} aria-hidden="true" /></span>
          </a>
        </div>
        {tile('me', {
          label: (fullName ?? 'Профиль').split(/\s+/)[0], title: fullName ?? 'Профиль',
          hue: 'steel', here: isActive('/cabinet/profile'), up: true,
          face: <span className="rail-ava" aria-hidden="true">{(fullName ?? '?')[0].toUpperCase()}</span>,
          body: (
            <>
              <Link className="rail-link" href="/cabinet/profile" onClick={() => setFly(null)}
                    aria-current={isActive('/cabinet/profile') ? 'page' : undefined}>
                <span className="nav-mark"><User size={20} aria-hidden="true" /></span>
                <span><b>Мой профиль</b><small>Имя, телефон, фото и агентство</small></span>
              </Link>
              <button type="button" className="rail-link" onClick={() => { setFly(null); onPin(); }}>
                <span className="nav-mark"><PanelLeftOpen size={20} aria-hidden="true" /></span>
                <span><b>Меню списком</b><small>Все пункты на виду, отдельной колонкой</small></span>
              </button>
              {footer}
            </>
          ),
        })}
      </div>
    </aside>
  );
}
