/**
 * Дневная задача отслеживания: несколько объектов и клиентов в одной.
 *
 * Привязана она к одному объекту — без привязки записи не бывает, — и,
 * когда находок больше одной, заголовок «Чүй 120» врал бы про остальные.
 * Поэтому у такой задачи свой заголовок и ведёт она в список задач, где
 * видны все.
 */
export const MANY_FINDS = 'Новые объекты по заявкам';

/** Условие SQL: у записи `a` находок больше чем по одному объекту. */
export const HAS_MANY_FINDS = `(select count(distinct tf.object_id) from track_finds tf
                                 where tf.activity_id = a.id) > 1`;

/** Объект с клиентами, которым он подходит. */
export type Find = {
  object_id: string;
  place: string;
  deal_type: string;
  kind: string;
  rooms: number | null;
  area: number | null;
  price: number;
  currency: string;
  /** Клиентов всего; в clients — первые из них. */
  total: number;
  clients: Array<{ requirement_id: string; name: string }>;
};
