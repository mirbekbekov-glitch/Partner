'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import { comeBack, lastBoard } from '../../funnels/board-place';

/**
 * Крестик карточки: обратно на доску, с которой её открыли.
 *
 * Не «назад» браузера: после правки назад — это форма, а не доска. Карточку
 * открыли не с доски — ведёт на воронку её сделки.
 */
export function CloseCard({ fallback }: { fallback: string }) {
  const [href, setHref] = useState(fallback);
  useEffect(() => { setHref(lastBoard() ?? fallback); }, [fallback]);

  return (
    <Link href={href} className="req-close" onClick={comeBack}
      aria-label="Закрыть карточку и вернуться в воронку" title="Вернуться в воронку">
      <X size={22} aria-hidden />
    </Link>
  );
}
