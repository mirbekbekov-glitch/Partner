import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ObjectView } from "../../../ObjectView";
import { fetchObject } from "@/lib/catalog";
import { LANGS, LOCALE, isLang, t } from "@/lib/i18n";
import { capitalize, formatArea, formatPrice, formatRooms } from "@/lib/format";

type Props = { params: Promise<{ lang: string; id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, id } = await params;
  if (!isLang(lang)) return {};
  const d = t(lang);

  const object = await fetchObject(id);
  if (!object) return { title: d.notFound };

  const kind = capitalize(d.kinds[object.kind] ?? object.kind, lang);
  const price = formatPrice(object.price, object.currency, object.deal_type, lang);

  return {
    // absolute: шаблон корневого layout дописывает русский хвост ко всякому
    // заголовку, и на английской странице выходило «flat, … — каталог
    // недвижимости Бишкека».
    title: { absolute: `${kind}, ${object.address} — ${price} — ${d.agency}` },
    openGraph: { locale: LOCALE[lang].replace("-", "_") },
    description: [
      `${object.deal_type === "sale" ? d.forSale : d.forRent}: ${kind}`,
      object.zone ? `${d.zoneLabel}: ${object.zone}` : null,
      formatRooms(object.rooms, lang),
      formatArea(object.area),
      price,
    ]
      .filter(Boolean)
      .join(", "),
    // Четыре версии одного объявления. Без hreflang поисковик считает их
    // копиями и оставляет в выдаче одну — обычно не ту, на которой ищут.
    alternates: {
      canonical: `/${lang}/object/${object.id}`,
      languages: Object.fromEntries(
        LANGS.map((l) => [l, `/${l}/object/${object.id}`]),
      ),
    },
  };
}

export default async function LangObjectPage({ params }: Props) {
  const { lang, id } = await params;
  // Сегмент [lang] совпадает с любым одиночным путём. Неизвестный язык — это
  // не страница на русском, а несуществующий адрес.
  if (!isLang(lang)) notFound();

  return <ObjectView id={id} lang={lang} base={`/${lang}`} />;
}
