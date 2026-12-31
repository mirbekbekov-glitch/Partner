'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, ExternalLink, Link2, Printer, X } from 'lucide-react';
import { comeBack, lastBoard } from './funnels/board-place';
import { useToast } from './Toaster';

/**
 * Кнопки сбоку карточки, как в Битриксе: закрыть, взять ссылку, открыть
 * рядом, напечатать. Едут вместе с прокруткой: карточка длинная, и крестик
 * в шапке после третьего экрана искали заново.
 *
 * Закрыть — это не «назад» браузера: после правки назад — форма, а не
 * доска. Ведём на доску, с которой открыли; не с доски — на `back`.
 * `board={false}` — у карточек, которых на досках нет.
 */
export function CardRail({ back, path, board = true }: {
  back: string; path: string; board?: boolean;
}) {
  const [href, setHref] = useState(back);
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);
  useEffect(() => { setHref((board && lastBoard()) || back); }, [back, board]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.origin + path);
      setCopied(true);
      showToast('Ссылка на карточку скопирована.', 'success');
    } catch {
      showToast('Браузер не дал скопировать. Возьмите ссылку из адресной строки.', 'error');
    }
  }

  return (
    <nav className="card-rail" aria-label="Действия с карточкой">
      <div>
        <Link href={href} className="card-rail-x" onClick={comeBack}
              aria-label="Закрыть карточку" title="Закрыть карточку">
          <X size={24} aria-hidden />
        </Link>
        <button type="button" onClick={copy} data-copied={copied || undefined}
                aria-label="Скопировать ссылку" title="Скопировать ссылку">
          {copied ? <Check size={22} aria-hidden /> : <Link2 size={20} aria-hidden />}
        </button>
        <a href={path} target="_blank" rel="noopener" className="card-rail-go"
           aria-label="Открыть в новой вкладке" title="Открыть в новой вкладке">
          <ExternalLink size={20} aria-hidden />
        </a>
        <button type="button" onClick={() => window.print()}
                aria-label="Напечатать карточку" title="Напечатать">
          <Printer size={20} aria-hidden />
        </button>
      </div>
    </nav>
  );
}
