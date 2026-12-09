/**
 * Текст комментария Битрикса в наш вид.
 *
 * Битрикс хранит комментарий размеченным: BB-коды от редактора ленты
 * ([B], [URL=…]), иногда HTML от писем, сущности вроде &nbsp;. Наша
 * лента показывает обычный текст, и разметка в ней видна как мусор —
 * «[B]Созвон[/B]» вместо «Созвон».
 *
 * Разметка снимается, СОДЕРЖИМОЕ остаётся: адрес из [URL=адрес]текст[/URL]
 * сохраняется рядом с текстом, потому что ссылка в переписке — это часто
 * и есть то, ради чего комментарий написан.
 */

/** Снять разметку, оставив смысл. */
export function plainComment(raw: string | null): string {
  if (!raw) return '';

  let text = raw;

  // Ссылка: сначала адрес из параметра, затем — текст, если он другой.
  text = text.replace(
    /\[url\s*=\s*([^\]]+)\]([\s\S]*?)\[\/url\]/gi,
    (_m, href: string, inner: string) => {
      const body = inner.trim();
      const link = href.trim();
      return !body || body === link ? link : `${body} (${link})`;
    },
  );

  text = text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')          // остатки HTML
    .replace(/\[\/?[a-z][^\]]*\]/gi, '') // остатки BB-кодов
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/gi, '&')          // последним: иначе «&amp;lt;» станет «<»
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return text;
}
