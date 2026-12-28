import { requirementList } from '@/lib/db/cabinet';
import { requirementQuery } from '@/lib/requirement-query';
import { EXPORT_LIMIT, parseFilters } from '@/lib/list-params';
import { csvResponse, toCsv } from '@/lib/csv';
import { KIND_LABEL, PURPOSE_LABEL } from '@/lib/request-labels';
import { exportFailed, tooLong } from '../../export-response';

/**
 * Выгрузка потребностей в CSV.
 *
 * Те же фильтры и та же функция, что у страницы. Имя клиента закрывает
 * инвариант 4 в самом запросе: в файл попадает то же, что на экран.
 */
export const dynamic = 'force-dynamic';

const STATUS_RU: Record<string, string> = {
  new: 'новая',
  qualified: 'уточнена',
  in_showings: 'показы',
  in_deal: 'в сделке',
  closed: 'закрыта',
  lost: 'потеряна',
};

export async function GET(request: Request) {
  const url = new URL(request.url);
  const f = parseFilters(Object.fromEntries(url.searchParams.entries()));

  try {
    const page = await requirementList({
      ...requirementQuery(f), page: 1, perPage: EXPORT_LIMIT,
    });

    const refused = tooLong(page);
    if (refused) return refused;
    const { rows } = page;

    const csv = toCsv(
      ['Бюджет от', 'Бюджет до', 'Валюта', 'Сделка', 'Статус', 'Клиент', 'Ведёт',
       'Зоны', 'Тип', 'Комнат', 'Площадь от', 'Площадь до', 'Для чего',
       'Подборов', 'Показов', 'Сделок', 'Срок', 'Требования'],
      rows.map((r) => [
        r.budget_min,
        r.budget_max,
        // Отдельной колонкой, а не припиской к сумме: по сумме в
        // таблице считают, и «90000 USD» текстом считать нельзя.
        r.budget_currency,
        r.deal_type === 'sale' ? 'покупка' : 'аренда',
        STATUS_RU[r.status] ?? r.status,
        r.client_name ?? 'скрыт',
        r.agent_name,
        (r.zones ?? []).join(', '),
        (r.kinds ?? []).map((k) => KIND_LABEL[k] ?? k).join(', '),
        (r.rooms ?? []).join(', '),
        // Числами, а не строкой «60–90 м²»: в таблице по ним считают и
        // сортируют, и единица измерения уже стоит в заголовке колонки.
        r.area_min,
        r.area_max,
        r.purpose ? PURPOSE_LABEL[r.purpose] ?? r.purpose : null,
        r.matches_count,
        r.showings_count,
        r.deals_count,
        r.deadline,
        r.requirements_text,
      ]),
    );

    return csvResponse('requirements', csv);
  } catch (e) {
    return exportFailed(e);
  }
}
