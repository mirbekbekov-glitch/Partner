import type { MetadataRoute } from "next";
import { fetchSitemapRows } from "@/lib/catalog";
import { DEFAULT_LANG, LANGS } from "@/lib/i18n";

/**
 * Карта сайта собирается из той же витрины, что и каталог. Значит в неё
 * физически не попадёт объект без действующего договора: инвариант 1 работает
 * и для поисковика, а не только для покупателя.
 *
 * Каждая страница отдаётся ОДНОЙ записью с hreflang на четыре языка, а не
 * четырьмя записями подряд. Так поисковик видит, что это один и тот же объект
 * на разных языках, и показывает человеку его язык. Четыре отдельные строки
 * он счёл бы копиями и оставил одну — обычно не ту.
 */
// Карта собирается на сервере при каждом запросе.
//
// ПОЧЕМУ НЕ РАЗ В ЧАС, как было раньше. Хранимый на час ответ — это ISR, а
// ISR требует хранилища кэша на стороне Cloudflare (KV), которого на аккаунте
// нет. Но важнее другое: кэш страниц у нас вообще нежелателен. Один и тот же
// адрес под разными ролями возвращает разные строки — фильтрует RLS, — и
// любое хранилище, ключующее ответ по адресу, рано или поздно отдало бы
// выборку одного другому. Ровно по этой причине и Hyperdrive у нас пришлось
// бы включать с --caching-disabled (см. cloudflare.config.ts).
//
// Цена динамической сборки здесь мала: карту читают поисковые роботы, а не
// посетители, и запрос к витрине — один.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = (process.env.SITE_URL ?? "http://localhost:3000").replace(
    /\/+$/,
    "",
  );
  const rows = await fetchSitemapRows();

  /** Один адрес на четырёх языках: канонический — язык по умолчанию. */
  const entry = (path: string) => ({
    url: `${base}/${DEFAULT_LANG}${path}`,
    alternates: {
      languages: Object.fromEntries(
        LANGS.map((l) => [l, `${base}/${l}${path}`]),
      ),
    },
  });

  return [
    { ...entry(""), changeFrequency: "daily", priority: 1 },
    { ...entry("/request"), changeFrequency: "monthly", priority: 0.8 },
    ...rows.map((row) => ({
      ...entry(`/object/${row.id}`),
      lastModified: row.actual_at ? new Date(row.actual_at) : undefined,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
  ];
}
