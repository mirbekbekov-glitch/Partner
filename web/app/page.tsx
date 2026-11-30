import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { pickLang } from "@/lib/i18n";

/**
 * Корень: отправляет на язык, понятный посетителю.
 *
 * Запрос сохраняется: по ссылке вида /?zone=Центр человек должен попасть в
 * отфильтрованный каталог, а не на чистую главную.
 */
export default async function RootPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const lang = pickLang((await headers()).get("accept-language"));

  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) {
    const first = Array.isArray(v) ? v[0] : v;
    if (first) params.set(k, first);
  }
  const query = params.toString();
  redirect(query ? `/${lang}?${query}` : `/${lang}`);
}
