import 'server-only';
import { assetReply } from '@/lib/asset-reply';
import { oneFromPrimary } from './sql';

/** Имя с отпечатком: содержимое по этому адресу не меняется никогда. */
const FOREVER = 'public, max-age=31536000, immutable';

/**
 * Файл сборки: из этой версии, а нет в ней — из сохранённых копий.
 *
 * Нет его бывает в двух случаях, и оба обычные: узел Cloudflare ещё на
 * прежней версии, а страница пришла от новой; или вкладка открыта с
 * прошлой выкладки. Зачем копии — db/d1/0070_static_files.sql.
 *
 * Нет нигде — отказ, который браузер не запомнит (assetReply).
 */
export async function buildFile(
  request: Request,
  assets: { fetch(request: Request): Promise<Response> },
): Promise<Response> {
  const own = await assets.fetch(request);
  if (own.status !== 404) return assetReply(own);

  const path = new URL(request.url).pathname;
  const copy = await oneFromPrimary<{ type: string; body: string }>(
    'select type, body from static_files where path = ?', path,
  ).catch((e: unknown) => {
    console.error('копия файла сборки не прочиталась', path, e);
    return null;
  });

  if (!copy) return assetReply(own);

  const bytes = Uint8Array.from(atob(copy.body), (c) => c.charCodeAt(0));
  return new Response(request.method === 'HEAD' ? null : bytes, {
    headers: {
      'content-type': copy.type,
      'cache-control': FOREVER,
      'x-content-type-options': 'nosniff',
    },
  });
}
