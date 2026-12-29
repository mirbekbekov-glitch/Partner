import { areaText, budgetText, COMMERCIAL_LABEL, KIND_LABEL } from './request-labels';
import { CURRENCY } from './list-params';

/**
 * Заголовок из условий, когда своих слов у заявки нет: «Офис · до 120 м² ·
 * офис курсов · Центр · до 200 000 сом». Дополнил условия — заголовок
 * сменился сам. Пусто, если не известно ничего.
 */
export function titleFromTerms(r: {
  kinds?: string[] | null; subkinds?: string[] | null; rooms?: number[] | null;
  area_min: number | null; area_max: number | null; activity?: string | null;
  zones?: string[] | null; budget_min: number | null; budget_max: number | null;
  budget_currency: string;
}): string {
  // «Офис» уже говорит, что помещение коммерческое.
  const what = r.subkinds?.length ? r.subkinds.map((k) => COMMERCIAL_LABEL[k] ?? k)
    : (r.kinds ?? []).map((k) => KIND_LABEL[k] ?? k);
  const line = [
    what.join(', '),
    r.rooms?.length ? `${r.rooms.join(', ')} комн.` : '',
    areaText(r.area_min, r.area_max),
    r.activity?.trim() ?? '',
    r.zones?.join(', ') ?? '',
    budgetText(r.budget_min, r.budget_max, CURRENCY[r.budget_currency] ?? r.budget_currency),
  ].filter(Boolean).join(' · ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}
