import type { ObjectSource } from './db/cabinet';
import type { Filters } from './list-params';
import { kindsOf } from './request-labels';

/**
 * Условия списка объектов из адреса — одни на страницу, сводку над
 * таблицей и CSV. Разойдись они — файл или число говорили бы не о том,
 * что лежит в таблице. Новое условие добавляется только сюда.
 */
export function objectQuery(f: Filters) {
  // «Другие» — это не «все, кроме меня»: объект коллеги по моему же
  // агентству остаётся своим.
  const source: ObjectSource = f.src === 'me' ? 'mine'
    : f.src === 'org' ? 'org'
    : f.src === 'other' ? 'others'
    : 'all';

  return {
    state: f.state, deal: f.deal, zone: f.zone, q: f.q,
    kinds: kindsOf(f.kind),
    priceFrom: f.budgetFrom, priceTo: f.budgetTo, cur: f.cur,
    areaFrom: f.areaFrom, areaTo: f.areaTo, rooms: f.rooms,
    // Архив из рабочего списка убран: его становится больше живых
    // объектов, и список превращается в кладбище. Но выбранное руками
    // состояние главнее — иначе фильтр «в архиве» не показывал бы ничего.
    // Срез по house.kg тоже: снятый у нас и висящий там лежит в архиве.
    view: (f.state || f.house ? 'all' : 'active') as 'all' | 'active',
    source,
    // Конкретный агент: идентификатор приходит из формы, но доверять ему
    // не нужно — фильтр ничего не открывает, видимость решает предикат
    // внутри запроса.
    agentId: f.src && f.src.includes('-') ? f.src : null,
    stale: f.stale,
    house: f.house,
  };
}
