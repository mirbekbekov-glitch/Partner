import Link from 'next/link';
import {
  requirementList, requirementStageCounts, supplyList, supplyStageCounts,
  type RequirementListItem, type SupplyListItem,
} from '@/lib/db/cabinet';
import { Board } from './Board';
import { SupplyBoard } from './SupplyBoard';
import { currentAgent } from '@/lib/db/session';

export const metadata = { title: 'Воронки' };

const BASE = '/cabinet/funnels';

/**
 * Четыре воронки — те же, по которым работа идёт на деле.
 *
 * Спрос и предложение разведены не ради симметрии: это разные стороны
 * рынка и разная работа. В спросе ведут клиента до подбора, в
 * предложении — собственника до договора. Смешанная доска заставляла бы
 * каждый раз отделять одно от другого глазами.
 *
 * Порядок повторяет привычный по Битриксу: снять, сдать, купить, продать.
 */
const FUNNELS = [
  { key: 'rent_in', label: 'Снять в аренду', side: 'demand', deal: 'rent' },
  { key: 'rent_out', label: 'Сдать в аренду', side: 'supply', deal: 'rent' },
  { key: 'buy', label: 'Покупка', side: 'demand', deal: 'sale' },
  { key: 'sell', label: 'Продажа', side: 'supply', deal: 'sale' },
] as const;

type FunnelKey = (typeof FUNNELS)[number]['key'];

/** Доска держит этапы целиком, поэтому берёт больше одной страницы. */
const BOARD_SIZE = 200;

/** Этапы вне доски: у каждой стороны свои. */
const DONE = {
  demand: [['closed', 'закрыто'], ['lost', 'потеряно']],
  supply: [['done', 'сдано или продано'], ['lost', 'потеряно']],
} as const;

const sum = (c: Record<string, number>) =>
  Object.values(c).reduce((a, b) => a + b, 0);

export default async function Funnels({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const asked = typeof sp.f === 'string' ? sp.f : null;
  const current = FUNNELS.find((f) => f.key === asked) ?? FUNNELS[0];
  const q = (typeof sp.q === 'string' ? sp.q : '').trim();
  // Админ двигает карточки коллег: так разрешает слой доступа, и доска
  // не должна быть строже него.
  const me = await currentAgent();
  const isAdmin = me?.role === 'admin';

  let demandRows: RequirementListItem[] = [];
  let supplyRows: SupplyListItem[] = [];
  let total = 0;
  let counts: Record<string, number> = {};
  let tallies: Record<FunnelKey, number> = {
    rent_in: 0, rent_out: 0, buy: 0, sell: 0,
  };
  let error: string | null = null;

  try {
    // Подписи вкладок считаются всегда: воронка, в которую не заходили,
    // обязана сказать, сколько в ней работы, иначе её не откроют.
    const [tabs, board] = await Promise.all([
      Promise.all(FUNNELS.map((f) => (f.side === 'demand'
        ? requirementStageCounts(f.deal)
        : supplyStageCounts(f.deal)))),
      current.side === 'demand'
        ? requirementList({ deal: current.deal, perPage: BOARD_SIZE, sort: 'status', q })
        : supplyList(current.deal, BOARD_SIZE, q),
    ]);

    FUNNELS.forEach((f, i) => { tallies[f.key] = sum(tabs[i]); });
    counts = tabs[FUNNELS.indexOf(current)];

    if (current.side === 'demand') {
      const page = board as Awaited<ReturnType<typeof requirementList>>;
      demandRows = page.rows;
      total = page.total;
    } else {
      supplyRows = board as SupplyListItem[];
      total = supplyRows.length;
    }
  } catch (e) {
    error = e instanceof Error ? e.message : 'Не удалось загрузить воронки.';
  }

  const more = current.side === 'demand'
    ? '/cabinet/requirements'
    : '/cabinet/objects';

  return (
    <>
      <h1>Воронки</h1>
      <p className="sub">
        Спрос идёт до подбора, из которого рождается сделка. Предложение — до
        договора с собственником. Перетащите карточку или нажмите кнопку на ней.
      </p>

      {/* ПОИСК ПО ДОСКЕ. Карточек на доске сотни, и до сих пор нужную
          искали глазами по колонкам: доска не умела искать вовсе.
          Ищет по тому же, по чему списки, — адрес и текст заявки, имя
          и номер клиента или собственника, — и по тому же предикату
          видимости: чужого клиента по номеру не найти и здесь.

          Форма несёт воронку скрытым полем: иначе поиск с вкладки
          «Продажа» выбрасывал бы на первую вкладку. */}
      <form className="filters" method="get">
        <input type="hidden" name="f" value={current.key} />
        <label className="fld">
          <span>Поиск по доске</span>
          <input
            name="q"
            type="search"
            placeholder="адрес, имя, 0555…"
            defaultValue={q}
          />
        </label>
        <button type="submit">Найти</button>
        {q ? (
          <a className="btn ghostlink" href={`/cabinet/funnels?f=${current.key}`}>
            Сбросить
          </a>
        ) : null}
      </form>

      {q ? (
        <p className="sub">
          Найдено {total}. Счётчики на вкладках и в колонках считают всю
          воронку, а не найденное: иначе поиск выглядел бы как исчезновение
          работы.
        </p>
      ) : null}

      <nav className="tabs" aria-label="Воронка">
        {FUNNELS.map((f) => (
          <Link
            key={f.key}
            href={f.key === FUNNELS[0].key ? BASE : `${BASE}?f=${f.key}`}
            className="tab"
            aria-current={current.key === f.key ? 'page' : undefined}
          >
            {f.label} <span className="key">{tallies[f.key]}</span>
          </Link>
        ))}
      </nav>

      {error ? <p className="error">{error}</p> : null}

      {!error && total >= BOARD_SIZE ? (
        <p className="sub">
          На доске первые {BOARD_SIZE}. Остальные — в разделе{' '}
          <Link href={more}>{current.side === 'demand' ? 'Потребности' : 'Объекты'}</Link>.
        </p>
      ) : null}

      {current.side === 'demand'
        ? <Board rows={demandRows} isAdmin={isAdmin} />
        : <SupplyBoard rows={supplyRows} isAdmin={isAdmin} />}

      {/* Завершённые этапы на доске не показываются, но молчать о них
          нельзя: иначе воронка выглядит пустее, чем была работа. */}
      <p className="sub">
        {DONE[current.side].map(([key, label], i) => (
          <span key={key}>
            {i ? ' · ' : null}
            {label}: {counts[key] ?? 0}
          </span>
        ))}
      </p>
    </>
  );
}
