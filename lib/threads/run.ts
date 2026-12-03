import 'server-only';
import {
  markFailed, markUnclear, markReplied, queuedPost, queuedPosts, repliedLastDay, saveFoundPost,
  storeRefreshedToken, threadsAccount,
} from '@/lib/db/threads';
import {
  postIdFromCode, readPostLink, refreshToken, replyQuota, replyToPost, searchThreads, whoAmI,
} from './api';

/**
 * Прогон по Threads: найти посты о недвижимости и ответить под ними.
 *
 * ДВА ШАГА, И ОНИ РАЗДЕЛЕНЫ НАМЕРЕННО.
 *
 * Поиск (`scanThreads`) только читает чужое и складывает к себе. Он
 * безвреден: ошибка разбора даёт лишнюю строку в базе, а не ответ не тому
 * человеку. Поэтому он идёт по расписанию всегда.
 *
 * Отправка (`publishQueued`) пишет людям, и это неотменяемо. Поэтому она
 * идёт по расписанию ТОЛЬКО если включена в кабинете, и даже включённая
 * держится трёх ограничений:
 *
 *   — не больше PER_RUN ответов за прогон;
 *   — не больше PER_DAY за сутки;
 *   — одному автору не чаще раза в две недели (условие в запросе очереди).
 *
 * Пределы здесь ЖЁСТЧЕ, чем у площадки (она разрешает тысячу ответов в
 * сутки). Это не осторожность ради осторожности: сто ответов в час с
 * одного аккаунта — поведение рассылки, за которое аккаунт и теряют, а
 * терять его больно: он один, и второй будет без истории.
 *
 * ПАУЗА между ответами обязательна по той же причине, по которой она есть
 * в обходе house.kg: быстрая очередь запросов с одного адреса — это ровно
 * то, по чему чужая площадка отличает программу от человека.
 */

/** Сколько ответов отправляем за один прогон. */
export const PER_RUN = 15;

/** Сколько ответов отправляем за сутки. */
export const PER_DAY = 100;

/** Пауза между ответами. */
const PAUSE_MS = 4000;

/** Насколько назад смотрим в поиске. */
const WINDOW_DAYS = 3;

/** За сколько дней до конца срока продлеваем токен. */
const REFRESH_BEFORE_DAYS = 20;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Запросы к поиску.
 *
 * По одному запросу на намерение и язык, а не один общий: поиск Threads
 * ищет по ключевым словам, и «недвижимость Бишкек» не находит пост
 * «батир сатылат, Восток-5» — у них нет ни одного общего слова.
 *
 * Суточный предел поиска — 2200 запросов на аккаунт, а здесь их меньше
 * тридцати за прогон: запас почти стократный, и расширять список можно
 * свободно. Дорого стоит не запрос, а ОТВЕТ, и его пределы отдельные.
 */
export const QUERIES = [
  // Русский
  'продаю квартиру Бишкек',
  'куплю квартиру Бишкек',
  'сдаю квартиру Бишкек',
  'сниму квартиру Бишкек',
  'продаю дом Бишкек',
  'продаю участок',
  'аренда квартиры Бишкек',
  'недвижимость Бишкек',
  'ищу квартиру Бишкек',
  // Кыргызский. Запросов здесь больше, чем русских, и намеренно:
  // кыргызский пост русским запросом не находится вовсе — у них нет ни
  // одного общего слова, — а объявлений о жилье на кыргызском в Threads
  // не меньше, зато ответов под ними почти никто не пишет.
  //
  // По запросу на каждое намерение и каждый вид объекта: «батир сатылат»
  // («квартира продаётся») и «батир сатам» («продаю квартиру») — два
  // разных написания одного объявления, и человек пишет то, которое
  // привычно ему, а не нам.
  'батир сатылат',
  'батир сатам',
  'батир сатып алам',
  'батир арендага берилет',
  'батир ижарага берилет',
  'батир керек Бишкек',
  'батир издеп жатам',
  'күнүмдүк батир Бишкек',
  'үй сатылат',
  'үй сатып алам',
  'үй арендага берилет',
  'жер сатылат',
  'жер участок сатылат',
  'бөлмө арендага берилет',
  'дүкөн арендага берилет',
  'офис арендага берилет',
  'кыймылсыз мүлк Бишкек',
  'батир сатылат Ош',
];

export type ScanReport = {
  startedAt: string;
  /** Запросов отправлено. */
  queries: number;
  /** Постов пришло из поиска всего. */
  seen: number;
  /** Положено в очередь. */
  queued: number;
  /** Отсеяно разбором (не про недвижимость). */
  skipped: number;
  /** Уже было в базе. */
  known: number;
  /** Доступ не настроен — прогон ничего не сделал. */
  notConnected?: true;
  /** Чем ответила площадка, если отказала. */
  errors: string[];
};

