'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Photo } from './Photo';

export type HeroShot = {
  id: string; href: string; src: string; thumb: string;
  price: string; per: string | null; place: string; ok: string;
};

/**
 * Снимок первого экрана и рядом ещё несколько на выбор.
 *
 * Сам не листается: картинка, которая меняется под рукой, уводит нажатие
 * на другой объект. Листает человек, миниатюрами под снимком. На телефоне
 * их нет: там снимок в ладонь, а каталог начинается сразу под ним.
 */
export function HeroShow({ shots, fallback }: {
  shots: HeroShot[]; fallback: React.ReactNode;
}) {
  const [at, setAt] = useState(0);
  const s = shots[at] ?? shots[0];
  if (!s) return <div className="hero-pic">{fallback}</div>;

  return (
    <div className="hero-show">
      <div className="hero-pic">
        <Photo key={s.src} src={s.src} fallback={fallback} eager />
        <Link className="hero-obj" href={s.href}>
          <b className="num">{s.price}{s.per ? <small>{s.per}</small> : null}</b>
          <span>{s.place}</span>
          <span className="hero-ok">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M3 8.5l3.2 3.2L13 4.8" stroke="currentColor" strokeWidth="2"
                    strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {s.ok}
          </span>
        </Link>
      </div>
      {shots.length > 1 ? (
        <div className="hero-thumbs">
          {shots.map((x, i) => (
            <button key={x.id} type="button" aria-pressed={i === at}
                    aria-label={`${x.place}, ${x.price}`} onClick={() => setAt(i)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={x.thumb} alt="" width={160} height={106} decoding="async" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
