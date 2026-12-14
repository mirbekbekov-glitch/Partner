import { threadsCounts, threadsHistory, threadsQueue, threadsStatus } from '@/lib/db/threads';
import { PER_DAY, PER_RUN, QUERIES } from '@/lib/threads/run';
import { AUTHOR_COOLDOWN_DAYS } from '@/lib/db/threads';
import { ConnectForm } from './ConnectForm';
import { Controls } from './Controls';
import { PostRow } from './PostRow';
import { Probe } from './Probe';
import { Peek } from './Peek';
import { ByHand } from './ByHand';
import { Rights } from './Rights';
import { OauthStart } from './OauthStart';
import { siteUrl } from '@/lib/site';
import { CALLBACK_PATH } from '@/lib/threads/oauth';

export const metadata = { title: 'Threads' };
export const dynamic = 'force-dynamic';

/**
 * Threads: что нашли и что ответим.
 *
 * Страница устроена сверху вниз по порядку решений: сначала есть ли доступ,
 * потом рычаги, потом очередь на проверку, потом журнал отправленного.
 *
 * Проверка «только админ» стоит и здесь, и в слое базы. Здесь — чтобы
 * обычный агент не увидел кнопку, которая ему откажет; отказ перехватывается
 * и показывается строкой, как на соседних админских страницах.
 */
