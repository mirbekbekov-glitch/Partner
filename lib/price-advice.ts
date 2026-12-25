/**
 * Предложение по цене — счётом, а не ощущением.
 *
 * ЗАЧЕМ. Сейчас разговор о снижении выглядит так: агент звонит
 * собственнику и говорит «надо снижать». Собственник спрашивает
 * «почему», и ответить нечем — ощущение не предъявишь. Здесь собраны
 * числа, которые уже есть в базе, и из них складывается фраза, которую
 * можно произнести вслух: за сколько дней сколько показов, по каким
 * ценам стоят похожие, сколько заявок подходит.
 *
 * МОДЕЛИ ЗДЕСЬ НЕТ И НЕ БУДЕТ — по той же причине, что и в
 * lib/market/valuation.ts: число, названное моделью, нечем защитить
 * перед собственником. Всё, что ниже, — арифметика, которую можно
 * пересчитать на бумаге.
 *
 * И ГЛАВНОЕ: МОЛЧАНИЕ — ТОЖЕ ОТВЕТ. Совет «снизьте» выдаётся, только
 * когда для него есть основание. Объявление, висящее три дня, ничего о
 * цене не говорит; рынок без сопоставимых — тоже. В таких случаях здесь
 * написано, чего не хватает, а не придумано указание.
 */

/** Сколько минорных единиц в основной. То же, что в lib/db/money.ts. */
const MINOR = 100;

/**
 * Сколько дней объявление должно провисеть, прежде чем по нему можно
 * судить о цене.
 *
 * Аренда и продажа живут в разном темпе: квартиру снимают за неделю-две,
 * а продажа и за месяц не показатель. Судить о продаже по двум неделям —
 * значит советовать снижение каждому второму объявлению.
 */
export const RIPE_DAYS = { rent: 14, sale: 30 } as const;

/** Ниже этого не советуем: это уже не поправка цены, а другой разговор. */
const MAX_CUT = 0.15;

/** Насколько цена должна отличаться от рынка, чтобы об этом стоило говорить. */
const MARKET_GAP = 5;

export type Evidence = {
  dealType: 'rent' | 'sale';
  /** Цена в минорных единицах и её валюта. */
  priceMinor: number;
  /** Дней с публикации; null — не опубликован. */
  days: number | null;
  /** Просмотры объявления за последнюю неделю. */
  views: number;
  /** Записанных показов. */
  showings: number;
  /** Открытых заявок, которым объект подходит целиком. */
  fits: number;
  /** Сколько из них назвали бюджет — то есть о скольких речь при разговоре о цене. */
  fitsWithBudget: number;
  /**
   * Заявки, где сошлось всё, кроме бюджета, и объект им дорог. Цена —
   * наибольший бюджет в этой группе: столько готовы платить прямо
   * сейчас.
   */
  tooDear: { count: number; topBudgetMinor: number } | null;
  /** Рынок: насколько цена выше (плюс) или ниже (минус) середины. */
  market: { awayPercent: number; midMinor: number; count: number } | null;
};

export type Advice = {
  /** Что делать: снизить до цены, держать или рано судить. */
  verdict: 'cut' | 'hold' | 'early' | 'unknown';
  /** Куда снижать, в минорных единицах. Только при verdict = 'cut'. */
  priceMinor?: number;
  /** Почему — то, что агент скажет собственнику. Каждая строка проверяема. */
  reasons: string[];
};

/**
 * Округление предложенной цены.
 *
 * «92 000» звучит как решение, «91 847» — как ошибка счёта, и
 * собственник справедливо спросит, откуда такая точность. Шаг
 * выбирается от величины, а не от валюты: сомовая аренда и долларовая
 * продажа отличаются в тысячи раз, и один шаг для них не годится.
 */
export function roundPrice(minor: number): number {
  const major = minor / MINOR;
  const step = major >= 100_000 ? 1000 : major >= 10_000 ? 500 : major >= 1000 ? 50 : 10;
  return Math.round(major / step) * step * MINOR;
}

