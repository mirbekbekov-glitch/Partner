import { isDbError } from '@/lib/db/errors';

/**
 * Список не помещается в файл — или null, если помещается.
 *
 * Неполный файл хуже отказа: по нему считают и обзванивают, а что строк
 * не хватает, из самого файла не видно.
 */
export function tooLong(page: { rows: unknown[]; total: number }): Response | null {
  if (page.total <= page.rows.length) return null;
  return new Response(
    `В списке ${page.total} строк, в файл помещается ${page.rows.length}. Сузьте отбор и выгрузите частями.`,
    { status: 400, headers: { 'content-type': 'text/plain; charset=utf-8' } },
  );
}

/**
 * Отказ выгрузки.
 *
 * Отказ слоя доступа отдаётся как отказ, а не как пятисотая: человек без
 * сессии или без прав должен получить внятный ответ. Всё остальное —
 * ошибка сервера, и её текст наружу не уходит.
 */
export function exportFailed(e: unknown): Response {
  if (isDbError(e)) {
    const status = e.code === 'FORBIDDEN' ? 403 : e.code === 'NOT_FOUND' ? 404 : 400;
    return new Response(e.message, {
      status,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }

  return new Response('Выгрузка не собралась', {
    status: 500,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}
