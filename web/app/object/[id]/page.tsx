import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { pickLang } from "@/lib/i18n";

/**
 * Объект без языка в пути: отправляет на язык, понятный посетителю.
 *
 * Адрес /object/<id> остаётся рабочим НАВСЕГДА, а не только до перехода на
 * четыре языка: такими ссылками уже поделились в переписке и мессенджерах,
 * и сломать их значит потерять людей, которые идут смотреть квартиру.
 */
export default async function ObjectRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const lang = pickLang((await headers()).get("accept-language"));
  redirect(`/${lang}/object/${id}`);
}