export type PublishReport = {
  startedAt: string;
  /** Отправлено ответов. */
  replied: number;
  /** Попыток сорвалось. */
  failed: number;
  /** Сколько взято из очереди. */
  taken: number;
  /** Почему прогон не отправлял ничего. */
  held: string | null;
  errors: string[];
};

function pause(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Поиск: читаем чужое, складываем к себе.
 *
 * Отказ площадки по ОДНОМУ запросу не останавливает прогон: запросы
 * независимы, и из четырнадцати один может упереться в чужую ошибку.
 * Отказы собираются в отчёт — молчаливый пропуск превратил бы «нет права
 * на поиск» в «сегодня никто ничего не писал».
 */
/**
 * Тот ли это аккаунт.
 *
 * Токен живёт в базе и обновляется расписанием; подключить можно другой
 * аккаунт, а старые строки очереди останутся прежними. Ответ уходит
 * НЕОТМЕНЯЕМО и от чьего-то имени, поэтому перед поиском и перед
 * отправкой спрашиваем площадку, кому принадлежит токен, и сверяем с
 * тем, что записано. Несовпадение — остановка, а не предупреждение.
 *
 * Пока ник в базе не записан (старое подключение), сверять не с чем:
 * тогда пропускаем, но запоминать это как «проверено» не следует.
 */
async function wrongAccount(
  account: { access_token: string; user_id: string; username: string | null },
): Promise<string | null> {
  if (!account.username) return null;

  const who = await whoAmI(account.access_token);
  if (!who.ok) return `аккаунт не подтверждён: ${who.error}`;

  if (who.data.username && who.data.username !== account.username) {
    return `токен принадлежит @${who.data.username}, а в кабинете записан @${account.username}`;
  }
  return null;
}

export async function scanThreads(): Promise<ScanReport> {
  const startedAt = new Date().toISOString();
  const report: ScanReport = {
    startedAt, queries: 0, seen: 0, queued: 0, skipped: 0, known: 0, errors: [],
  };

  const account = await threadsAccount();
  if (!account) return { ...report, notConnected: true };

  const wrong = await wrongAccount(account);
  if (wrong) return { ...report, errors: [wrong] };

  const since = String(Math.floor((Date.now() - WINDOW_DAYS * DAY_MS) / 1000));

  for (const q of QUERIES) {
    report.queries++;
    const found = await searchThreads(account.access_token, q, { since, limit: 25 });

    if (!found.ok) {
      if (!report.errors.includes(found.error)) report.errors.push(found.error);
      continue;
    }

    for (const post of found.data) {
      report.seen++;
      const outcome = await saveFoundPost(post, account.username);
      if (outcome === 'added') report.queued++;
      else if (outcome === 'skipped') report.skipped++;
      else report.known++;
    }
  }

  return report;
}

/**
 * Отправка из очереди.
 *
 * `force` — ручная отправка из кабинета: она не смотрит на переключатель
 * самостоятельной работы, потому что человек, нажавший кнопку, и есть
 * решение. Суточный предел она соблюдает всё равно.
 */
export async function publishQueued(
  opts: { force?: boolean; limit?: number } = {},
): Promise<PublishReport> {
  const startedAt = new Date().toISOString();
  const report: PublishReport = {
    startedAt, replied: 0, failed: 0, taken: 0, held: null, errors: [],
  };

  const account = await threadsAccount();
  if (!account) return { ...report, held: 'аккаунт Threads не подключён' };

  if (!opts.force && account.autopost !== 1) {
    return { ...report, held: 'самостоятельная отправка выключена в кабинете' };
  }

  const wrong = await wrongAccount(account);
  if (wrong) return { ...report, held: wrong };

  // Суточный предел спрашиваем у самой площадки, а не считаем по своей
  // базе: ответы могли уйти и мимо нас (руками из приложения), и упереться
  // в чужой предел посреди очереди — значит получить отказ на каждом
  // оставшемся.
  const quota = await replyQuota(account.access_token, account.user_id);
  if (quota.ok && quota.data.cap !== null && quota.data.used >= quota.data.cap) {
    return { ...report, held: `суточный предел площадки исчерпан (${quota.data.used})` };
  }

  // Свой суточный предел — по своей базе. Он ниже чужого намеренно, и
  // проверяется отдельно: чужой счётчик о нашем правиле не знает.
  const sentToday = await repliedLastDay();
  const leftToday = PER_DAY - sentToday;
  if (leftToday <= 0) {
    return { ...report, held: `свой суточный предел исчерпан (${sentToday} из ${PER_DAY})` };
  }

  const limit = Math.min(opts.limit ?? PER_RUN, PER_RUN, leftToday);
  const queue = await queuedPosts(limit);
  report.taken = queue.length;

  for (const [i, post] of queue.entries()) {
    if (!post.reply_text) continue;
    if (i > 0) await pause(PAUSE_MS);

    const sent = await replyToPost(
      account.access_token, account.user_id, post.id, post.reply_text,
    );

    if (sent.ok) {
      await markReplied(post.id, sent.data.replyId);
      report.replied++;
      continue;
    }

    // Неизвестный исход — не отказ: повторять его нельзя, и прогон
    // останавливается сразу. Пока человек не посмотрит пост глазами, мы
    // не знаем, появился наш ответ под ним или нет.
    if (sent.unclear) {
      await markUnclear(post.id, sent.error);
      report.failed++;
      if (!report.errors.includes(sent.error)) report.errors.push(sent.error);
      report.held = `прогон остановлен: неясный исход отправки. ${sent.error}`;
      break;
    }

    await markFailed(post.id, sent.error);
    report.failed++;
    if (!report.errors.includes(sent.error)) report.errors.push(sent.error);

    // Отказ, который повторится на каждом следующем посте, останавливает
    // прогон: нет права, просроченный токен, исчерпанный предел. Иначе
    // пятнадцать строк уедут в `failed` по одной и той же причине, и
    // очередь придётся восстанавливать руками.
    if (/token|OAuth|permission|право|limit|предел/i.test(sent.error)) {
      report.held = `прогон остановлен после отказа: ${sent.error}`;
      break;
    }
  }

  return report;
}

/** Одно право: что проверяли, вышло ли, и что ответила площадка. */
export type Right = {
  name: string;
  /** Зачем оно нужно — чтобы по списку было видно, что отвалится без него. */
  why: string;
  ok: boolean;
  detail: string;
};

/**
 * Проверка прав токена: три запроса, по одному на каждое право.
 *
 * Зачем списком, а не по одному. Права выдаются при ВЫДАЧЕ токена, и
 * выбрать их надо все сразу; забытое право молчит до того дня, когда в
 * него упрётся работа. Так и вышло на боевом 3 декабря 2026: поиск
 * ответил «Application does not have permission for this action», и
 * тогда же стало ясно, что про остальные два права мы не знаем ничего.
 *
 * Проверка ТОЛЬКО ЧИТАЕТ. Право на публикацию проверяется запросом о
 * суточных пределах, а не пробным ответом под чужим постом: пробный
 * ответ нельзя отменить, а предел отвечает на тот же вопрос — пустит ли
 * площадка нас писать.
 */
export async function checkRights(): Promise<Right[]> {
  const account = await threadsAccount();
  if (!account) {
    return [{
      name: 'Аккаунт', why: 'без него не работает ничего',
      ok: false, detail: 'Аккаунт Threads не подключён.',
    }];
  }

  const rights: Right[] = [];

  const who = await whoAmI(account.access_token, account.user_id);
  rights.push({
    name: 'threads_basic',
    why: 'читать свой профиль; нужно для всех остальных вызовов',
    ok: who.ok,
    detail: who.ok ? `аккаунт @${who.data.username ?? account.user_id}` : who.error,
  });

  const quota = await replyQuota(account.access_token, account.user_id);
  rights.push({
    name: 'threads_content_publish + threads_manage_replies',
    why: 'писать ответы под постами; без них очередь никогда не уйдёт',
    ok: quota.ok,
    detail: quota.ok
      ? `ответов за сутки использовано ${quota.data.used}${quota.data.cap !== null ? ` из ${quota.data.cap}` : ''}`
      : quota.error,
  });

  const search = await searchThreads(account.access_token, 'квартира', { limit: 1 });
  rights.push({
    name: 'threads_keyword_search',
    why: 'искать чужие посты; без него очередь всегда пуста',
    ok: search.ok,
    detail: search.ok
      ? `поиск ответил, постов в пробной выдаче: ${search.data.length}`
      : search.error,
  });

  return rights;
}

/**
 * Проверка поиска: что площадка отвечает на один запрос прямо сейчас.
 *
 * Нужна для одного вопроса, на который иначе нельзя ответить: «выдача
 * пустая потому, что право на поиск не одобрено, или потому, что никто
 * ничего не писал?» Оба случая выглядят одинаково — ноль постов и ни
 * одной ошибки.
 *
 * Различить их можно так: поискать слово из СВОЕГО поста. Без одобрения
 * поиск ищет только по постам самого аккаунта — значит свои найдутся, а
 * чужие нет, и это ответ. Если не найдётся даже своё, дело не в
 * одобрении, а в запросе или в самом токене.
 *
 * Ничего не сохраняет и никому не пишет: только читает и показывает.
 */
export async function probeThreads(query: string): Promise<{
  count: number;
  authors: string[];
  mineOnly: boolean;
  window: string;
  codeChecked: number;
  codeMatched: number;
  error: string | null;
}> {
  const empty = {
    count: 0, authors: [], mineOnly: false, window: `${WINDOW_DAYS} дн.`,
    codeChecked: 0, codeMatched: 0,
  };

  const account = await threadsAccount();
  if (!account) return { ...empty, error: 'Аккаунт Threads не подключён.' };

  const found = await searchThreads(account.access_token, query, { limit: 10 });
  if (!found.ok) return { ...empty, error: found.error };

  const authors = [...new Set(found.data.map((p) => p.author ?? 'без автора'))];
  const ours = (account.username ?? '').toLowerCase();

  // Сходится ли короткий код ссылки с настоящим id поста.
  //
  // Пост, найденный руками, приходит к нам ссылкой, а площадке для ответа
  // нужен id. Выводить его из кода ссылки — догадка; здесь она проверяется
  // на постах, которые площадка отдала сама: у них есть и ссылка, и id.
  // Это единственное место, где догадку можно измерить, не трогая чужие
  // посты.
  let codeChecked = 0;
  let codeMatched = 0;
  for (const p of found.data) {
    const code = p.permalink ? readPostLink(p.permalink).code : null;
    if (!code) continue;
    codeChecked += 1;
    if (postIdFromCode(code) === p.id) codeMatched += 1;
  }

  return {
    count: found.data.length,
    authors,
    // Все найденные — наши собственные: признак того, что право на поиск
    // по публичным постам ещё не одобрено.
    mineOnly: found.data.length > 0 && authors.every((a) => a.toLowerCase() === ours),
    // Проверка смотрит БЕЗ ограничения по времени, в отличие от прогона:
    // «за три дня никто не писал» — тоже объяснение пустоты, и его надо
    // снять, прежде чем винить одобрение.
    window: 'без ограничения по времени',
    codeChecked,
    codeMatched,
    error: null,
  };
}

/** Один ответ по нажатию в кабинете. Проверку прав делает слой базы. */
export async function publishOne(id: string): Promise<{ replyId: string } | string> {
  const account = await threadsAccount();
  if (!account) return 'Аккаунт Threads не подключён.';

  const post = await queuedPost(id);
  if (!post) return 'Пост не найден.';
  if (post.state !== 'queued') return 'Этот пост уже не в очереди.';
  if (!post.reply_text) return 'У поста нет заготовленного ответа.';

  // Та же сверка, что и перед прогоном: ответ уходит от имени аккаунта,
  // и аккаунт должен быть тем, который записан в кабинете.
  const wrong = await wrongAccount(account);
  if (wrong) return `Отправка остановлена: ${wrong}`;

  const sent = await replyToPost(
    account.access_token, account.user_id, post.id, post.reply_text,
  );

  if (!sent.ok) {
    if (sent.unclear) {
      await markUnclear(post.id, sent.error);
      return `${sent.error}. Откройте пост и скажите в кабинете, появился ли ответ.`;
    }
    await markFailed(post.id, sent.error);
    return sent.error;
  }

  await markReplied(post.id, sent.data.replyId);
  return { replyId: sent.data.replyId };
}

/**
 * Продление токена.
 *
 * Долгий токен живёт 60 дней и продлевается только пока жив. Просроченный
 * не продлевается уже ничем — его заводят заново руками, а до этого
 * ответов не будет. Поэтому продлеваем заранее, за три недели до конца, и
 * делаем это в том же суточном прогоне: отдельное расписание ради одного
 * запроса раз в месяц — лишняя настройка, которую забудут.
 */
export async function refreshThreadsToken(): Promise<string> {
  const account = await threadsAccount();
  if (!account) return 'не подключён';

  const leftMs = Date.parse(account.expires_at) - Date.now();
  if (!Number.isFinite(leftMs)) return 'срок токена непонятен';
  if (leftMs <= 0) return 'токен просрочен — заведите заново в кабинете';
  if (leftMs > REFRESH_BEFORE_DAYS * DAY_MS) return 'продление пока не нужно';

  const fresh = await refreshToken(account.access_token);
  if (!fresh.ok) return `продление не удалось: ${fresh.error}`;

  await storeRefreshedToken(fresh.data.token, fresh.data.expiresIn);
  return 'токен продлён';
}
