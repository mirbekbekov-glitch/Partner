import { NextResponse, type NextRequest } from 'next/server';
import { DEFAULT_LANG, LANG_COOKIE, isLang } from '@/lib/i18n';
import { SESSION_COOKIE } from '@/lib/db/session';

/**
 * Две разные задачи под одной крышей.
 *
 * Кабинету нужен хотя бы признак входа — его видно по cookie. Публичному
 * каталогу нужен только язык.
 *
 * ЗДЕСЬ НЕ ПРОВЕРЯЕТСЯ ПОДЛИННОСТЬ СЕССИИ, и это сознательно. Наличие
 * cookie — дешёвый отсев: он избавляет от отрисовки кабинета тому, кто
 * вовсе не входил. Настоящая проверка идёт в гейте кабинета и в каждом
 * действии слоя доступа, где сессия сверяется с базой. Подделать cookie
 * и попасть дальше гейта нельзя: токена нет в базе — нет и агента.
 *
 * Раньше здесь обновлялась сессия Supabase, то есть на КАЖДЫЙ переход по
 * кабинету уходил сетевой вызов. Теперь не уходит ни одного.
 *
 * Язык кладётся в заголовок запроса, потому что <html lang> стоит в
 * корневом макете, а тот про участок [lang] ничего не знает: макеты
 * получают параметры своего уровня, не вложенного. Без правильного
 * lang экранный диктор читает китайский текст по-русски, а браузер
 * предлагает перевести страницу, уже открытую на нужном языке.
 */
const PRIVATE = ['/cabinet', '/login', '/auth'];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (PRIVATE.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    // Вход и приём ссылки должны открываться как раз без сессии.
    const open = pathname === '/login' || pathname.startsWith('/auth/');
    if (open) return NextResponse.next();

    if (!request.cookies.get(SESSION_COOKIE)) {
      const login = new URL('/login', request.url);
      // Вместе с доводами: ссылка бота «запишите показ» без них привела бы
      // после входа просто на дашборд. _rsc — служебный, переходов сайта.
      const back = new URL(request.nextUrl.pathname + request.nextUrl.search, request.url);
      back.searchParams.delete('_rsc');
      login.searchParams.set('next', back.pathname + back.search);
      return NextResponse.redirect(login);
    }
    return NextResponse.next();
  }

  const first = pathname.split('/')[1];
  const headers = new Headers(request.headers);
  headers.set('x-lang', isLang(first) ? first : DEFAULT_LANG);
  const response = NextResponse.next({ request: { headers } });

  // Запоминаем язык, на котором человек сейчас на сайте: при следующем
  // заходе на «/» корень уважит этот выбор, а не язык браузера. Пишем
  // только когда в адресе настоящий язык, — на самой «/» писать нечего,
  // её корень всё равно уводит дальше, и там язык уже есть. Год и Lax:
  // выбор живёт долго, а на чужие переходы не влияет.
  if (isLang(first)) {
    response.cookies.set(LANG_COOKIE, first, {
      path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax',
    });
  }
  return response;
}

export const config = {
  // Перечислением, а не «всё кроме статики»: под раздачу иначе попадают
  // картинки и шрифты, которым ни сессия, ни язык не нужны.
  matcher: [
    '/', '/cabinet/:path*', '/login', '/auth/:path*', '/objects/:path*',
    '/ky', '/ru', '/en', '/zh',
    '/ky/:path*', '/ru/:path*', '/en/:path*', '/zh/:path*',
  ],
};
