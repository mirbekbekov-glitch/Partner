/**
 * Приём данных от Python-парсера lalafo_agent.
 *
 * Парсер отправляет POST-запрос с JSON-телом; эндпоинт сохраняет
 * объявления в lalafo_listings / lalafo_prices и возвращает краткий отчёт.
 *
 * Аутентификация: тот же CRON_SECRET, что и у остальных служебных маршрутов.
 * Парсер отправляет заголовок:
 *   Authorization: Bearer <CRON_SECRET>
 *
 * Формат тела:
 * {
 *   "deal":  "sale" | "rent",
 *   "kind":  "flat" | "room" | "house" | "land" | "commercial",
 *   "city":  "Бишкек",
 *   "listings": [
 *     {
 *       "id":           "12345678",
 *       "url":          "https://lalafo.kg/bishkek/ads/...",
 *       "address":      "мкр Восток-5, д. 12",   // null — допустимо
 *       "rooms":        2,                         // null — допустимо
 *       "area":         65.5,                      // null — допустимо
 *       "floor":        4,                         // null — допустимо
 *       "floors_total": 9,                         // null — допустимо
 *       "price_usd":    45000,                     // null — допустимо
 *       "price_kgs":    null,
 *       "period":       null,                      // "month"/"day" для аренды
 *       "seller_kind":  "owner",                   // "owner"/"agency"/"unknown"
 *       "seller_name":  "Иван",                    // null — допустимо
 *       "views":        230,                       // null — допустимо
 *       "posted_at":    "2024-01-20"               // null — допустимо
 *     }
 *   ],
 *   "mark_gone": true   // опционально: пометить исчезнувшие (умолч. false)
 * }
 *
 * Ответ 200:
 * {
 *   "ok": true,
 *   "added": 12,
 *   "updated": 45,
 *   "price_changed": 3,
 *   "gone": 0
 * }
 */

import { denyCron } from '@/lib/cron-auth';
import {
  saveLalafoListings,
  markLalafoGone,
  type LalafoListing,
} from '@/lib/db/lalafo';
import { now } from '@/lib/db/sql';

const DEAL_VALUES = ['sale', 'rent'] as const;
const KIND_VALUES = ['flat', 'room', 'house', 'land', 'commercial'] as const;

function isValidDeal(v: unknown): v is 'sale' | 'rent' {
  return typeof v === 'string' && (DEAL_VALUES as readonly string[]).includes(v);
}
function isValidKind(v: unknown): v is 'flat' | 'room' | 'house' | 'land' | 'commercial' {
  return typeof v === 'string' && (KIND_VALUES as readonly string[]).includes(v);
}
function isValidSellerKind(v: unknown): v is 'owner' | 'agency' | 'unknown' {
  return v === 'owner' || v === 'agency' || v === 'unknown';
}
function isValidPeriod(v: unknown): v is 'month' | 'day' | null {
  return v === null || v === 'month' || v === 'day';
}

function parseListings(raw: unknown[]): { listings: LalafoListing[]; errors: string[] } {
  const listings: LalafoListing[] = [];
  const errors: string[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (typeof item !== 'object' || item === null) {
      errors.push(`listings[${i}]: не объект`);
      continue;
    }
    const r = item as Record<string, unknown>;

    if (typeof r.id !== 'string' || !r.id) {
      errors.push(`listings[${i}]: поле id обязательно`);
      continue;
    }
    if (typeof r.url !== 'string' || !r.url) {
      errors.push(`listings[${i}]: поле url обязательно`);
      continue;
    }

    const sellerKind = isValidSellerKind(r.seller_kind) ? r.seller_kind : 'unknown';

    listings.push({
      id: r.id,
      url: r.url,
      address: typeof r.address === 'string' ? r.address : null,
      rooms: typeof r.rooms === 'number' ? Math.round(r.rooms) : null,
      area: typeof r.area === 'number' && r.area > 0 ? r.area : null,
      floor: typeof r.floor === 'number' ? Math.round(r.floor) : null,
      floors_total: typeof r.floors_total === 'number' ? Math.round(r.floors_total) : null,
      price_usd: typeof r.price_usd === 'number' && r.price_usd > 0 ? r.price_usd : null,
      price_kgs: typeof r.price_kgs === 'number' && r.price_kgs > 0 ? r.price_kgs : null,
      period: isValidPeriod(r.period) ? r.period : null,
      seller_kind: sellerKind,
      seller_name: typeof r.seller_name === 'string' ? r.seller_name : null,
      views: typeof r.views === 'number' ? Math.round(r.views) : null,
      posted_at: typeof r.posted_at === 'string' ? r.posted_at : null,
    });
  }

  return { listings, errors };
}

export async function POST(request: Request): Promise<Response> {
  const deny = denyCron(request);
  if (deny) return Response.json({ ok: false, error: deny }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: 'тело не является JSON' }, { status: 400 });
  }

  if (typeof body !== 'object' || body === null) {
    return Response.json({ ok: false, error: 'тело не является объектом' }, { status: 400 });
  }

  const b = body as Record<string, unknown>;

  if (!isValidDeal(b.deal)) {
    return Response.json({ ok: false, error: `deal должен быть одним из: ${DEAL_VALUES.join(', ')}` }, { status: 400 });
  }
  if (!isValidKind(b.kind)) {
    return Response.json({ ok: false, error: `kind должен быть одним из: ${KIND_VALUES.join(', ')}` }, { status: 400 });
  }
  if (typeof b.city !== 'string' || !b.city) {
    return Response.json({ ok: false, error: 'city обязателен' }, { status: 400 });
  }
  if (!Array.isArray(b.listings)) {
    return Response.json({ ok: false, error: 'listings должен быть массивом' }, { status: 400 });
  }

  const { listings, errors } = parseListings(b.listings);

  if (listings.length === 0 && errors.length > 0) {
    return Response.json({ ok: false, error: 'ни одного корректного объявления', details: errors }, { status: 400 });
  }

  const startedAt = now();
  const report = await saveLalafoListings(b.deal, b.kind, b.city, listings);

  let gone = 0;
  if (b.mark_gone === true) {
    gone = await markLalafoGone(b.deal, b.kind, b.city, startedAt);
  }

  return Response.json({
    ok: true,
    added: report.added,
    updated: report.updated,
    price_changed: report.priceChanged,
    gone,
    ...(errors.length > 0 ? { skipped: errors.length, skip_details: errors } : {}),
  });
}
