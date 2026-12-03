import 'server-only';
import { all, batch, now, one, run, stmt } from './sql';
import { auditStmt } from './audit';
import { requireAdmin } from './session';
import { Conflict, Invalid } from './errors';
import { classifyPost, type PostDeal, type PostLang } from '@/lib/threads/classify';
import { MAX_REPLY, replyFor } from '@/lib/threads/reply';
import { postTag } from '@/lib/threads/tag';
import {
  exchangeToken, fetchPost, readPostLink, resolveShareLink, samePostKey,
  whoAmI,
} from '@/lib/threads/api';

/**
 * Threads: хранение найденных постов, очереди ответов и доступа.
 *
 * Весь слой устроен вокруг одного свойства: ОТВЕТ ПОД ЧУЖИМ ПОСТОМ
 * НЕОТМЕНЯЕМ. Из этого всё остальное:
 *
 *   — найденное сначала ложится как `queued`, а не отправляется;
 *   — id поста Threads служит первичным ключом, поэтому второй ответ под
 *     тем же постом невозможен, даже если два прогона пойдут разом;
 *   — отправка переводит строку в `replied` ОДНИМ запросом с условием
 *     «если ещё queued»: кто успел первым, тот и отправляет.
 */

/** Сколько дней не трогаем автора после ответа ему. */
export const AUTHOR_COOLDOWN_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

export type ThreadsState =
  | 'queued' | 'replied' | 'skipped' | 'failed'
  /**
   * Неизвестно, появился ли ответ под постом.
   *
   * Отдельное состояние, а не разновидность `failed`, потому что с ними
   * поступают противоположно: сорвавшуюся отправку можно повторить, а
   * неизвестную — нельзя, иначе под постом окажется два наших ответа.
   * Из этого состояния нет дороги назад в очередь: только человек, глазами
   * посмотрев пост, скажет, что было.
   */
  | 'unclear';

export type QueuedPost = {
  id: string;
  permalink: string | null;
  author: string | null;
  body: string;
  published_at: string | null;
  found_at: string;
  lang: PostLang;
  deal: PostDeal;
  kind: string | null;
  score: number;
  reply_text: string | null;
  state: ThreadsState;
  reason: string | null;
  reply_id: string | null;
  replied_at: string | null;
  attempts: number;
  by_hand: number;
  tag: string | null;
};

// ---------------------------------------------------------------------------
// Доступ к Threads
// ---------------------------------------------------------------------------

export type ThreadsAccount = {
  user_id: string;
  username: string | null;
  access_token: string;
  expires_at: string;
  refreshed_at: string | null;
  updated_at: string;
  autopost: number;
};

/**
 * Запись доступа целиком, с токеном. Только для своего же кода: наружу
 * (в страницы и действия) уходит `threadsStatus()` без токена.
 */
export async function threadsAccount(): Promise<ThreadsAccount | null> {
  return one<ThreadsAccount>('select * from threads_account where singleton = 1');
}

export type ThreadsStatus = {
  connected: boolean;
  user_id: string | null;
  username: string | null;
  expires_at: string | null;
  /** Сколько дней осталось токену. Отрицательное — просрочен. */
  days_left: number | null;
  autopost: boolean;
};

/** Состояние доступа для кабинета. Токен не отдаётся никогда. */
export async function threadsStatus(): Promise<ThreadsStatus> {
  await requireAdmin();
  const row = await threadsAccount();

  if (!row) {
    return {
      connected: false, user_id: null, username: null,
      expires_at: null, days_left: null, autopost: false,
    };
  }

  const left = Math.floor((Date.parse(row.expires_at) - Date.now()) / DAY_MS);
  return {
    connected: true,
    user_id: row.user_id,
    username: row.username,
    expires_at: row.expires_at,
    days_left: Number.isFinite(left) ? left : null,
    autopost: row.autopost === 1,
  };
}

/**
 * Завести или заменить доступ.
 *
 * Токен ПРОВЕРЯЕТСЯ до записи: спрашиваем у Threads, кому он принадлежит.
 * Непроверенный токен лёг бы в базу молча, а узнали бы мы об этом через
 * сутки по пустому отчёту расписания.
 *
 * `appSecret` нужен только для обмена часового токена на долгий и НЕ
 * СОХРАНЯЕТСЯ: он даёт власть над приложением целиком, а нужен один раз.
 */
