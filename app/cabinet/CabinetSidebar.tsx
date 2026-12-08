'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Activity,
  AtSign,
  Building2,
  Calculator,
  CalendarCheck,
  CheckCircle2,
  Database,
  ExternalLink,
  FileCheck2,
  FileText,
  Handshake,
  Image as ImageIcon,
  Inbox,
  KanbanSquare,
  LayoutDashboard,
  Menu,
  MessageCircleQuestion,
  PhoneCall,
  Search,
  Send,
  Store,
  Target,
  User,
  UserCog,
  Users,
  X,
} from 'lucide-react';

/**
 * Боковое меню кабинета.
 *
 * Клиентский компонент, потому что подсветка активного пункта читает путь,
 * а мобильное меню хранит «открыто/закрыто». Значки объявлены здесь же:
 * через границу RSC из серверного layout компонент-функцию не передать.
 * Выход приходит готовым элементом через `footer` — серверное действие
 * остаётся на сервере.
 */
/**
 * Меню сгруппировано, а не сложено в столбик из двенадцати строк.
 *
 * Плоский список не говорил, что к чему относится: «Потребности» лежали
 * между «Завершёнными» и «Сделками», и выходило, будто всё это про сделки.
 * Половина правды в этом была — завершённые объекты и закрытые сделки
 * действительно звучали одинаково, — но потребность сделке не подчинена:
 * это другая сторона рынка, и до сделки доживает меньшинство.
 *
 * Группы отвечают на разные вопросы. ВОРОНКА — «что у нас есть и куда оно
 * движется», в порядке самого движения: объект и потребность сходятся в
 * подборе, подбор превращается в сделку. ВХОДЯЩЕЕ — «кто к нам пришёл»,
 * снаружи и без нашего участия. РАБОТА — «что делать руками».
 * ИНСТРУМЕНТЫ — то, что отвечает на вопрос, а не хранит записи: кому
 * звонить, сколько это стоит, сколько у нас чего.
 *
 * hint — не украшение: два раздела назывались «Заявки» (в меню «По
 * объектам» вёл на страницу с заголовком «Заявки»), и по названию их было
 * не различить. Подсказка говорит, чем именно они отличаются.
 */
const GROUPS = [
  {
    title: null,
    items: [
      { href: '/cabinet', label: 'Кабинет', icon: LayoutDashboard, exact: true,
        hint: 'Сводка дня: что просрочено, что пришло, что сделано' },
    ],
  },
  {
    title: 'Воронка',
    items: [
      { href: '/cabinet/objects', label: 'Объекты', icon: Building2,
        hint: 'Что продаём и сдаём. Архив скрыт, достаётся фильтром' },
      { href: '/cabinet/requirements', label: 'Потребности', icon: Target,
        hint: 'Что ищут клиенты — вторая сторона рынка' },
      { href: '/cabinet/funnels', label: 'Воронки', icon: KanbanSquare,
        hint: 'Доска спроса по этапам: новая, квалификация, показы' },
      { href: '/cabinet/pick', label: 'Подбор', icon: Search,
        hint: 'Свести объект с потребностью. Отсюда рождается сделка' },
      { href: '/cabinet/deals', label: 'Сделки', icon: Handshake,
        hint: 'Доска по этапам: аванс, документы, подписание, расчёт' },
      { href: '/cabinet/closed', label: 'Завершённые', icon: CheckCircle2,
        hint: 'Объекты, по которым сделка закончилась: продано или сдано' },
    ],
  },
  {
    title: 'Входящее',
    items: [
      { href: '/cabinet/leads', label: 'По объектам', icon: Activity,
        hint: 'Обращения с карточки конкретного объявления на сайте' },
      { href: '/cabinet/requests', label: 'Заявки клиентов', icon: Inbox,
        hint: 'Обращения с общей формы «что вы ищете», без привязки к объекту' },
    ],
  },
  {
    title: 'Работа',
    items: [
      { href: '/cabinet/activities', label: 'Задачи', icon: CalendarCheck,
        hint: 'Звонки и показы. Висят на объекте, потребности или сделке' },
      { href: '/cabinet/contacts', label: 'Контакты', icon: Users,
        hint: 'Люди: клиенты, собственники, партнёры' },
      { href: '/cabinet/contract', label: 'Договор', icon: FileCheck2,
        hint: 'Проверка договора до подписания: каких пунктов в нём нет' },
    ],
  },
  {
    title: 'Инструменты',
    items: [
      { href: '/cabinet/owners', label: 'Собственники', icon: PhoneCall,
        hint: 'Кому из хозяев есть смысл звонить: висит давно и дешевеет' },
      { href: '/cabinet/assistant', label: 'Оценка', icon: Calculator,
        hint: 'Цена по сопоставимым объявлениям' },
      { href: '/cabinet/ask', label: 'Вопрос по базе', icon: MessageCircleQuestion,
        hint: 'Спросить словами — ответ считается запросами кабинета' },
    ],
  },
] as const;

