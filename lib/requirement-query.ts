import type { Filters } from './list-params';
import { kindsOf } from './request-labels';

/**
 * Условия списка потребностей из адреса — одни на страницу и на CSV.
 *
 * Были переписаны в двух местах, и файл отстал: бюджет, площадь, комнаты,
 * тип и этап в нём не действовали. Новое условие добавляется только сюда.
 */
export const requirementQuery = (f: Filters) => ({
  status: f.status,
  stage: f.stage,
  deal: f.deal,
  zone: f.zone,
  q: f.q,
  kinds: kindsOf(f.kind),
  budgetFrom: f.budgetFrom,
  budgetTo: f.budgetTo,
  cur: f.cur,
  areaFrom: f.areaFrom,
  areaTo: f.areaTo,
  rooms: f.rooms,
  gap: f.gap,
  quiet: f.quiet,
  mine: f.src === 'me',
  sort: f.sort,
  dir: f.dir,
});
