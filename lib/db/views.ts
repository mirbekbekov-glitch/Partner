import 'server-only';
import { all, run } from './sql';

/**
 * Бишкекский день для отметки просмотра.
 *
 * Не UTC: в Бишкеке UTC+6, и вечерние просмотры — главные за день —
 * попадали бы в завтра. Ряд «по дням» с таким сдвигом читается неверно
 * ровно там, где его читают: в сравнении вчера с позавчера.
 */
export function viewDay(at: Date = new Date()): string {
  return new Date(at.getTime() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Отметить просмотр объявления. */
export async function recordView(objectId: string, day = viewDay()): Promise<void> {
  await run(
    `insert into object_views (object_id, day, views) values (?, ?, 1)
       on conflict (object_id, day) do update set views = views + 1`,
    objectId, day,
  );
}

export type ViewDay = { day: string; views: number };

/**
 * Просмотры по дням, свежие впереди. `days` — за сколько последних
 * дней, считая сегодняшний.
 */
export async function objectViews(objectId: string, days = 30): Promise<ViewDay[]> {
  const from = viewDay(new Date(Date.now() - (days - 1) * 24 * 60 * 60 * 1000));
  return all<ViewDay>(
    `select day, views from object_views
      where object_id = ? and day >= ?
      order by day desc`,
    objectId, from,
  );
}

/** Сколько просмотров за последние `days` дней. */
export function viewsTotal(rows: ViewDay[]): number {
  return rows.reduce((sum, r) => sum + r.views, 0);
}
