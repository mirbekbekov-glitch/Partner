import { LANGS, LANG_NAMES, type Lang } from "@/lib/i18n";

/**
 * Переключатель языка.
 *
 * Ссылки, а не выпадающий список: язык живёт в пути, и переключение — это
 * переход на другой адрес. Ссылку видно в строке состояния, её можно открыть
 * в новой вкладке и отправить.
 *
 * Текущий язык остаётся в списке и помечен aria-current: исчезающий пункт
 * сбивает — человек ищет, где он сейчас.
 */
export function LangSwitcher({
  lang, path, label,
}: {
  lang: Lang;
  path: string;
  label: string;
}) {
  return (
    <nav className="langs" aria-label={label}>
      {LANGS.map((l) => (
        <a key={l} href={`/${l}${path}`} hrefLang={l} lang={l}
           aria-current={l === lang ? "true" : undefined}>
          {LANG_NAMES[l]}
        </a>
      ))}
    </nav>
  );
}
