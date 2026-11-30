import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Catalog } from "../Catalog";
import { LANGS, isLang, t } from "@/lib/i18n";

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * Каталог на выбранном языке.
 *
 * Язык живёт в пути, а не в cookie: ссылку на кыргызскую версию можно
 * отправить, и она откроется кыргызской. С cookie получатель увидел бы свою,
 * а отправитель был бы уверен, что показал нужную.
 */
export async function generateMetadata(
  { params }: { params: Promise<{ lang: string }> },
): Promise<Metadata> {
  const { lang } = await params;
  if (!isLang(lang)) return {};
  const d = t(lang);
  return {
    // absolute: шаблон из корневого layout дописывает русский хвост, и на
    // кыргызской странице заголовок получался двуязычным.
    title: { absolute: d.siteTitle },
    description: d.siteDescription,
    // Четыре версии одной страницы. Без этого поисковик считает их копиями
    // и оставляет в выдаче одну — обычно не ту.
    alternates: {
      canonical: `/${lang}`,
      languages: Object.fromEntries(LANGS.map((l) => [l, `/${l}`])),
    },
  };
}

export default async function LangCatalogPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { lang } = await params;
  // Сегмент [lang] совпадает с любым одиночным путём. Неизвестный язык — это
  // не каталог на русском, а несуществующая страница: иначе /foobar тихо
  // отдавал бы главную и попадал в поиск.
  if (!isLang(lang)) notFound();

  return <Catalog lang={lang} base={`/${lang}`} params={await searchParams} />;
}
