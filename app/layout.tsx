import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { DEFAULT_LANG, isLang } from '@/lib/i18n';
import { AGENCY_NAME } from '@/lib/agency';
import { SITE_URL } from '@/lib/site';
import { ToastProvider } from './Toaster';
import './globals.css';

export const metadata: Metadata = {
  // Без metadataBase относительные canonical и og:image остаются
  // относительными, а мессенджер по такому пути картинку не найдёт и
  // покажет ссылку без превью.
  metadataBase: new URL(SITE_URL),
  title: { default: 'Liberterra — недвижимость в Бишкеке', template: '%s — Liberterra' },
  description: 'Liberterra: квартиры, дома и коммерческая недвижимость в Бишкеке.',
  // Превью при пересылке. Ссылками на объявления делятся в мессенджерах
  // чаще, чем ищут в поиске, поэтому og важнее части метатегов.
  // Картинку даёт app/opengraph-image.tsx; страницы объектов подменяют её
  // собственной фотографией.
  openGraph: {
    type: 'website',
    siteName: AGENCY_NAME,
    title: 'Liberterra — недвижимость в Бишкеке',
    description: 'Квартиры, дома и коммерческая недвижимость в Бишкеке.',
  },
  twitter: { card: 'summary_large_image' },
};
// robots здесь больше нет: общий noindex закрыл бы и публичный каталог.
// Кабинет и вход закрывают себя сами — см. app/cabinet/layout.tsx и app/login.

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Язык ставит middleware: корневой макет не видит участок [lang].
  const raw = (await headers()).get('x-lang');
  const lang = isLang(raw) ? raw : DEFAULT_LANG;

  return (
    <html lang={lang} data-theme="light">
      <head>
        {/* Светлая тема стоит на <html> сразу, разметкой: системную мы не
            спрашиваем. Больше половины людей приходит из Telegram, а его
            встроенный браузер почти всегда тёмный, и объявление открывалось
            тёмным у тех, кто об этом не просил. Тёмная включается только
            переключателем в шапке.

            Выбранная тема применяется ДО отрисовки: React сделал бы это
            после, и страница успевала бы моргнуть светлой перед тёмной.
            Скрипт крошечный и синхронный намеренно.

            Тем же заходом помечаем медленную сеть: при saveData или
            2g/slow-2g на <html> встаёт data-slow, и CSS гасит анимации
            появления (экономия на слабых Android и в роуминге). Анимации
            нажатия это не трогает — отклик на палец нужен всегда. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              // Отметка «JS есть»: без неё CSS не станет прятать картинку
              // под fade-in, и при выключенном JS фото не окажется
              // невидимым. Ставится в <head> до первой отрисовки.
              "document.documentElement.dataset.js='1';" +
              "try{var t=localStorage.getItem('theme');" +
              "if(t==='dark'||t==='light')document.documentElement.dataset.theme=t}catch(e){}" +
              "try{var c=navigator.connection;" +
              "if(c&&(c.saveData===true||c.effectiveType==='2g'||c.effectiveType==='slow-2g'))" +
              "document.documentElement.dataset.slow='1'}catch(e){}" +
              // Подпись Telegram — здесь и только здесь. Её кладут в адрес
              // ТОЙ страницы, которую открыла кнопка бота (это каталог), и
              // переход на «Вход» её уже не несёт: адрес другой. Поэтому
              // ловим на первой загрузке, где бы она ни случилась, и держим
              // в sessionStorage до страницы входа — она живёт ровно одну
              // вкладку и чужому не достаётся.
              "try{var h=location.hash.slice(1);if(h){" +
              "var d=new URLSearchParams(h).get('tgWebAppData');" +
              "if(d)sessionStorage.setItem('tg_init',d)}}catch(e){}",
          }}
        />
        {/* Ярлык на экране «Домой».
 
            Значок лежит в app/apple-icon.png: iOS берёт именно
            apple-touch-icon, а favicon (app/icon.png) для рабочего стола
            не использует — без него она рисует первую букву заголовка.

            Подпись задана отдельно: иначе iPhone берёт заголовок страницы
            и обрезает его до «Кабинет—Liber…».

            capable открывает сайт отдельным окном, без адресной строки и
            кнопок браузера. Для кабинета это к месту: агент заходит в него
            по десять раз на дню. Полоса состояния оставлена обычной
            (default), а не прозрачной: прозрачная пускает содержимое под
            часы и требует отступов под вырез, то есть отдельной работы по
            вёрстке ради сомнительной пользы.

            Android и новые iOS читают то же самое из app/manifest.ts. */}
        <meta name="apple-mobile-web-app-title" content="Liberterra" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />

        {/* Manrope — шрифт дизайн-системы. Ссылкой, а не next/font: сборка
            идёт в сети, где Google Fonts недоступен, а браузер читателя
            загрузит его сам. Запасные шрифты заданы в globals.css.

            Onest — для кыргызских страниц: в Manrope нет «ң». Ссылка общая,
            но файлы шрифта браузер берёт, только когда они понадобились:
            на русской странице Onest не скачивается. */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;700&family=Onest:wght@400;500;600;700;800&display=swap"
        />
      </head>
      <body>
        <ToastProvider content={<main>{children}</main>} />
      </body>
    </html>
  );
}