export async function connectThreads(input: {
  userId: string;
  token: string;
  appSecret?: string | null;
  /** Срок, названный самой площадкой при выдаче. Нет — считаем 60 дней. */
  expiresInSec?: number | null;
}): Promise<{ username: string | null; expires_at: string }> {
  const admin = await requireAdmin();

  const userId = input.userId.trim();
  const given = input.token.trim();
  const secret = input.appSecret?.trim() || null;

  if (!userId) throw new Invalid('Впишите id аккаунта Threads.');
  if (!given) throw new Invalid('Впишите токен доступа.');

  let token = given;
  let ttlMs = input.expiresInSec ? input.expiresInSec * 1000 : 60 * DAY_MS;

  if (secret) {
    const exchanged = await exchangeToken(given, secret);
    if (!exchanged.ok) throw new Conflict(`Обмен токена не удался. ${exchanged.error}`);
    token = exchanged.data.token;
    ttlMs = exchanged.data.expiresIn * 1000;
  }

  const who = await whoAmI(token, userId);
  if (!who.ok) throw new Conflict(`Токен не принят. ${who.error}`);

  const at = now();
  const expires = new Date(Date.now() + ttlMs).toISOString();

  await batch([
    stmt(
      `insert into threads_account
         (singleton, user_id, username, access_token, expires_at, refreshed_at, updated_at, autopost)
       values (1, ?, ?, ?, ?, null, ?, coalesce((select autopost from threads_account where singleton = 1), 0))
       on conflict (singleton) do update set
         user_id = excluded.user_id,
         username = excluded.username,
         access_token = excluded.access_token,
         expires_at = excluded.expires_at,
         refreshed_at = null,
         updated_at = excluded.updated_at`,
      who.data.id, who.data.username, token, expires, at,
    ),
    // В журнал — кто подключил и к какому аккаунту. Токена в журнале нет:
    // журнал читают, а токен — доступ к публикации от имени аккаунта.
    auditStmt('threads_account', who.data.id, 'update', admin.id, {
      username: who.data.username, expires_at: expires, exchanged: Boolean(secret),
    }),
  ]);

  return { username: who.data.username, expires_at: expires };
}

/** Продление токена расписанием. Пишет только токен и сроки. */
export async function storeRefreshedToken(token: string, expiresInSec: number): Promise<void> {
  const at = now();
  await run(
    `update threads_account
        set access_token = ?, expires_at = ?, refreshed_at = ?, updated_at = ?
      where singleton = 1`,
    token, new Date(Date.now() + expiresInSec * 1000).toISOString(), at, at,
  );
}

/**
 * Включить или выключить самостоятельную отправку.
 *
 * Отдельным действием, а не настройкой в коде: включение означает, что
 * площадка начнёт писать людям без участия человека, и у такого
 * переключателя должен быть и видимый рычаг, и след в журнале.
 */
export async function setThreadsAutopost(on: boolean): Promise<void> {
  const admin = await requireAdmin();
  const row = await threadsAccount();
  if (!row) throw new Conflict('Сначала подключите аккаунт Threads.');

  await batch([
    stmt('update threads_account set autopost = ?, updated_at = ? where singleton = 1',
      on ? 1 : 0, now()),
    auditStmt('threads_account', row.user_id, 'update', admin.id, {
      autopost: { from: row.autopost === 1, to: on },
    }),
  ]);
}

// ---------------------------------------------------------------------------
// Найденные посты
// ---------------------------------------------------------------------------

/**
 * Положить найденный пост.
 *
 * Разбор здесь, а не у вызывающего: в базу обязан ложиться пост вместе с
 * решением и готовым текстом ответа — то, что человек прочитает в
 * кабинете, и то, что уйдёт под пост, должно быть одной строкой.
 *
 * `insert ... on conflict do nothing`: уже известный пост не
 * переписывается. Иначе повторный прогон затёр бы «пропущен вручную»
 * обратно в «ждёт отправки», и пропущенный пост получил бы ответ.
 */
