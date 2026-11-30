/**
 * Точка входа ручной проверки обхода: см. tests/market/crawl.mjs.
 *
 * В прогон npm test НЕ входит — ходит в чужой интернет.
 */
import { setEnv } from '../d1/stubs/cloudflare-workers';
import { crawlMarket } from '@/lib/market/crawl';
import { all } from '@/lib/db/sql';

export default {
  async fetch(_request: Request, env: { DB: D1Database }): Promise<Response> {
    setEnv(env as unknown as Record<string, unknown>);

    const report = await crawlMarket();

    // Выборочно показать, что реально легло в базу: отчёт обхода считает
    // свои же действия, а здесь спрашиваем саму базу.
    const rows = await all<{
      deal_type: string; kind: string; rent_period: string | null;
      n: number; min_usd: number | null; max_usd: number | null;
      owners: number; with_area: number;
    }>(
      `select deal_type, kind, rent_period, count(*) as n,
              min(price_usd_minor) as min_usd, max(price_usd_minor) as max_usd,
              sum(case when seller_kind = 'owner' then 1 else 0 end) as owners,
              sum(case when area is not null then 1 else 0 end) as with_area
         from market_listings
        group by deal_type, kind, rent_period
        order by deal_type, kind`,
    );

    const sample = await all<{ url: string; address: string | null; price_kgs_minor: number | null }>(
      `select url, address, price_kgs_minor from market_listings limit 3`,
    );

    // Что получил проход за датой публикации: это новая часть обхода,
    // и смотреть на неё надо отдельно от выдачи.
    const dates = await all<{ posted_at: string | null; address: string | null }>(
      `select posted_at, address from market_listings
        where seller_kind = 'owner' and posted_at is not null and posted_at <> '—'
        order by posted_at limit 5`,
    );

    // Наши ли объявления попали в индекс. Ради этого и добавлялись
    // города: в бишкекском обходе не нашлось ни одного нашего.
    const ours = await all<{ seller_name: string; city: string; n: number }>(
      `select seller_name, city, count(*) as n from market_listings
        where lower(coalesce(seller_name, '')) like '%libert%'
        group by 1, 2`,
    );
    const byCity = await all<{ city: string; n: number }>(
      `select city, count(*) as n from market_listings group by 1 order by n desc`,
    );

    return Response.json({ report, rows, sample, dates, ours, byCity });
  },
};
