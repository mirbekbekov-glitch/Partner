/**
 * Расшифровка разговора: запись → слова.
 *
 * Через привязку Workers AI — `env.AI`, как и черновик описания. Ни
 * ключа, ни карты, ни внешнего сервиса: доступ выдаёт площадка. Минута
 * записи стоит около полтысячных доллара, и 10 000 нейронов в сутки на
 * бесплатном плане покрывают наш объём с запасом.
 *
 * ГДЕ ГРАНИЦА ЧЕСТНОСТИ. Расшифровка — не стенограмма. Модель ошибается
 * в именах, числах и в кыргызской речи, которой в наших разговорах
 * много. Поэтому текст показывается КАК ПОМОЩЬ К ЗАПИСИ, рядом с
 * кнопкой «прослушать», а не вместо неё: спорное место проверяется
 * первоисточником. Решать по расшифровке то, что решается по записи, —
 * ошибка, которую код предотвратить не может, а подпись рядом с текстом
 * может.
 */
import 'server-only';
import { env } from 'cloudflare:workers';

/**
 * Модель. whisper-large-v3-turbo: многоязычная, с автоопределением
 * языка — у нас в одном разговоре встречаются русский и кыргызский, и
 * жёстко указанный язык портил бы вторую половину.
 */
const MODEL = '@cf/openai/whisper-large-v3-turbo';

/**
 * Предел размера записи.
 *
 * Не придирка, а защита памяти Worker'а: запись читается в память
 * целиком и кодируется в base64, который в треть длиннее. Разговор на
 * 25 МБ — это часы; такие у нас не звонят, а если появятся, честнее
 * сказать «слишком длинная», чем упасть без объяснения.
 */
const MAX_BYTES = 12 * 1024 * 1024;

export type Transcript = { text: string } | { error: string };

/** base64 кусками: один apply на мегабайты переполняет стек аргументов. */
function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

export async function transcribeRecording(url: string): Promise<Transcript> {
  const ai = (env as { AI?: { run: (model: string, input: unknown) => Promise<unknown> } }).AI;
  if (!ai) return { error: 'расшифровка не настроена: нет привязки к модели' };

  let bytes: Uint8Array;
  try {
    const response = await fetch(url);
    if (!response.ok) return { error: `запись не скачалась: ${response.status}` };

    const buffer = await response.arrayBuffer();
    if (buffer.byteLength === 0) return { error: 'запись пустая' };
    if (buffer.byteLength > MAX_BYTES) {
      return { error: `запись слишком длинная: ${Math.round(buffer.byteLength / 1024 / 1024)} МБ` };
    }
    bytes = new Uint8Array(buffer);
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'запись не скачалась' };
  }

  try {
    const result = await ai.run(MODEL, { audio: toBase64(bytes) });
    const text = typeof (result as { text?: unknown })?.text === 'string'
      ? (result as { text: string }).text.trim()
      : '';

    // Пустой ответ — это НЕ расшифровка «тишина». Это «модель ничего не
    // разобрала», и записать его как текст разговора значило бы сказать,
    // что в разговоре не было слов.
    return text ? { text } : { error: 'модель не разобрала речь' };
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'модель не ответила' };
  }
}
