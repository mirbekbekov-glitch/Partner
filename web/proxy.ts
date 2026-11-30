import { NextResponse, type NextRequest } from "next/server";
import { LANGS } from "@/lib/i18n";

/**
 * Передаёт язык и путь в разметку.
 *
 * Файл называется proxy.ts, а не middleware.ts: конвенцию middleware в этой
 * версии Next объявили устаревшей и переименовали. Смена чисто механическая —
 * имя файла и имя функции.
 *
 * Серверный layout не знает адреса страницы, а переключателю языка нужно и
 * то и другое: какой язык сейчас и на какой путь вести остальные три. Два
 * заголовка решают это дешевле, чем клиентский компонент с usePathname —
 * и не тянут на витрину лишний JavaScript.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const first = pathname.split("/")[1];
  const headers = new Headers(request.headers);

  if ((LANGS as readonly string[]).includes(first)) {
    headers.set("x-lang", first);
    // Путь без языка: именно его подставят остальные языки.
    headers.set("x-path", pathname.slice(first.length + 1) || "");
  }

  return NextResponse.next({ request: { headers } });
}

export const config = {
  // Статика и картинки через proxy не гоняем: он для них бесполезен,
  // а стоит на каждом запросе.
  matcher: ["/((?!_next|favicon|photo|.*\\.).*)"],
};
