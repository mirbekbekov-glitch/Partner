import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { fetchFacets } from "@/lib/catalog";
import { LANGS, LOCALE, isLang, requestStrings, t } from "@/lib/i18n";
import { RequestForm } from "../../request/RequestForm";

type Props = { params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!isLang(lang)) return {};
  const d = t(lang);
  return {
    title: { absolute: `${d.reqTitle} — ${d.agency}` },
    description: d.reqLede,
    openGraph: { locale: LOCALE[lang].replace("-", "_") },
    alternates: {
      canonical: `/${lang}/request`,
      languages: Object.fromEntries(LANGS.map((l) => [l, `/${l}/request`])),
    },
  };
}

/**
 * Страница заявки.
 *
 * Обратная сторона каталога: там человек ищет сам, здесь описывает, что
 * нужно, и ищут ему. Смысл в том, что у агентства есть объекты, до каталога
 * ещё не дошедшие — собственник согласился, договор подписывается, фотографий
 * нет. Такие предложения не показать витриной, а по заявке предложить можно.
 */
export default async function LangRequestPage({ params }: Props) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();

  const d = t(lang);
  const facets = await fetchFacets();

  return (
    <main className="wrap request-page">
      <h1>{d.reqTitle}</h1>
      <p className="sub">{d.reqLede}</p>

      <ul className="promises">
        <li><b>{d.reqWhy1}</b></li>
        <li><b>{d.reqWhy2}</b></li>
        <li><b>{d.reqWhy3}</b></li>
      </ul>

      <RequestForm zones={facets.zones} s={requestStrings(lang)} />
    </main>
  );
}
