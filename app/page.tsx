import { redirect } from 'next/navigation';
import { cookies, headers } from 'next/headers';
import { LANGS, DEFAULT_LANG, LANG_COOKIE, isLang, type Lang } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

/**
 * Корень уводит на язык.
 *
 * Своей страницы у «/» нет намеренно: иначе у каталога было бы пять
 * адресов вместо четырёх, и поисковик не знал бы, какой из них главный.
 *
 * Выбор языка запоминается. Один раз переключившись на русский, человек
 * при следующем заходе на «/» попадает на русский, а не на язык браузера:
 * middleware пишет cookie по участку пути, и корень читает её первой.
 * Пока выбора нет — язык берётся из заголовка браузера, и гость из Урумчи
 * попадает на китайскую версию, не нажимая глобус.
 */
function preferred(header: string | null): Lang {
  if (!header) return DEFAULT_LANG;
  const wanted = header
    .split(',')
    .map((part) => {
      const [tag, q] = part.trim().split(';q=');
      return { tag: tag.toLowerCase(), q: q ? Number(q) : 1 };
    })
    .filter((x) => Number.isFinite(x.q))
    .sort((a, b) => b.q - a.q);

  for (const { tag } of wanted) {
    // «zh-CN» и «zh-Hans» — тот же китайский: сравниваем по первой части.
    const base = tag.split('-')[0];
    const hit = LANGS.find((l) => l === base);
    if (hit) return hit;
  }
  return DEFAULT_LANG;
}

export default async function Root() {
  const saved = (await cookies()).get(LANG_COOKIE)?.value;
  if (saved && isLang(saved)) redirect(`/${saved}`);
  redirect(`/${preferred((await headers()).get('accept-language'))}`);
}