export async function saveFoundPost(
  post: { id: string; body: string; author: string | null; permalink: string | null; publishedAt: string | null },
  ourUsername: string | null,
  byHand = false,
): Promise<'added' | 'known' | 'skipped'> {
  const verdict = classifyPost({ body: post.body, author: post.author }, ourUsername);

  const state: ThreadsState = verdict.relevant ? 'queued' : 'skipped';
  const replyText = verdict.relevant
    ? replyFor({ id: post.id, lang: verdict.lang, deal: verdict.deal, kind: verdict.kind })
    : null;

  const changed = await run(
    `insert into threads_posts
       (id, permalink, author, body, published_at, found_at,
        lang, deal, kind, score, state, reason, reply_text, attempts, by_hand, tag)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
     on conflict (id) do nothing`,
    post.id, post.permalink, post.author, post.body, post.publishedAt, now(),
    verdict.lang, verdict.deal, verdict.kind, verdict.score, state, verdict.reason, replyText,
    byHand ? 1 : 0, postTag(post.id),
  );

  if (changed === 0) return 'known';
  return verdict.relevant ? 'added' : 'skipped';
}

/**
 * Разобрать заново пост, который раньше сочли не объявлением.
 *
 * Только из `skipped` и только в нём: `queued` трогать нельзя — человек
 * мог уже прочитать заготовленный ответ, и менять его под ним нечестно, —
 * а `replied` тем более, там ответ уже стоит под постом.
 */
async function reclassifySkipped(
  id: string,
  body: string,
  ourUsername: string | null,
): Promise<'added' | 'skipped'> {
  const row = await one<{ body: string; author: string | null }>(
    'select body, author from threads_posts where id = ? and state = \'skipped\'', id,
  );
  if (!row) return 'skipped';

  const text = body || row.body;
  const verdict = classifyPost({ body: text, author: row.author }, ourUsername);
  if (!verdict.relevant) {
    await run('update threads_posts set body = ?, reason = ? where id = ?', text, verdict.reason, id);
    return 'skipped';
  }

  await run(
    `update threads_posts
        set body = ?, state = 'queued', lang = ?, deal = ?, kind = ?, score = ?,
            reason = null, reply_text = ?, tag = coalesce(tag, ?)
      where id = ? and state = 'skipped'`,
    text, verdict.lang, verdict.deal, verdict.kind, verdict.score,
    replyFor({ id, lang: verdict.lang, deal: verdict.deal, kind: verdict.kind }), postTag(id), id,
  );
  return 'added';
}

/**
 * Положить пост в очередь руками, по ссылке или id.
 *
 * Пока поиск по ЧУЖИМ постам не одобрен, находить их приходится глазами.
 * Эта дорога даёт тот же итог, что и поиск: пост ложится в очередь с
 * готовым текстом ответа, и дальше всё как обычно — человек читает и
 * решает, отправлять ли.
 *
 * Текст поста берём у площадки, а если она откажет в чужом посте —
 * принимаем вписанный руками. Без текста разбирать нечего: язык и вид
 * сделки определяются по нему, от них зависит сам ответ.
 */
