import { readProof } from '@/lib/db/proofs';
import { Forbidden } from '@/lib/db/errors';

/**
 * Отдача снимков переписок — с проверкой прав на КАЖДОМ обращении.
 *
 * Этим маршрут отличается от /photos/*, где проверки нет и быть не
 * должно: те снимки в объявлениях и публичны по существу. Эти —
 * переписка с человеком, и ссылку на неё перешлют так же легко, как
 * любую другую. Поэтому ключ в ведре ничего не открывает, а адрес —
 * идентификатор записи, за которым стоит проверка.
 */
export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  try {
    const proof = await readProof(id);
    if (!proof) return new Response('Не найдено', { status: 404 });

    return new Response(proof.body, {
      headers: {
        'content-type': proof.type,
        'content-length': String(proof.size),
        // Ни браузеру, ни посреднику кешировать нечего: назавтра у
        // человека может не быть этих прав.
        'cache-control': 'private, no-store',
        // Снимок чужой переписки не должен открываться как страница.
        'content-disposition': 'inline',
        'x-content-type-options': 'nosniff',
      },
    });
  } catch (e) {
    // Отказ в правах — 403 и ни слова о том, что там лежит: сам факт
    // существования переписки по этому объекту тоже сведение.
    if (e instanceof Forbidden) return new Response('Нет доступа', { status: 403 });
    return new Response('Не найдено', { status: 404 });
  }
}
