import Link from 'next/link';
import {
  requirementList, requirementStageCounts, type RequirementListItem,
} from '@/lib/db/cabinet';
import { Board } from './Board';

export const metadata = { title: 'Воронки' };

const BASE = '/cabinet/funnels';

/**
 * Воронки спроса.
 *
 * Снять и купить — разная работа и разные деньги, поэтому две доски, а
 * не одна с признаком в карточке: смешанная заставляла бы каждый раз
 * отделять одно от другого глазами.
 *
 * Предложения (сдать, продать) здесь пока нет: у мандата в схеме всего
 * четыре состояния, и этапов «осмотр» и «без договора» среди них нет.
 * Показать их доской — значит придумать этапы, которых база не знает.
 */
const FUNNELS: [FunnelKey, string][] = [
  ['rent', 'Снять в аренду'],
  ['sale', 'Покупка'],
];

type FunnelKey = 'rent' | 'sale';

/** Доска держит этапы целиком, поэтому берёт больше одной страницы. */
const BOARD_SIZE = 200;

/** Этапы, которых на доске нет: у них своя подпись под ней. */
const DONE: [string, string][] = [
  ['closed', 'закрыто'],
  ['lost', 'потеряно'],
];

export default async function Funnels({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const asked = typeof sp.deal === 'string' ? sp.deal : null;
  const funnel: FunnelKey = asked === 'sale' ? 'sale' : 'rent';

  let rows: RequirementListItem[] = [];
  let total = 0;
  let counts: Record<string, number> = {};
  let perFunnel: Record<FunnelKey, Record<string, number>> = { rent: {}, sale: {} };
  let error: string | null = null;

  try {
    const [listed, stages, rent, sale] = await Promise.all([
      requirementList({ deal: funnel, perPage: BOARD_SIZE, sort: 'status' }),
      requirementStageCounts(funnel),
      requirementStageCounts('rent'),
      requirementStageCounts('sale'),
    ]);
    rows = listed.rows;
    total = listed.total;
    counts = stages;
    perFunnel = { rent, sale };
  } catch (e) {
    error = e instanceof Error ? e.message : 'Не удалось загрузить воронки.';
  }

  const sum = (c: Record<string, number>) =>
    Object.values(c).reduce((a, b) => a + b, 0);

  return (
    <>
      <h1>Воронки</h1>
      <p className="sub">
        Потребность идёт по этапам до подбора, из которого рождается сделка.
        Перетащите карточку или воспользуйтесь кнопками на ней.
      </p>

      {/* Воронка своим рядом, над доской: она отвечает «чей спрос», а не
          «как показать». */}
      <nav className="tabs" aria-label="Воронка">
        {FUNNELS.map(([key, label]) => (
          <Link
            key={key}
            href={key === 'rent' ? BASE : `${BASE}?deal=${key}`}
            className="tab"
            aria-current={funnel === key ? 'page' : undefined}
          >
            {label} <span className="key">{sum(perFunnel[key])}</span>
          </Link>
        ))}
      </nav>

      {error ? <p className="error">{error}</p> : null}

      {!error && total > BOARD_SIZE ? (
        <p className="sub">
          На доске первые {BOARD_SIZE} из {total}. Остальные — в разделе{' '}
          <Link href={`/cabinet/requirements?deal=${funnel}`}>Потребности</Link>.
        </p>
      ) : null}

      <Board rows={rows} />

      {/* Завершённые этапы на доске не показываются, но молчать о них
          нельзя: иначе воронка выглядит пустее, чем была работа. */}
      <p className="sub">
        {DONE.map(([key, label], i) => (
          <span key={key}>
            {i ? ' · ' : null}
            {label}: {counts[key] ?? 0}
          </span>
        ))}
        {' · '}
        <Link href={`/cabinet/requirements?deal=${funnel}&status=lost`}>
          разобрать потерянные
        </Link>
      </p>
    </>
  );
}