export async function addPostByHand(input: {
  ref: string;
  body?: string | null;
}): Promise<{ state: 'added' | 'known' | 'skipped'; id: string; note: string | null }> {
  await requireAdmin();

  const account = await threadsAccount();
  if (!account) throw new Invalid('Сначала подключите аккаунт Threads.');

  const ref = input.ref.trim();
  if (!ref) throw new Invalid('Впишите ссылку на пост или его id.');

  let link = readPostLink(ref);
  let full = ref;

  // Короткая ссылка «Поделиться» ничего о посте не говорит — разворачиваем.
  if (!link.id && !link.code && /^https?:\/\//i.test(ref)) {
    const opened = await resolveShareLink(ref);
    if (opened.ok) {
      full = opened.data;
      link = readPostLink(full);
    }
  }

  const id = link.id ?? link.code;
  if (!id) {
    throw new Invalid(
      'Из этой ссылки не видно, какой это пост. Откройте пост в Threads и '
      + 'скопируйте адрес из строки браузера — он выглядит как '
      + 'threads.com/@автор/post/… Короткая ссылка «Поделиться» тоже подойдёт, '
      + 'если площадка даст её развернуть.',
    );
  }

  // Тот же пост, принесённый другой ссылкой, — это тот же пост. Ключ
  // сверяем ДО обращения к площадке: иначе один пост получил бы два
  // ответа только потому, что ссылку скопировали с другого домена.
  const key = samePostKey(full);
  if (key) {
    const known = await one<{ id: string; state: ThreadsState }>(
      'select id, state from threads_posts where permalink = ?', key,
    );
    if (known) {
      // Разбор меняется: то, что вчера сочли не объявлением, сегодня
      // может им оказаться. Поэтому пропущенный пост разбираем заново, а
      // не отвечаем «уже был» — иначе исправленный разбор до него не
      // доберётся, и пост останется мёртвой строкой навсегда.
      if (known.state === 'skipped') {
        const again = await reclassifySkipped(known.id, (input.body ?? '').trim(), account.username);
        return { state: again, id: known.id, note: null };
      }
      return { state: 'known', id: known.id, note: null };
    }
  }

  const typed = (input.body ?? '').trim();

  // Спрашиваем площадку только числовым id. Короткий код из ссылки ей не
  // id: проверка на наших же постах, где есть и ссылка, и настоящий id,
  // дала 0 совпадений из 10. Выводить число из кода мы пробовали — и
  // получали отказ «Param reply_to_id is not a valid threads_media ID»
  // уже на отправке, то есть после того, как человек нажал «Ответить».
  const got = link.id ? await fetchPost(account.access_token, link.id) : null;

  // Площадка отказала или её и не спрашивали: без текста разбирать нечего.
  if (!got?.ok && !typed) {
    throw new Conflict(
      link.id
        ? `Пост не прочитан (спрашивали по id ${link.id}). ${got?.error ?? ''} `
          + 'Впишите текст поста руками — тогда ответ составится по нему.'
        : 'В этой ссылке только короткий код поста, а не его id — по коду площадка пост '
          + 'не отдаёт. Скопируйте текст поста и вставьте его во второе поле: ответ '
          + 'составится по нему, а отправите вы его сами, из Threads.',
    );
  }

  // Отвечать через API можно только посту, который площадка подтвердила
  // своим id. Всё остальное — напоминание: текст готов, ответ ставит
  // человек своими руками.
  const byHand = !got?.ok;

  const post = got?.ok
    ? { ...got.data, body: got.data.body || typed, permalink: samePostKey(got.data.permalink ?? '') || key || got.data.permalink }
    : { id, body: typed, author: link.author, permalink: key || full, publishedAt: null };

  const state = await saveFoundPost(post, account.username, byHand);

  const note = byHand
    ? 'Ответ под этим постом придётся поставить руками: площадка не дала его id, '
      + 'а без настоящего id отправка через API невозможна. Текст ответа готов — '
      + 'откройте пост, скопируйте текст и отправьте от своего имени.'
    : null;

  return { state, id: post.id, note };
}

/**
 * Очередь на отправку.
 *
 * Авторы, которым отвечали недавно, отсекаются ЗАПРОСОМ, а не проверкой в
 * коде: проверка в коде работает на той выборке, которую уже взяли, и
 * двадцать постов одного человека заняли бы всю очередь, а ушёл бы один.
 */
export async function queuedPosts(limit: number): Promise<QueuedPost[]> {
  const since = new Date(Date.now() - AUTHOR_COOLDOWN_DAYS * DAY_MS).toISOString();

  return all<QueuedPost>(
    `select * from threads_posts p
      where p.state = 'queued'
        and p.by_hand = 0
        and p.reply_text is not null
        and not exists (
          select 1 from threads_posts q
           where q.author is not null and q.author = p.author
             and q.replied_at is not null and q.replied_at >= ?
        )
      order by p.score desc, p.found_at desc
      limit ?`,
    since, limit,
  );
}

/**
 * Пометить отправленным.
 *
 * Условие «если ещё queued» в самом запросе: иначе два прогона, начавшие
 * отправку одновременно, записали бы два ответа под один пост. Ответ
 * одного из них уже ушёл, и это нельзя отменить, но вторым мы хотя бы не
 * пишем в базу неправду.
 */
