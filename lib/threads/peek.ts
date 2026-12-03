import 'server-only';

/**
 * Разведка: что отдаёт публичная страница Threads НАШЕМУ серверу.
 *
 * Зачем это есть. Официальный поиск по чужим постам нам закрыт до
 * одобрения Meta. Прежде чем обсуждать сбор постов со страниц, надо
 * знать простую вещь: а есть ли в этих страницах тексты, когда их просят
 * без входа в аккаунт. Догадки тут стоят дней работы впустую — мы это
 * уже проходили с коротким кодом в ссылке.
 *
 * Что проверка делает: один запрос GET по адресу на threads.com, без
 * токена и без cookies, и отчёт о том, что пришло. Что НЕ делает: не
 * сохраняет страницу, не ходит по ссылкам, не входит в аккаунт, никому
 * ничего не пишет. Это измерение, а не сборщик.
 *
 * Своих адресов не принимает: только threads.com и его поддомены.
 * Иначе поле в кабинете стало бы способом сходить нашим сервером куда
 * угодно, включая внутренние адреса — чужими руками, с нашего адреса.
 */

export type Peek = {
  url: string;
  status: number;
  /** Размер пришедшего, в килобайтах: пустая оболочка весит мало. */
  kb: number;
  /** Похоже, что просят войти. */
  login: boolean;
  /** Сколько в странице кусков, похожих на текст поста. */
  texts: number;
  /** Первый такой кусок — глазами видно, пост это или подпись кнопки. */
  sample: string | null;
  error: string | null;
};

const ALLOWED = /(^|\.)threads\.(com|net)$/i;

export function allowedPeekUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:') return null;
    return ALLOWED.test(u.hostname) ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Тексты постов в странице.
 *
 * Threads отдаёт содержимое не разметкой, а данными внутри страницы, и
 * текст поста лежит в них под ключом `"text"`. Поэтому ищем не абзацы, а
 * эти куски: если их нет, значит пришла оболочка, которую заполняет
 * JavaScript, и собирать из неё нечего.
 */
function postTexts(html: string): string[] {
  const out: string[] = [];
  const re = /"text"\s*:\s*"((?:[^"\\]|\\.){20,})"/g;
  for (const m of html.matchAll(re)) {
    try {
      out.push(JSON.parse(`"${m[1]}"`));
    } catch {
      // Кусок, который не разбирается как строка, нам не нужен: это
      // всё равно не тот текст, который можно было бы разобрать дальше.
    }
    if (out.length >= 50) break;
  }
  return out;
}

const LOGIN_MARKS = [
  '/accounts/login', 'login_and_signup_page', 'Log in or sign up',
  'Войдите', 'Войти в Threads',
];

export async function peekPage(raw: string): Promise<Peek> {
  const url = allowedPeekUrl(raw);
  const empty = { url: raw, status: 0, kb: 0, login: false, texts: 0, sample: null };

  if (!url) {
    return { ...empty, error: 'Проверка ходит только на threads.com, и только по https.' };
  }

  let r: Response;
  try {
    r = await fetch(url, {
      redirect: 'follow',
      headers: {
        // Обычный браузерный заголовок: страница, отданная «роботу»,
        // ничего не сказала бы о том, что увидит человек. Имени
        // агентства и адреса почты здесь нет намеренно.
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
          + ' (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
        'accept-language': 'ru,en;q=0.8',
      },
    });
  } catch (e) {
    return { ...empty, url, error: `Страница не ответила: ${e instanceof Error ? e.message : String(e)}` };
  }

  const html = await r.text();
  const texts = postTexts(html);

  return {
    url: r.url || url,
    status: r.status,
    kb: Math.round(html.length / 1024),
    login: LOGIN_MARKS.some((m) => html.includes(m)),
    texts: texts.length,
    sample: texts[0] ? texts[0].slice(0, 200) : null,
    error: null,
  };
}