export function priceAdvice(e: Evidence): Advice {
  const reasons: string[] = [];

  // Что видно по объявлению — говорится всегда, даже когда советовать
  // нечего: это и есть ответ на «что с объектом происходит».
  if (e.days !== null) reasons.push(`в продаже ${e.days} ${dayWord(e.days)}`);
  if (e.views > 0) reasons.push(`просмотров за неделю: ${e.views}`);
  if (e.showings > 0) reasons.push(`показов записано: ${e.showings}`);
  // С оговоркой о бюджете: «подходит 167 заявок» без неё звучит как
  // очередь из покупателей, а у большинства заполнено одно условие, и
  // «подходит» значит лишь «не противоречит».
  if (e.fits > 0) {
    reasons.push(`подходит ${e.fits} ${reqWord(e.fits)} из базы`
      + (e.fitsWithBudget === 0 ? ' (бюджет не назван ни в одной)'
        : e.fitsWithBudget < e.fits ? ` (бюджет назван в ${e.fitsWithBudget})` : ''));
  }
  if (e.market) {
    reasons.push(e.market.awayPercent === 0
      ? `цена в рынке — по ${e.market.count} похожим объявлениям`
      : `цена ${Math.abs(e.market.awayPercent)}% ${e.market.awayPercent > 0 ? 'выше' : 'ниже'}`
        + ` рынка — по ${e.market.count} похожим объявлениям`);
  }

  const ripe = RIPE_DAYS[e.dealType];
  if (e.days === null) return { verdict: 'unknown', reasons };
  if (e.days < ripe) {
    reasons.push(`о цене рано судить: ${e.dealType === 'rent' ? 'аренду' : 'продажу'}`
      + ` смотрят дольше — ${ripe} ${dayWord(ripe)}`);
    return { verdict: 'early', reasons };
  }

  // Две причины снизить, и обе — числа, а не мнение. Рынок: похожие
  // стоят дешевле. Спрос: есть люди, которым объект подходит весь,
  // кроме цены.
  const candidates: number[] = [];
  if (e.market && e.market.awayPercent >= MARKET_GAP) candidates.push(e.market.midMinor);
  if (e.tooDear) candidates.push(e.tooDear.topBudgetMinor);

  if (candidates.length === 0) {
    reasons.push(e.market
      ? 'снижать не за чем: цена не выше рынка'
      : 'сравнить не с чем: похожих объявлений в индексе нет');
    return { verdict: e.market ? 'hold' : 'unknown', reasons };
  }

  // Берём БОЛЬШУЮ из подсказок, а не меньшую: это предложение, а не
  // распродажа. И не ниже предела — снижение на четверть обсуждают с
  // собственником голосом, а не показывают ему в карточке.
  const floor = Math.round(e.priceMinor * (1 - MAX_CUT));
  const target = roundPrice(Math.max(Math.max(...candidates), floor));
  if (target >= e.priceMinor) {
    reasons.push('снижать не за чем: цена уже ниже этих ориентиров');
    return { verdict: 'hold', reasons };
  }

  if (e.tooDear && e.tooDear.topBudgetMinor >= target) {
    reasons.push(`по этой цене объект попадёт ещё в ${e.tooDear.count}`
      + ` ${reqWord(e.tooDear.count)}: там сошлось всё, кроме бюджета`);
  }

  // Отдельная подсказка о том, что дело может быть НЕ в цене. Смотрят,
  // но не приходят — вопрос к фотографиям и тексту, и снижение его не
  // решит; молчать об этом нельзя, раз цифры это показывают.
  if (e.views >= 20 && e.showings === 0) {
    reasons.push('смотрят, но не приходят: дело может быть в фотографиях и тексте, а не в цене');
  }

  return { verdict: 'cut', priceMinor: target, reasons };
}

function dayWord(n: number): string {
  const ten = n % 100;
  if (ten >= 11 && ten <= 14) return 'дней';
  const one = n % 10;
  if (one === 1) return 'день';
  if (one >= 2 && one <= 4) return 'дня';
  return 'дней';
}

function reqWord(n: number): string {
  const ten = n % 100;
  if (ten >= 11 && ten <= 14) return 'заявок';
  const one = n % 10;
  if (one === 1) return 'заявку';
  if (one >= 2 && one <= 4) return 'заявки';
  return 'заявок';
}