export default async function ThreadsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Возврат из окна авторизации приходит сюда строкой в адресе: сам
  // обработчик возврата страницы не рисует, он только записывает и ведёт
  // обратно.
  const params = await searchParams;
  const said = params.threads;
  const notice = typeof said === 'string' ? said : null;
  // Фильтр очереди по виду сделки: агенту по аренде не нужны покупатели.
  const dealParam = typeof params.deal === 'string' && params.deal in DEALS ? params.deal : null;
  let status;
  let counts;
  let queue;
  let history;

  try {
    status = await threadsStatus();
    counts = await threadsCounts();
    queue = await threadsQueue(100);
    history = await threadsHistory(20);
  } catch (e) {
    return (
      <>
        <h1>Threads</h1>
        <p className="error">{e instanceof Error ? e.message : 'Страница недоступна.'}</p>
      </>
    );
  }

  return (
    <>
      <h1>Threads</h1>
      <p className="sub">Посты о недвижимости и наши ответы под ними</p>

      {notice
        ? <p className={notice.startsWith('Подключено') ? 'key' : 'error'}>{notice}</p>
        : null}

      <div className="card stack">
        <p className="row">
          <span className="key">Аккаунт</span>
          <span>{status.connected ? (status.username ? `@${status.username}` : status.user_id) : 'не подключён'}</span>
        </p>
        {status.connected ? (
          <>
            <p className="row">
              <span className="key">Токен действует</span>
              <span>
                {status.expires_at?.slice(0, 10)}
                {status.days_left !== null ? ` (осталось ${status.days_left} дн.)` : ''}
              </span>
            </p>
            <p className="row">
              <span className="key">Самостоятельная отправка</span>
              <span>{status.autopost ? 'включена' : 'выключена'}</span>
            </p>
            <p className="row">
              <span className="key">Ответов за сутки</span>
              <span>{counts.repliedToday} из {PER_DAY}</span>
            </p>
          </>
        ) : null}

        {status.connected && status.days_left !== null && status.days_left <= 0 ? (
          <p className="error">
            Токен просрочен. Продлить его уже нельзя — заведите доступ заново,
            иначе поиск и ответы работать не будут.
          </p>
        ) : null}

        {status.connected ? (
          <Controls autopost={status.autopost} queued={counts.queued} />
        ) : (
          <p className="key">
            Пока доступ не подключён, прогон по расписанию ничего не делает и
            никому не пишет: отчёт честно говорит «не подключён».
          </p>
        )}
      </div>

      {/*
        Проверки доступа убраны под «подробности»: они нужны, когда
        что-то не работает, а в обычный день занимают место перед
        очередью — тем самым, ради чего страницу и открывают. Нативный
        <details>: закрытое содержимое не грузится глазами, но остаётся
        в разметке и ищется поиском по странице.
      */}
      {status.connected ? (
        <div className="card">
          <details className="more">
            <summary>Проверки доступа</summary>
            <div className="stack">
              <p className="key">Права токена</p>
              <p>
                Три права, и каждое отвечает за своё: читать профиль, писать
                ответы, искать чужие посты. Выдаются они разом при выдаче
                токена, поэтому проверяются тоже разом — забытое право молчит
                до того дня, когда в него упрётся работа.
              </p>
              <Rights />

              <p className="key">Проверка поиска</p>
              <p>
                Пустая выдача и неодобренное право на поиск выглядят одинаково:
                ноль постов и ни одной ошибки. Поищите слово из своего
                собственного поста — если найдётся только оно, значит по чужим
                постам поиск ещё не ищет.
              </p>
              <Probe />

              <p className="key">Что видно на странице без входа</p>
              <p>
                Официальный поиск по чужим постам закрыт до одобрения Meta.
                Эта проверка смотрит на обычную страницу Threads глазами
                нашего сервера: есть ли в ней тексты постов или пустая
                оболочка, которую заполняет браузер. Нужна для одного
                решения — можно ли вообще собирать посты со страниц.
              </p>
              <Peek />
            </div>
          </details>
        </div>
      ) : null}

      {status.connected ? (
        <div className="card stack">
          <p className="key">Добавить пост руками</p>
          <p>
            Пока поиск по чужим постам не одобрен, находить их приходится
            глазами. Вставьте ссылку на пост и его текст — он ляжет в очередь
            с готовым ответом. Отправить такой ответ через площадку нельзя:
            она не даёт id чужого поста, а без него отказывает. Поэтому
            ответ вы ставите сами — кабинет готовит текст, вы открываете пост
            и отправляете. Когда поиск одобрят, очередь начнёт наполняться
            сама и отправка пойдёт без вас.
          </p>
          <ByHand />
        </div>
      ) : null}

      <div className="card stack">
        <p className="key">Доступ</p>
        <p>
          Права в Threads выдаются вместе с токеном, и добавить их потом
          нельзя — нужен новый токен. Поэтому подключаться лучше через окно
          авторизации: оно просит все права списком, и забыть что-то в нём
          нечем.
        </p>
        <OauthStart redirectUri={siteUrl(CALLBACK_PATH)} />
      </div>

      <div className="card stack">
        <p className="key">Доступ токеном, вручную</p>
        <p className="key">
          Запасной путь — если токен уже выдан где-то ещё. Права у такого
          токена те, что были отмечены при его выдаче, и проверить их можно
          только списком выше.
        </p>
        <ConnectForm connected={status.connected} />
      </div>

      <div className="card stack">
        <p className="key">Как это работает</p>
        <p>
          Раз в сутки площадка ищет в Threads свежие посты по {QUERIES.length} запросам
          на русском и кыргызском, разбирает их и складывает подходящие в
          очередь. Подходящий пост — тот, где есть И объект (квартира, батир,
          участок), И намерение (продаю, сатылат, сниму). Одного признака
          недостаточно: «продаю Камри» и «квартира красивая» — не наши посты.
        </p>
        <p>
          Ответ пишется на языке поста и зависит от того, что человеку нужно:
          продавцу — покупатель, тому, кто ищет жильё, — варианты. В каждом
          ответе две ссылки: заявка на сайте и группа в Telegram.
        </p>
        <p className="key">
          Ограничения: до {PER_RUN} ответов за прогон, до {PER_DAY} в сутки, одному
          автору не чаще раза в {AUTHOR_COOLDOWN_DAYS} дней. Площадка разрешает
          больше — предел наш, потому что сотня ответов в час выглядит как
          рассылка, и за это теряют аккаунт.
        </p>
      </div>

      <h2>Очередь ({counts.queued})</h2>
      {queue.length > 0 ? (
        <p className="row" style={{ gap: '.75rem', flexWrap: 'wrap' }}>
          {dealParam ? <a href="?">Все ({queue.length})</a> : <strong>Все ({queue.length})</strong>}
          {Object.entries(DEALS).map(([key, label]) => {
            const n = queue.filter((p) => p.deal === key).length;
            return dealParam === key
              ? <strong key={key}>{label} ({n})</strong>
              : <a key={key} href={`?deal=${key}`}>{label} ({n})</a>;
          })}
        </p>
      ) : null}
      {queue.length === 0 ? (
        <p className="key">
          Очередь пуста. Либо постов ещё не искали, либо все найденные уже
          разобраны: мимо — {counts.skipped}, отвечено — {counts.replied}.
        </p>
      ) : (
        queue
          .filter((p) => !dealParam || p.deal === dealParam)
          .map((p) => <PostRow key={p.id} post={p} />)
      )}

      <h2>Отправленное ({counts.replied}{counts.failed ? `, сорвалось ${counts.failed}` : ''})</h2>
      {history.length === 0
        ? <p className="key">Ответов пока не было.</p>
        : history.map((p) => <PostRow key={p.id} post={p} done />)}
    </>
  );
}

/**
 * Виды сделки словами агента. «Аренда» — тот, кто ищет снять, «сдача» —
 * тот, кто сдаёт: так их называют в работе, и так их просили разделить.
 */
const DEALS: Record<string, string> = {
  sale: 'Продажа', buy: 'Покупка', rent_out: 'Сдача', rent_want: 'Аренда (ищут)',
};
