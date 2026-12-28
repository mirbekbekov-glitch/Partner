import type { Filters } from './list-params';
import { KIND_FILTER } from './request-labels';

/**
 * Что включено в свёрнутой части фильтров — словами, для её кнопки.
 *
 * Общее у объектов и потребностей: сворачивать условия можно, пока видно,
 * что они действуют, иначе список укорачивается без причины.
 */
export function hiddenPicks(f: Filters, page: {
  /** Как здесь зовутся деньги: «бюджет» или «цена». */
  money: string;
  sorts: Record<string, string>;
  /** Порядок по умолчанию: его не называем, он ничего не меняет. */
  usual: string;
}): string[] {
  const span = (lo: number | null, hi: number | null, unit: string) => [
    lo != null ? `от ${lo.toLocaleString('ru-RU')}` : '',
    hi != null ? `до ${hi.toLocaleString('ru-RU')}` : '',
    unit,
  ].filter(Boolean).join(' ');
  const kind = KIND_FILTER.find((k) => k.key === f.kind);
  const sort = f.sort ?? page.usual;
  return [
    f.budgetFrom != null || f.budgetTo != null
      ? `${page.money} ${span(f.budgetFrom, f.budgetTo, f.cur === 'USD' ? '$' : 'сом')}` : '',
    f.areaFrom != null || f.areaTo != null
      ? `площадь ${span(f.areaFrom, f.areaTo, 'м²')}` : '',
    f.rooms != null ? `комнат: ${f.rooms}` : '',
    kind ? `тип: ${kind.label}` : '',
    f.zone ?? '',
    page.sorts[sort] && (sort !== page.usual || f.dir === 'asc')
      ? `по ${page.sorts[sort].replace(/^по /, '')} ${f.dir === 'asc' ? '↑' : '↓'}` : '',
  ].filter(Boolean);
}