export async function markReplied(id: string, replyId: string): Promise<boolean> {
  const at = now();
  const changed = await run(
    `update threads_posts
        set state = 'replied', reply_id = ?, replied_at = ?, reason = null,
            attempts = attempts + 1
      where id = ? and state = 'queued'`,
    replyId, at, id,
  );
  return changed > 0;
}

/**
 * Пометить сорвавшимся.
 *
 * Строка остаётся в `failed`, а не возвращается в очередь: отказ площадки
 * чаще всего постоянный (нет права, не то поле, пост удалён), и
 * бесконечные попытки в таком случае только тратят суточный предел.
 * Вернуть в очередь можно руками из кабинета.
 */
export async function markFailed(id: string, error: string): Promise<void> {
  await run(
    `update threads_posts
        set state = 'failed', reason = ?, attempts = attempts + 1
      where id = ?`,
    error.slice(0, 500), id,
  );
}

/**
 * Отправка, о которой неизвестно, состоялась ли.
 *
 * Площадка приняла заготовку ответа, а подтверждения не дала: связь
 * оборвалась, или ответ пришёл без id. Ответ мог появиться под постом, а
 * мог и нет. Повторять нельзя — поэтому не `failed`, а отдельное
 * состояние, из которого возврат в очередь закрыт.
 */
export async function markUnclear(id: string, error: string): Promise<void> {
  await run(
    `update threads_posts
        set state = 'unclear', reason = ?, attempts = attempts + 1
      where id = ? and state = 'queued'`,
    error.slice(0, 500), id,
  );
}

/**
 * Разрешить неясный случай глазами.
 *
 * Человек открыл пост и увидел, есть под ним наш ответ или нет. Это
 * единственный выход из `unclear`: своей догадки у нас здесь быть не
 * может.
 */
export async function resolveUnclear(id: string, appeared: boolean): Promise<void> {
  const admin = await requireAdmin();

  const changed = appeared
    ? await run(
      `update threads_posts
          set state = 'replied', replied_at = ?, reason = 'подтверждено глазами'
        where id = ? and state = 'unclear'`,
      now(), id,
    )
    : await run(
      `update threads_posts
          set state = 'queued', reason = null
        where id = ? and state = 'unclear' and reply_text is not null`,
      id,
    );

  if (changed === 0) throw new Conflict('Этот пост сейчас не в неясном состоянии.');

  await batch([auditStmt('threads_posts', id, 'update', admin.id, {
    state: appeared ? 'replied' : 'queued', resolved_by_hand: true,
  })]);
}

/** Снять с очереди руками. */
export async function skipPost(id: string, reason = 'снят вручную'): Promise<void> {
  const admin = await requireAdmin();
  const changed = await run(
    `update threads_posts set state = 'skipped', reason = ? where id = ? and state in ('queued', 'failed')`,
    reason, id,
  );
  if (changed === 0) throw new Conflict('Пост уже не в очереди.');
  await batch([auditStmt('threads_posts', id, 'update', admin.id, { state: 'skipped' })]);
}

/**
 * Поправить текст ответа руками, пока он ещё не отправлен.
 *
 * Заготовки берут только вид сделки и вид объекта — всего остального в
 * посте они не знают. Человек, который пишет «готовы рассмотреть
 * сотрудничество» или называет условия, заслуживает ответа на то, что
 * написал, а не на свою строку в таблице. Поэтому последнее слово за
 * человеком: он читает пост и дописывает ответ под него.
 *
 * Только из `queued`: у отправленного ответа переписывать нечего — он
 * уже стоит под постом, и правка в базе лишь разошлась бы с тем, что
 * видят люди. У `unclear` тем более: там неизвестно, стоит ли он.
 *
 * Предел длины тот же, что у заготовок: площадка режет по 500, и ответ,
 * обрезанный на полуслове, хуже короткого.
 */
export async function editReply(id: string, text: string): Promise<void> {
  const admin = await requireAdmin();

  const body = text.trim();
  if (!body) throw new Conflict('Пустой ответ отправлять нельзя.');
  if (body.length > MAX_REPLY) {
    throw new Conflict(`Ответ длиннее предела: ${body.length} символов из ${MAX_REPLY}.`);
  }

  const changed = await run(
    `update threads_posts set reply_text = ? where id = ? and state = 'queued'`,
    body, id,
  );
  if (changed === 0) throw new Conflict('Текст можно править только пока ответ в очереди.');
  await batch([auditStmt('threads_posts', id, 'update', admin.id, { reply_text: body })]);
}

