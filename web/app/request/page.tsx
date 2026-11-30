import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { pickLang } from "@/lib/i18n";

/**
 * Заявка без языка в пути: отправляет на язык, понятный посетителю.
 *
 * Адрес /request остаётся рабочим: он мог попасть в рекламу и в переписку,
 * а заявка — это единственный способ связаться с агентством для того, кто
 * ничего не нашёл в каталоге. Ломать такой вход нельзя.
 */
export default async function RequestRedirect() {
  const lang = pickLang((await headers()).get("accept-language"));
  redirect(`/${lang}/request`);
}
