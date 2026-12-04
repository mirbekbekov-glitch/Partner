import { denyCron } from '@/lib/cron-auth';
import { bitrixConfigured, bitrixContacts, bitrixDeals } from '@/lib/bitrix';
import { parseOwners, type RawContact, type RawDeal } from '@/lib/owner-import';
import { adminAgentId, importOwners } from '@/lib/db/owners';

export const dynamic = 'force-dynamic';

/** Воронки предложения в Битриксе: «Сдать в аренду» и «Продажа». */
const SUPPLY_CATEGORIES = [2, 28];

const SOURCE = 'Битрикс24, перенос собственников';

/**
 * Перенос собственников из Битрикс24.
 *
 * Разовый маршрут, запускается руками и НЕ стоит в расписании: перенос
 * повторяют осознанно, а не каждую ночь.
 *
 * По умолчанию СУХОЙ ПРОГОН: считает и показывает, что получится, и
 * ничего не пишет. Запись включается `?apply=1` — чтобы «посмотреть, что
 * будет» и «сделать» нельзя было перепутать одной опечаткой.
 *
 * Данные тянутся из Битрикса напрямую по вебхуку. Телефоны клиентов не
 * проходят через переписку и не лежат в репозитории.
 *
 * Повторный запуск безопасен: собственники с уже известным телефоном
 * пропускаются.
 */
export async function POST(request: Request) {
  const denied = denyCron(request);
  if (denied) return Response.json({ error: denied }, { status: 401 });

  if (!bitrixConfigured()) {
    return Response.json(
      { error: 'BITRIX_WEBHOOK не задан: положите адрес вебхука секретом воркера' },
      { status: 503 },
    );
  }

  const apply = new URL(request.url).searchParams.get('apply') === '1';

  const admin = await adminAgentId();
  if (!admin) {
    return Response.json({ error: 'В базе нет одобренного администратора' }, { status: 409 });
  }

  const deals: RawDeal[] = [];
  for (const category of SUPPLY_CATEGORIES) {
    for (const deal of await bitrixDeals(category)) {
      deals.push({
        id: String(deal.ID),
        title: String(deal.TITLE ?? ''),
        contactId: deal.CONTACT_ID ? String(deal.CONTACT_ID) : null,
      });
    }
  }

  const ids = [...new Set(deals.map((d) => d.contactId).filter(Boolean) as string[])];
  const fetched = await bitrixContacts(ids);
  const contacts = new Map<string, RawContact>();
  for (const [id, c] of fetched) {
    contacts.set(id, {
      id,
      name: [c.NAME, c.SECOND_NAME, c.LAST_NAME].filter(Boolean).join(' ').trim(),
      phone: c.PHONE?.[0]?.VALUE ?? '',
    });
  }

  const parsed = parseOwners(deals, contacts);

  const report = {
    apply,
    deals: deals.length,
    bitrixContacts: contacts.size,
    owners: parsed.owners.length,
    withPhone: parsed.owners.filter((o) => o.phone).length,
    skipped: {
      internalSpaces: parsed.skippedInternal,
      unidentified: parsed.skippedUnidentified,
      withoutContact: parsed.skippedNoContact,
    },
  };

  if (!apply) {
    return Response.json({
      ...report,
      note: 'Сухой прогон: ничего не записано. Добавьте ?apply=1, чтобы перенести.',
      preview: parsed.owners.slice(0, 5).map((o) => ({
        name: o.name, phone: o.phone, objects: o.titles.length,
      })),
    });
  }

  const outcome = await importOwners(parsed.owners, admin, SOURCE);
  return Response.json({ ...report, ...outcome });
}
