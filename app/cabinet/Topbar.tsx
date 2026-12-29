'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Building2, ChevronDown, Handshake, KeyRound, ListChecks, Plus, Target, User } from 'lucide-react';
import { TIME_ZONE } from '@/lib/when';
import { openShowing } from './ShowingDialog';

/* Что создаётся из шапки. Клавиша — подсказка для тех, кто работает с
   клавиатуры: меню открыто, буква открывает пункт. Порядок — по частоте:
   объект и потребность заводят каждый день, сделку — реже всех. */
const ITEMS = [
  // Без адреса: открывает окно поверх страницы, уходить с неё незачем.
  { href: null, label: 'Показ', key: 'P', icon: KeyRound },
  { href: '/cabinet/objects/new', label: 'Объект', key: 'O', icon: Building2 },
  { href: '/cabinet/requirements/new', label: 'Потребность', key: 'D', icon: Target },
  { href: '/cabinet/contacts/new', label: 'Контакт', key: 'K', icon: User },
  { href: '/cabinet/activities', label: 'Задача', key: 'T', icon: ListChecks },
  { href: '/cabinet/pick', label: 'Сделка из подбора', key: 'S', icon: Handshake },
] as const;

/* Русская раскладка: та же клавиша, другая буква. Без этого подсказка «O»
   не срабатывала бы у половины агентов. */
const RU: Record<string, string> = { з: 'P', щ: 'O', в: 'D', л: 'K', е: 'T', ы: 'S' };

const fmt = new Intl.DateTimeFormat('ru-RU', {
  timeZone: TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long',
  hour: '2-digit', minute: '2-digit',
});

/**
 * Верхняя полоса кабинета: сегодняшняя дата и кнопка «Создать».
 *
 * Дата считается в браузере после загрузки, а не на сервере: время,
 * отрисованное сервером, расходилось бы с часами клиента на минуту и
 * давало бы ошибку сверки разметки. До загрузки место под дату пустое.
 * Часовой пояс — Бишкек, как во всём кабинете, а не пояс браузера.
 */
export function Topbar() {
  const [now, setNow] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    const tick = () => setNow(fmt.format(new Date()));
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); return; }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = RU[e.key.toLowerCase()] ?? e.key.toUpperCase();
      const item = ITEMS.find((i) => i.key === k);
      if (item) { e.preventDefault(); setOpen(false); if (item.href) router.push(item.href); else openShowing(); }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, router]);

  return (
    <div className="crm-topbar">
      <span className="crm-topbar-date" suppressHydrationWarning>{now ?? ' '}</span>
      <div className="crm-create" ref={box}>
        <button type="button" className="crm-create-btn" aria-haspopup="menu"
          aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <Plus size={16} aria-hidden /> Создать <ChevronDown size={14} aria-hidden />
        </button>
        {open ? (
          <div className="crm-create-menu" role="menu">
            {ITEMS.map(({ href, label, key, icon: Icon }) => (href === null ? (
              <button key={key} type="button" role="menuitem" onClick={() => { setOpen(false); openShowing(); }}>
                <Icon size={16} aria-hidden />
                <span>{label}</span>
                <kbd>{key}</kbd>
              </button>
            ) : (
              <Link key={href} href={href} role="menuitem" onClick={() => setOpen(false)}>
                <Icon size={16} aria-hidden />
                <span>{label}</span>
                <kbd>{key}</kbd>
              </Link>
            )))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
