/**
 * Ответ на запрос статики: неудачу браузер запоминать не должен.
 *
 * Имя файла содержит его отпечаток, поэтому найденный файл хранится год —
 * это верно. Но в секунды выкладки страница уже новая, а файл ещё не
 * разошёлся по узлам. Ответ «нет такого» с тем же сроком оставлял
 * человека без стилей до следующей правки этого файла.
 */
export function assetReply(response: Response): Response {
  if (response.status < 400) return response;
  const out = new Response(response.body, response);
  out.headers.set('cache-control', 'no-store');
  return out;
}
