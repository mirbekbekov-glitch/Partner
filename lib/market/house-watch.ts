import 'server-only';
import { all, now, run } from '@/lib/db/sql';
import { HOUSE_SOURCE } from '@/lib/db/house-import';
import { fetchListing, listingVerdict } from './house-kg';

/**
 * Сверка наших объектов с их объявлениями на house.kg.
 *
 * ЗАЧЕМ. Объект сдали, объявление на площадке сняли, а у нас он ещё неделю
 * стоит на сайте — и клиент звонит впустую. То же с ценой: там поправили,
 * у нас нет.
 *
 * ТОЛЬКО СМОТРИТ. Ни снять объект, ни поменять цену сверка не вправе:
 * снятое там могло просто выйти по сроку, а верной может быть наша цена.
 * Кабинет показывает расхождение, решает агент.
 *
 * Порциями на частом расписании, как и поимённая проверка рынка: полсотни
 * медленных страниц чужого сайта за один вызов не прочитать.
 */
export const HOUSE_CHECKS_PER_RUN = 6;

/** Раз в сутки с запасом: ровно 24 часа сдвигали бы сверку каждый день. */
const EVERY_HOURS = 20;

/** Дольше страницу не ждём: рядом стоят другие дела прогона. */
const TIMEOUT_MS = 20_000;

const PREFIX = 'hk-';

export type HouseOffer = {
  usd: number | null;
  kgs: number | null;
  /** Валюта, в которой цену назначил продавец. */
  currency: 'USD' | 'KGS' | null;
};

/**
 * Цена со страницы объявления, в копейках.
 *
 * Из данных, по которым площадка рисует страницу: в разметке для
 * поисковиков цена всегда в сомах, и доллары пришлось бы восстанавливать
 * по курсу. Рядом лежат похожие объявления, поэтому читаем только кусок
 * от имени своего и до имени следующего.
 */
export function offerOf(html: string, sourceId: string): HouseOffer {
  const flat = html.replace(
    /"\]\)<\/script>\s*<script[^>]*>self\.__next_f\.push\(\[1,"/g, '',
  );
  const none: HouseOffer = { usd: null, kgs: null, currency: null };
  const from = flat.indexOf(`\\"slug\\":\\"${sourceId}\\"`);
  if (from < 0) return none;
  const rest = flat.slice(from + 10, from + 30_000);
  const next = rest.search(/\\"slug\\":\\"[0-9a-z]+-\d+\\"/);
  const part = next < 0 ? rest : rest.slice(0, next);

  const list = part.match(/\\"prices\\":\[(.*?)\]/)?.[1] ?? '';
  const price = (id: number): number | null => {
    const v = list.match(new RegExp(`\\\\"id\\\\":${id},\\\\"price\\\\":(\\d+(?:\\.\\d+)?)`));
    return v ? Math.round(Number(v[1]) * 100) : null;
  };
  const code = part.match(/\\"currency_id\\":(\d)/)?.[1];
  return {
    kgs: price(1), usd: price(2),
    currency: code === '1' ? 'KGS' : code === '2' ? 'USD' : null,
  };
}

export type HouseWatchReport = { asked: number; live: number; off: number; unknown: number };

export async function watchHouse(limit = HOUSE_CHECKS_PER_RUN): Promise<HouseWatchReport> {
  const report: HouseWatchReport = { asked: 0, live: 0, off: 0, unknown: 0 };

  // Черновики не смотрим: их никто не видит, и расходиться там нечему.
  const queue = await all<{ id: string }>(
    `select o.id from objects o
       left join house_checks h on h.object_id = o.id
      where o.source = ? and o.id like '${PREFIX}%'
        and o.publication_state in ('published', 'withdrawn')
        and (h.tried_at is null or h.tried_at < ?)
      order by o.publication_state = 'published' desc, h.tried_at
      limit ?`,
    HOUSE_SOURCE, new Date(Date.now() - EVERY_HOURS * 3_600_000).toISOString(), limit,
  );

  for (const { id } of queue) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const sourceId = id.slice(PREFIX.length);
    const page = await fetchListing(
      `https://www.house.kg/details/${sourceId}`, AbortSignal.timeout(TIMEOUT_MS),
    );
    report.asked++;

    const verdict = page ? listingVerdict(page.status, page.html) : 'unknown';
    const at = now();
    if (verdict === 'unknown' || !page) {
      // Молчание площадки — не ответ: прежнее остаётся, спросим завтра.
      report.unknown++;
      await run(
        `insert into house_checks (object_id, tried_at) values (?, ?)
         on conflict (object_id) do update set tried_at = excluded.tried_at`,
        id, at,
      );
      continue;
    }

    const state = verdict === 'live' ? 'live' : 'off';
    report[state]++;
    const offer = offerOf(page.html, sourceId);
    await run(
      `insert into house_checks (object_id, state, price_usd_minor, price_kgs_minor,
                                 currency, since, checked_at, tried_at)
       values (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?6)
       on conflict (object_id) do update set
         since = case when house_checks.state is excluded.state
                      then house_checks.since else excluded.since end,
         state = excluded.state,
         price_usd_minor = excluded.price_usd_minor,
         price_kgs_minor = excluded.price_kgs_minor,
         currency = excluded.currency,
         checked_at = excluded.checked_at, tried_at = excluded.tried_at`,
      id, state, offer.usd, offer.kgs, offer.currency, at,
    );
  }

  return report;
}
