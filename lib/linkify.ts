/**
 * Ссылки внутри записи.
 *
 * Агент вставляет в заметку адрес страницы клиента, а она лежала мёртвым
 * текстом: выделить, скопировать, вставить. Разбираем на куски, а не
 * собираем HTML: текст пишет человек, и подставлять его в разметку нельзя.
 *
 * Только http и https: «javascript:» ссылкой не становится никогда.
 */
export type TextPart = { text: string; href: string | null };

export function linkParts(body: string): TextPart[] {
  const parts: TextPart[] = [];
  const push = (text: string, href: string | null) => { if (text) parts.push({ text, href }); };
  let from = 0;
  for (const m of body.matchAll(/https?:\/\/[^\s<>"«»]+/gi)) {
    let url = m[0].replace(/[.,;:!?…]+$/, '');
    // «(см. https://site.kg/a)» — скобка от фразы. А в адресе вида
    // …/Дом_(Бишкек) она своя, поэтому снимаем только лишнюю.
    while (url.endsWith(')') && url.split(')').length > url.split('(').length) {
      url = url.slice(0, -1).replace(/[.,;:!?…]+$/, '');
    }
    if (!/^https?:\/\/[^/?#]/i.test(url)) continue;
    push(body.slice(from, m.index), null);
    push(url, url);
    from = m.index + url.length;
  }
  push(body.slice(from), null);
  return parts;
}