/** Вернуть в очередь то, что сорвалось или было снято. */
export async function requeuePost(id: string): Promise<void> {
  const admin = await requireAdmin();
  const changed = await run(
    `update threads_posts set state = 'queued', reason = null
      where id = ? and state in ('skipped', 'failed') and reply_text is not null`,
    id,
  );
  if (changed === 0) throw new Conflict('Этот пост вернуть в очередь нельзя.');
  await batch([auditStmt('threads_posts', id, 'update', admin.id, { state: 'queued' })]);
}

/**
 * Сколько ответов мы отправили за последние сутки.
 *
 * По своей базе, а не по счётчику площадки: свой суточный предел мы
 * держим сами и заметно ниже чужого, а чужой счётчик о нашем ничего не
 * знает.
 */
export async function repliedLastDay(): Promise<number> {
  const row = await one<{ n: number }>(
    `select count(*) as n from threads_posts where replied_at >= ?`,
    new Date(Date.now() - DAY_MS).toISOString(),
  );
  return row?.n ?? 0;
}

/** Строка очереди по id — для ручной отправки. */
export async function queuedPost(id: string): Promise<QueuedPost | null> {
  return one<QueuedPost>('select * from threads_posts where id = ?', id);
}

// ---------------------------------------------------------------------------
// Кабинет
// ---------------------------------------------------------------------------

export type ThreadsCounts = Record<ThreadsState, number> & { repliedToday: number };

export async function threadsCounts(): Promise<ThreadsCounts> {
  await requireAdmin();

  const rows = await all<{ state: ThreadsState; n: number }>(
    'select state, count(*) as n from threads_posts group by state',
  );
  const today = await one<{ n: number }>(
    `select count(*) as n from threads_posts where replied_at >= ?`,
    new Date(Date.now() - DAY_MS).toISOString(),
  );

  const counts: ThreadsCounts = {
    queued: 0, replied: 0, skipped: 0, failed: 0, unclear: 0,
    repliedToday: today?.n ?? 0,
  };
  for (const r of rows) counts[r.state] = r.n;
  return counts;
}

/** Очередь для показа: с выдержкой по автору, как при отправке. */
export async function threadsQueue(limit = 40): Promise<QueuedPost[]> {
  await requireAdmin();

  // В кабинете видна ВСЯ очередь, вместе с постами, которым отвечают
  // руками: человек для того её и открывает. Отправка берёт свою выборку
  // отдельно (queuedPosts) и такие посты не трогает — иначе прогон
  // ломился бы в API с id, которого площадка не знает.
  return all<QueuedPost>(
    `select * from threads_posts
      where state = 'queued' and reply_text is not null
      order by by_hand asc, score desc, found_at desc
      limit ?`,
    limit,
  );
}

/**
 * Пост, на который ответили своими руками, в самом Threads.
 *
 * Отдельно от markReplied: там id ответа приходит от площадки, здесь его
 * нет и быть не может. Записываем то, что знаем точно: человек сказал,
 * что ответ поставлен. Этого хватает, чтобы пост не всплыл снова и чтобы
 * автор попал под правило «одному человеку не чаще раза в N дней».
 */
export async function markRepliedByHand(id: string): Promise<void> {
  const admin = await requireAdmin();
  const changed = await run(
    `update threads_posts
        set state = 'replied', replied_at = ?, reason = 'отвечено руками'
      where id = ? and state = 'queued'`,
    now(), id,
  );
  if (changed === 0) throw new Conflict('Пост уже не в очереди.');
  await batch([auditStmt('threads_posts', id, 'update', admin.id, { state: 'replied' })]);
}

/** Что уже отправлено и что сорвалось — журнал для кабинета. */
export async function threadsHistory(limit = 40): Promise<QueuedPost[]> {
  await requireAdmin();
  return all<QueuedPost>(
    `select * from threads_posts
      where state in ('replied', 'failed', 'unclear')
      order by coalesce(replied_at, found_at) desc
      limit ?`,
    limit,
  );
}