export function CabinetSidebar({
  fullName,
  isAdmin,
  footer,
}: {
  fullName: string | null;
  isAdmin: boolean;
  footer: React.ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const burgerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  // Перешли на другую страницу — меню на узком экране закрывается.
  useEffect(() => setOpen(false), [pathname]);

  // Пока меню открыто: Escape закрывает, фон под ним не прокручивается,
  // а при расширении окна до десктопного меню закрывается само — иначе
  // блокировка прокрутки осталась бы без видимой причины.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const wide = window.matchMedia('(min-width: 901px)');
    const onWide = () => wide.matches && setOpen(false);
    window.addEventListener('keydown', onKey);
    wide.addEventListener('change', onWide);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      wide.removeEventListener('change', onWide);
      document.body.style.overflow = prev;
    };
  }, [open]);

  // Фокус уходит в меню при открытии и возвращается на кнопку при закрытии.
  useEffect(() => {
    if (open) closeRef.current?.focus();
    else if (wasOpen.current) burgerRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(href + '/');

  const link = (
    href: string,
    label: string,
    Icon: typeof FileText,
    exact?: boolean,
    hint?: string,
  ) => (
    <Link
      key={href}
      href={href}
      className="crm-link"
      title={hint}
      aria-current={isActive(href, exact) ? 'page' : undefined}
    >
      <Icon size={18} aria-hidden="true" />
      <span>{label}</span>
    </Link>
  );

  return (
    <>
      <div className="crm-mobilebar">
        <button
          ref={burgerRef}
          type="button"
          className="crm-burger"
          aria-label="Открыть меню"
          aria-expanded={open}
          aria-controls="crm-sidebar"
          onClick={() => setOpen(true)}
        >
          <Menu size={20} aria-hidden="true" />
        </button>
        <span className="crm-mobilebar-title">Кабинет</span>
      </div>

      {open ? <div className="crm-backdrop" onClick={() => setOpen(false)} /> : null}

      <aside id="crm-sidebar" className="crm-sidebar" data-open={open ? 'true' : 'false'}>
        <div className="crm-side-head">
          <span className="crm-side-title">Liberterra CRM</span>
          <button
            ref={closeRef}
            type="button"
            className="crm-close"
            aria-label="Закрыть меню"
            onClick={() => setOpen(false)}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <nav className="crm-nav" aria-label="Разделы кабинета">
          {GROUPS.map((g) => (
            <div key={g.title ?? 'top'} className="crm-nav-group">
              {g.title ? <span className="crm-nav-sep">{g.title}</span> : null}
              {g.items.map((i) =>
                link(i.href, i.label, i.icon, 'exact' in i ? i.exact : false, i.hint),
              )}
            </div>
          ))}
          {isAdmin ? (
            <>
              <span className="crm-nav-sep">Администратор</span>
              {link('/cabinet/admin/agents', 'Агенты', UserCog, false,
                'Кто работает: доступ, роли, показатели')}
              {link('/cabinet/admin/photos', 'Миниатюры', ImageIcon, false,
                'Пересборка превью фотографий')}
              {link('/cabinet/admin/telegram', 'Telegram', Send, false,
                'Связь с группой: проверка и сообщение')}
              {link('/cabinet/admin/threads', 'Threads', AtSign, false,
                'Публикации объектов в Threads')}
              {link('/cabinet/admin/calls', 'Звонки', PhoneCall, false,
                'Почему разговор появляется не сразу')}
              {link('/cabinet/admin/bitrix', 'Битрикс24', Database, false,
                'Что осталось в ленте сделок старой CRM')}
              {link('/cabinet/admin/health', 'Состояние', Activity, false,
                'Здоровье системы: база, хранилище, очереди')}
            </>
          ) : null}
        </nav>

        <div className="crm-side-foot">
          {/* Публичный каталог. Обычная <a>, а не Link: переход в новую
              вкладку, чтобы открытый кабинет не терялся, когда агент ушёл
              смотреть витрину глазами клиента. Адрес корневой — язык
              подставит редирект. */}
          <a href="/" className="crm-link" target="_blank" rel="noopener">
            <Store size={18} aria-hidden="true" />
            <span>Каталог</span>
            <ExternalLink size={14} aria-hidden="true" className="crm-link-out" />
          </a>
          <Link
            href="/cabinet/profile"
            className="crm-link"
            aria-current={isActive('/cabinet/profile') ? 'page' : undefined}
          >
            <User size={18} aria-hidden="true" />
            <span className="crm-me">{fullName ?? 'Профиль'}</span>
            {isAdmin ? <span className="tag">админ</span> : null}
          </Link>
          {footer}
        </div>
      </aside>
    </>
  );
}
