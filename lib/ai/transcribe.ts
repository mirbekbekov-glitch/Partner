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

/**
 * Мусор, который whisper выдаёт на неразборчивой записи.
 *
 * Это не домысел, а наблюдение: на разговоре 8 декабря в 16:15 модель
 * вернула 203 знака «Субтитры делал DimaTorzok», повторённых подряд.
 * Модель училась на субтитрах с видео, и там, где речи не разобрать,
 * она дописывает концовку титров — уверенно и связно, то есть ровно
 * так, как выглядит настоящая расшифровка.
 *
 * Такой текст опаснее пустого: пустой виден сразу, а этот притворяется
 * разговором, и агент, открывший карточку через месяц, решит, что
 * разговор был про субтитры.
 */
const JUNK = [
  /субтитр/i,
  /DimaTorzok/i,
  /продолжение следует/i,
  /редактор субтитров/i,
  /корректор/i,
  /^[\s.!?…-]*$/,
];

/**
 * Повтор одного и того же — вторая примета той же беды. Модель
 * зацикливается на фразе и повторяет её до конца записи.
 *
 * Считаем по словам: если одно слово занимает больше половины текста,
 * а слов в нём хотя бы десяток, это не разговор.
 */
function looping(text: string): boolean {
  const words = text.toLowerCase().match(/[\p{L}\d]+/gu) ?? [];
  if (words.length < 10) return false;

  const count = new Map<string, number>();
  for (const w of words) count.set(w, (count.get(w) ?? 0) + 1);
  const top = Math.max(...count.values());
  return top / words.length > 0.5;
}

/**
 * Буквы, которых в русском алфавите нет: кыргызские ң ө ү и казахские
 * ә ғ қ ұ һ і. Модель, не узнав кыргызскую речь, принимает её за
 * казахскую и пишет этими буквами.
 */
const FOREIGN = /[әғқңөұүһіӨҮҢӘҒҚҰҺІ]/g;
const LETTERS = /\p{L}/gu;

/**
 * Частые русские слова. Их доля — вторая примета: в русском разговоре
 * служебные слова идут через одно, а в кыргызском их нет вовсе.
 */
const RU_WORDS = new Set([
  'и', 'в', 'не', 'на', 'что', 'да', 'вы', 'я', 'это', 'он', 'она', 'мы',
  'там', 'так', 'но', 'или', 'у', 'за', 'по', 'мне', 'вам', 'его', 'если',
  'как', 'есть', 'нет', 'ещё', 'еще', 'хорошо', 'здравствуйте', 'спасибо',
]);

/**
 * Русская ли это речь настолько, чтобы текст был полезен.
 *
 * ЗАЧЕМ. Кыргызский whisper толком не знает: он принимает его за
 * казахский и выдаёт бессмыслицу — не перевод и не транскрипцию, а
 * набор похоже звучащих слов. Положить такое в карточку значит
 * замусорить её текстом, который нельзя ни прочитать, ни проверить, и
 * который вдобавок выглядит как расшифровка.
 *
 * Смешанную речь — русский с кыргызскими словами, как у нас говорят
 * чаще всего, — пропускаем: суть в ней видна, а это и нужно.
 */
function russianEnough(text: string): boolean {
  const letters = text.match(LETTERS)?.length ?? 0;
  if (letters === 0) return false;
  if ((text.match(FOREIGN)?.length ?? 0) / letters > 0.03) return false;

  const words = text.toLowerCase().match(/[\p{L}]+/gu) ?? [];
  if (words.length < 8) return false;
  const russian = words.filter((w) => RU_WORDS.has(w)).length;
  return russian / words.length >= 0.04;
}

/** Похоже ли это на расшифровку разговора, а не на мусор модели. */
export function speechLike(text: string): boolean {
  if (!text) return false;
  if (JUNK.some((rule) => rule.test(text))) return false;
  if (looping(text)) return false;
  return russianEnough(text);
}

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
    // что в разговоре не было слов. То же и с мусором: см. speechLike.
    return speechLike(text) ? { text } : { error: 'модель не разобрала русскую речь' };
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'модель не ответила' };
  }
}
