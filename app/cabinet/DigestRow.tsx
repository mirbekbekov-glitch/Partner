import type { ReactNode } from 'react';
import Link from 'next/link';
import { MANY_FINDS } from '@/lib/track-finds';
import {
  Building2, FileText, Handshake, Search, StickyNote, UserRound, type LucideIcon,
} from 'lucide-react';

/* К чему относится запись: свой значок и цвет. Те же цвета у плиток
   «Работа»: объект синий, потребность фиолетовая. По роду записи красить
   нельзя: заметки идут подряд, и столбец снова стал бы одноцветным.
   Адреса нет у контакта, подбора и мандата — ссылкой они не открываются
   и на странице задач. */
const LOOK: Record<string, { icon: LucideIcon; hue: string; path?: string }> = {
  object: { icon: Building2, hue: 'blue', path: 'objects' },
  requirement: { icon: Search, hue: 'violet', path: 'requirements' },
  deal: { icon: Handshake, hue: 'green', path: 'deals' },
  contact: { icon: UserRound, hue: 'amber' },
  match: { icon: Search, hue: 'cyan' },
  mandate: { icon: FileText, hue: 'cyan' },
};

/** Строка правой колонки дашборда: задача или последнее действие. */
export function DigestRow({ type, id, title, body, children }: {
  type: string; id: string; title: string | null; body: string | null;
  /** Род записи и срок. */
  children: ReactNode;
}) {
  const { icon: Icon, hue, path } = LOOK[type] ?? { icon: StickyNote, hue: 'steel' };
  return (
    <li className="digest-row" data-hue={hue}>
      <span className="nav-mark"><Icon size={18} aria-hidden /></span>
      <div>
        <div className="digest-main">
          {title && path
            ? <Link href={title === MANY_FINDS ? '/cabinet/activities' : `/cabinet/${path}/${id}`}>{title}</Link>
            : <span>{title ?? 'запись'}</span>}
          {body ? <span className="key"> — {body}</span> : null}
        </div>
        <div className="digest-say">{children}</div>
      </div>
    </li>
  );
}
