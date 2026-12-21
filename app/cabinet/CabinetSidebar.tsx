'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Image from 'next/image';
import logo from '../../public/liberterra.png';
import logoDark from '../../public/liberterra-dark.png';
import { sectionShown } from '@/lib/nav-open';
import {
  Activity,
  AtSign,
  Building2,
  ChevronRight,
  Calculator,
  CalendarCheck,
  CheckCircle2,
  Database,
  ExternalLink,
  FileCheck2,
  FileText,
  Image as ImageIcon,
  Inbox,
  KanbanSquare,
  KeyRound,
  LayoutDashboard,
  Menu,
  MoreHorizontal,
  Pin,
  PinOff,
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
 * icon у раздела нужен свёрнутому меню: когда от него остаётся полоса
 * значков, раздел показан одним своим значком, а не шестью значками
 * пунктов — двадцать три значка подряд никто не различит.
 *
 * hint — не украшение: два раздела назывались «Заявки» (в меню «По
 * объектам» вёл на страницу с заголовком «Заявки»), и по названию их было
 * не различить. Подсказка говорит, чем именно они отличаются.
 */
const GROUPS = [
  {
    title: null,
    icon: null,
    items: [
      { href: '/cabinet', label: 'Дашборд', icon: LayoutDashboard, exact: true,
        hint: 'Комиссия, план, заявки и то, что требует внимания' },
    ],
  },
  {
    title: 'Воронка',
    icon: KanbanSquare,
    items: [
      // ПОРЯДОК — ПО ХОДУ ДНЯ, а не по строению данных. Агент начинает
      // с воронок: там новые звонки и доска спроса, то есть то, что
      // пришло без него. Объекты и потребности — справочники, в них
      // заходят, когда работа уже нашлась.
      //
      // «Сделок» в меню нет. Сделка как отдельная сущность у агентства
      // не прижилась: заведено ноль при 274 закрытых заявках, потому
      // что завести её можно только из подбора, а подборами почти не
      // пользуются. Работа живёт в воронке, исход и комиссия — там же.
      // Сами сделки никуда не делись и открываются по ссылке; пункт
      // меню, ведущий в пустой раздел, — это обещание работы, которой
      // там нет.
      { href: '/cabinet/funnels', label: 'Воронки', icon: KanbanSquare,
        hint: 'Доска спроса по этапам: новая, квалификация, показы' },
      { href: '/cabinet/objects', label: 'Объекты', icon: Building2,
        hint: 'Что продаём и сдаём. Архив скрыт, достаётся фильтром' },
      { href: '/cabinet/requirements', label: 'Потребности', icon: Target,
        hint: 'Что ищут клиенты — вторая сторона рынка' },
      { href: '/cabinet/offers', label: 'Предложения', icon: KeyRound,
        hint: 'Что предлагали собственники и чем кончилось' },
      { href: '/cabinet/pick', label: 'Подбор', icon: Search,
        hint: 'Свести объект с потребностью. Отсюда рождается сделка' },
      { href: '/cabinet/closed', label: 'Завершённые', icon: CheckCircle2,
        hint: 'Объекты, по которым сделка закончилась: продано или сдано' },
    ],
  },
  {
    title: 'Входящее',
    icon: Inbox,
    items: [
      { href: '/cabinet/leads', label: 'По объектам', icon: Activity,
        hint: 'Обращения с карточки конкретного объявления на сайте' },
      { href: '/cabinet/requests', label: 'Заявки клиентов', icon: Inbox,
        hint: 'Обращения с общей формы «что вы ищете», без привязки к объекту' },
    ],
  },
  {
    title: 'Работа',
    icon: CalendarCheck,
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
    icon: Calculator,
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

/**
 * Раздел администратора — такая же группа, как остальные.
 *
 * Раньше он рисовался отдельной веткой прямо в разметке: заголовок и
 * семь ссылок подряд. Пока группы были просто подписями, разницы не
 * было; теперь группы сворачиваются, и отдельная ветка означала бы, что
 * самый длинный раздел — единственный, который свернуть нельзя.
 */
const ADMIN_GROUP = {
  title: 'Администратор',
  icon: UserCog,
  items: [
    { href: '/cabinet/admin/agents', label: 'Агенты', icon: UserCog,
      hint: 'Кто работает: доступ, роли, показатели' },
    { href: '/cabinet/admin/photos', label: 'Миниатюры', icon: ImageIcon,
      hint: 'Пересборка превью фотографий' },
    { href: '/cabinet/admin/telegram', label: 'Telegram', icon: Send,
      hint: 'Связь с группой: проверка и сообщение' },
    { href: '/cabinet/admin/threads', label: 'Threads', icon: AtSign,
      hint: 'Публикации объектов в Threads' },
    { href: '/cabinet/admin/calls', label: 'Звонки', icon: PhoneCall,
      hint: 'Почему разговор появляется не сразу' },
    { href: '/cabinet/admin/bitrix', label: 'Битрикс24', icon: Database,
      hint: 'Что осталось в ленте сделок старой CRM' },
    { href: '/cabinet/admin/health', label: 'Состояние', icon: Activity,
      hint: 'Здоровье системы: база, хранилище, очереди' },
  ],
} as const;

/** Где человек хранит, какие разделы держит открытыми. */
const OPEN_KEY = 'crm-nav-open';
/** И закрепил ли он меню раскрытым. */
const PIN_KEY = 'crm-nav-pinned';
/** Уже этого меню считается свёрнутым до полосы значков. */
const RAIL_MAX = 120;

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

  const groups = isAdmin ? [...GROUPS, ADMIN_GROUP] : GROUPS;

  /* Какой раздел открыт.
   *
   * Разделов шесть, пунктов в них двадцать три — столбик не помещался на
   * экран и прокручивался отдельно от страницы. Свёрнутые разделы
   * возвращают меню к обозримому: видно, из чего состоит кабинет, а
   * подробности раскрываются по нажатию.
   *
   * Пусто означает «ещё не решал»: тогда открыт раздел той страницы, на
   * которой человек стоит. Как только он нажал на заголовок сам, решает
   * он, и выбор переживает перезагрузку. */
  const [opened, setOpened] = useState<Record<string, boolean> | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(OPEN_KEY);
      setOpened(saved ? (JSON.parse(saved) as Record<string, boolean>) : {});
    } catch {
      // Хранилище бывает закрыто настройками браузера. Это не повод
      // ломать меню: тогда разделы просто не запоминаются.
      setOpened({});
    }
  }, []);

  /* МЕНЮ — ПОЛОСА ЗНАЧКОВ, раскрывается наведением или фокусом.
   *
   * Широкое меню забирало 264 px у каждой страницы кабинета, а нужно оно
   * секунду — выбрать раздел. Теперь на широком экране от него остаётся
   * полоса значков; полное меню выезжает ПОВЕРХ страницы, когда на
   * полосу навели курсор или зашли клавишей Tab, и страница под ним не
   * сдвигается. Само раскрытие — чистый CSS (:hover и :focus-within),
   * состояния тут нет; см. cabinet.css, «Полоса значков».
   *
   * Закрепить — вернуть как было: меню стоит раскрытым и занимает свою
   * колонку. Выбор запоминается. На телефоне всё по-прежнему: меню там
   * выезжает по кнопке, и закреплять нечего. */
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    try { setPinned(window.localStorage.getItem(PIN_KEY) === '1'); } catch { /* см. ниже */ }
  }, []);
  const togglePin = () => {
    setPinned((was) => {
      try { window.localStorage.setItem(PIN_KEY, was ? '0' : '1'); } catch { /* см. ниже */ }
      return !was;
    });
  };
  const asideRef = useRef<HTMLElement>(null);
  /** Было ли меню полосой в момент нажатия — см. onGroupClick. */
  const wasRail = useRef(false);
  const noteRail = () => {
    wasRail.current = (asideRef.current?.offsetWidth ?? 999) < RAIL_MAX;
  };

  const toggle = (title: string) => {
    setOpened((was) => {
      const next = { ...(was ?? {}), [title]: !(was ?? {})[title] };
      try { window.localStorage.setItem(OPEN_KEY, JSON.stringify(next)); } catch { /* см. выше */ }
      return next;
    });
  };

  /* Нажатие на значок раздела в свёрнутой полосе РАСКРЫВАЕТ раздел, а
   * не переключает его. Пальцем на планшете наведения нет: первое
   * касание и раскрывает меню (фокусом), и попадает по кнопке. Если бы
   * оно переключало, раздел текущей страницы — открытый по умолчанию —
   * захлопывался бы в тот же миг, когда меню выехало. */
  const onGroupClick = (title: string, shown: boolean) => {
    const rail = wasRail.current;
    wasRail.current = false;
    if (rail) { if (!shown) toggle(title); return; }
    toggle(title);
  };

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

      {/* НИЖНИЕ ВКЛАДКИ на телефоне: четыре раздела, ради которых кабинет
          открывают с улицы, и «Ещё» — то же меню целиком. До пальца
          большого пальца, а не до бургера в верхнем углу. */}
      <nav className="crm-tabs" aria-label="Быстрые разделы">
        {[
          { href: '/cabinet', label: 'Дашборд', icon: LayoutDashboard, exact: true },
          // Внизу экрана место дорогое: вместо пустых сделок — воронки,
          // с которых начинается день.
          { href: '/cabinet/funnels', label: 'Воронки', icon: KanbanSquare },
          { href: '/cabinet/requests', label: 'Заявки', icon: Inbox },
          { href: '/cabinet/activities', label: 'Задачи', icon: CalendarCheck },
        ].map((t) => (
          <Link key={t.href} href={t.href} className="crm-tab"
                aria-current={isActive(t.href, t.exact) ? 'page' : undefined}>
            <t.icon size={20} aria-hidden="true" />
            <span>{t.label}</span>
          </Link>
        ))}
        <button type="button" className="crm-tab" aria-expanded={open}
                aria-controls="crm-sidebar" onClick={() => setOpen(true)}>
          <MoreHorizontal size={20} aria-hidden="true" />
          <span>Ещё</span>
        </button>
      </nav>

      <aside id="crm-sidebar" ref={asideRef} className="crm-sidebar"
             data-open={open ? 'true' : 'false'} data-pinned={pinned ? 'true' : 'false'}>
        <div className="crm-side-head">
          {/* Логотип тот же, что в шапке сайта: файлы и пропорции не
              меняются, только высота под сайдбар. Подпись — для чтения с
              экрана, CRM это или сайт. */}
          <Link className="brand" href="/cabinet" aria-label="Liberterra CRM, дашборд">
            <Image src={logo} alt="" className="on-light" priority />
            <Image src={logoDark} alt="" className="on-dark" priority />
          </Link>
          <button
            type="button"
            className="crm-pin"
            aria-pressed={pinned}
            title={pinned ? 'Свернуть меню до значков' : 'Закрепить меню раскрытым'}
            aria-label={pinned ? 'Свернуть меню до значков' : 'Закрепить меню раскрытым'}
            onClick={togglePin}
          >
            {pinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />}
          </button>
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
          {groups.map((g) => {
            const items = g.items.map((i) =>
              link(i.href, i.label, i.icon, 'exact' in i ? i.exact : false, i.hint));

            // Раздел без заголовка («Кабинет») сворачивать не за что.
            if (!g.title) {
              return <div key="top" className="crm-nav-group">{items}</div>;
            }

            /* Раздел страницы, на которой стоим, открыт ПО УМОЛЧАНИЮ:
               человек, пришедший по ссылке, иначе видел бы свёрнутый
               столбик и ни одного следа того, где он находится.

               Но только по умолчанию. Было `here || …` — и раздел, в
               котором стоишь, не закрывался вовсе: нажатие записывало
               решение, а `here` его тут же перебивал. Кнопка щёлкала
               впустую и при этом рапортовала aria-expanded="true" —
               незрячему она обещала то, чего не делала. Закрыть свой же
               раздел хотят чаще всего: его пункты и так знаешь наизусть,
               а остальной кабинет из-за них не помещается.

               След того, где стоим, не теряется: у свёрнутого раздела с
               текущей страницей заголовок остаётся отмеченным
               (data-here), см. cabinet.css. */
            const here = g.items.some((i) => isActive(i.href));
            const chosen = opened?.[g.title];
            const shown = sectionShown(chosen, here);
            const id = `crm-group-${g.title}`;

            return (
              <div key={g.title} className="crm-nav-group"
                   data-open={shown ? 'true' : 'false'}
                   data-here={here ? 'true' : 'false'}>
                <button
                  type="button"
                  className="crm-nav-sep"
                  aria-expanded={shown}
                  aria-controls={id}
                  title={g.title}
                  onPointerDown={noteRail}
                  onClick={() => onGroupClick(g.title, shown)}
                >
                  {g.icon ? <g.icon size={18} aria-hidden="true" className="crm-nav-gicon" /> : null}
                  <ChevronRight size={14} aria-hidden="true" className="crm-nav-chevron" />
                  <span>{g.title}</span>
                </button>
                <div id={id} className="crm-nav-items" hidden={!shown}>{items}</div>
              </div>
            );
          })}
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
