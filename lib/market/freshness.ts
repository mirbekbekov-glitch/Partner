/**
 * Скоринг свежести объявления: признаками, названными словами.
 *
 * ЗАЧЕМ. Агент идёт с выборкой аналогов к собственнику, и там решает не
 * медиана, а то, насколько живы объявления, по которым она посчитана.
 * «Висит четыре месяца и дважды дешевело» — это довод, который агент
 * повторяет вслух. «Свежесть: 0.73» повторить нельзя.
 *
 * ПОЭТОМУ ЗДЕСЬ НЕТ ОДНОГО ЧИСЛА. Признаки возвращаются списком, каждый
 * со своим текстом, и показываются все. Балл свернул бы «новое, но уже
 * подешевело» и «старое, но поднимают» в одну цифру, по которой нельзя
 * ни понять рынок, ни спорить с собственником.
 *
 * ГЛАВНАЯ ЧЕСТНОСТЬ ЗДЕСЬ — ОТКУДА ИЗВЕСТЕН СРОК. Дата публикации стоит
 * на странице объявления, и её мы читаем. Но у большинства строк её нет:
 * ходить за ней для каждой — сорокакратный трафик. Остаётся дата, когда
 * объявление впервые попалось НАШЕМУ обходу, а это совсем другое: обход
 * начался в конце ноября 2026, и объявление, впервые увиденное два дня
 * назад, может висеть год. Поэтому «новое объявление» ставится ТОЛЬКО по
 * дате публикации, а по своему обходу говорится ровно то, что известно:
 * «впервые увидели N дн. назад».
 */

export type FreshRow = {
  /** Дата публикации со страницы объявления. Нет — null. */
  postedAt: string | null;
  /** Когда объявление впервые попалось нашему обходу. */
  firstSeenAt: string | null;
  /** Когда объявление в последний раз поднимали. */
  bumpedAt: string | null;
  /** На сколько процентов цена ниже первой известной. 0 — не снижалась. */
  dropPercent: number;
  /** На сколько процентов выше первой известной. 0 — не поднималась. */
  risePercent: number;
  /** Объявление пропало из выдачи. */
  goneAt?: string | null;
};

/**
 * Что признак значит для разговора:
 * - 'good' — повод торговаться или звонить сейчас;
 * - 'warn' — осторожно: данные старые или объявления уже нет;
 * - 'plain' — просто факт.
 */
export type Tone = 'good' | 'warn' | 'plain';

export type Mark = { text: string; tone: Tone };

function daysSince(at: string | null | undefined, nowMs: number): number | null {
  if (!at) return null;
  const ms = nowMs - Date.parse(at);
  return Number.isFinite(ms) ? Math.max(0, Math.floor(ms / (24 * 3600_000))) : null;
}

/** «сегодня» / «вчера» / «N дн. назад». */
function when(days: number): string {
  if (days <= 0) return 'сегодня';
  if (days === 1) return 'вчера';
  return `${days} дн. назад`;
}

/** Новым объявление считается первые три дня: дальше это уже не новость. */
const NEW_DAYS = 3;
/** Месяц на рынке — норма; с этого срока «висит» становится признаком. */
const HANGING_DAYS = 30;
/** Три месяца — уже усталость продавца, и это стоит отметить резче. */
const LONG_DAYS = 90;

/**
 * Признаки свежести, от самого говорящего к самому слабому.
 *
 * Порядок не косметика: агент читает первые два и останавливается, и
 * первым должно стоять то, с чем он пойдёт к собственнику. Снижение
 * цены сильнее срока, срок сильнее поднятия.
 */
export function freshness(row: FreshRow, nowMs: number): Mark[] {
  const marks: Mark[] = [];

  if (row.goneAt) {
    // Снятое объявление — не «несвежее», а другое событие: цену по нему
    // больше не проверить, и в доводе оно годится лишь как «продали».
    marks.push({ text: 'снято с площадки', tone: 'warn' });
  }

  if (row.dropPercent > 0) {
    marks.push({ text: `цена снижалась на ${row.dropPercent}%`, tone: 'good' });
  } else if (row.risePercent > 0) {
    marks.push({ text: `цена поднималась на ${row.risePercent}%`, tone: 'plain' });
  }

  const postedDays = daysSince(row.postedAt, nowMs);
  if (postedDays !== null) {
    if (postedDays <= NEW_DAYS) {
      marks.push({ text: 'новое объявление', tone: 'good' });
    } else if (postedDays >= LONG_DAYS) {
      marks.push({ text: `висит ${postedDays} дн.`, tone: 'warn' });
    } else if (postedDays >= HANGING_DAYS) {
      marks.push({ text: `висит ${postedDays} дн.`, tone: 'plain' });
    } else {
      marks.push({ text: `подано ${when(postedDays)}`, tone: 'plain' });
    }
  } else {
    const seenDays = daysSince(row.firstSeenAt, nowMs);
    if (seenDays !== null) {
      // Ровно то, что известно: это наш обход, а не публикация.
      marks.push({ text: `впервые увидели ${when(seenDays)}`, tone: 'plain' });
    }
  }

  const bumpDays = daysSince(row.bumpedAt, nowMs);
  if (bumpDays !== null) {
    marks.push({
      text: `обновлено ${when(bumpDays)}`,
      tone: bumpDays <= 1 ? 'good' : bumpDays >= LONG_DAYS ? 'warn' : 'plain',
    });
  } else {
    marks.push({ text: 'об обновлении данных нет', tone: 'plain' });
  }

  return marks;
}

/** Признаки одной строкой — для таблицы, где колонка узкая. */
export function freshnessLine(row: FreshRow, nowMs: number): string {
  return freshness(row, nowMs).map((m) => m.text).join(' · ');
}
