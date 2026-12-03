import 'server-only';
import { env } from 'cloudflare:workers';
import { validateAsk, type AskSpec } from '@/lib/ask/intent';

/**
 * Разбор вопроса агента в тему и условия.
 *
 * Агент спрашивает кабинет словами — «что у меня не уйдёт на хаус»,
 * «сколько сделок закрыли в ноябре», — а отвечать надо данными. Перевести
 * вопрос в тему и условия и есть работа модели.
 *
 * ГРАНИЦА ДОВЕРИЯ. Модель возвращает ТОЛЬКО тему из закрытого списка и
 * условия, и всё это проходит через validateAsk. Числа модель не
 * называет и назвать не может: их считает база по теме, которую модель
 * выбрала. Почему именно так — в lib/ask/intent.ts.
 *
 * Модель и способ вызова те же, что у подбора и черновика описания:
 * привязка env.AI, без ключа.
 */

const MODEL = '@cf/google/gemma-4-26b-a4b-it';

const SYSTEM = [
  'Ты определяешь, о чём спрашивает риелтор свой рабочий кабинет.',
  'Риелтор пишет свободным текстом по-русски. Верни ТОЛЬКО JSON, без пояснений.',
  '',
  'Поле topic — одно из:',
  '- "summary": сводка, «что у меня есть», «сколько всего», «что просрочено».',
  '- "objects": объекты, объявления, квартиры агентства.',
  '- "requirements": заявки клиентов, кто что ищет, потребности.',
  '- "deals": сделки — сколько в работе, сколько закрыто.',
  '- "months": комиссии и сделки по месяцам, итоги, «сколько заработали».',
  '- "activity": что происходило, последние события, кто что делал.',
  '',
  'Остальные поля — только если про них спросили, иначе null:',
  '- deal: "rent" (аренда, сдать, снять) или "sale" (продажа, купить).',
  '- state: "draft" (черновики, незаполненные), "published" (опубликованные,',
  '  в работе), "withdrawn" (снятые, архив). Только для objects.',
  '- zone: район или ориентир словами («Асанбай», «Джал»). Только для objects.',
  '- text: часть адреса, если названа улица. Только для objects.',
  '- feedGapsOnly: true, если спрашивают про то, что НЕ уходит на площадку,',
  '  на house.kg, на хаус, в выгрузку. Иначе false.',
  '',
  'Вопрос не о кабинете или непонятен — верни {"topic":null}.',
  'Не выдумывай ни чисел, ни названий: ты только определяешь тему.',
  '',
  'Пример. Вход: «какие мои квартиры не уйдут на хаус».',
  'Выход: {"topic":"objects","deal":null,"state":null,"zone":null,',
  '"text":null,"feedGapsOnly":true}',
  '',
  'Пример. Вход: «сколько закрыли за ноябрь».',
  'Выход: {"topic":"months","deal":null,"state":null,"zone":null,',
  '"text":null,"feedGapsOnly":false}',
].join('\n');

export type AskParse = { spec: AskSpec | null; error: string | null };

/** Первый блок {...} из ответа модели: она любит обернуть JSON в прозу. */
function jsonBlock(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

function answerOf(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  const r = raw as { response?: unknown; choices?: { message?: { content?: unknown } }[] };
  if (typeof r?.response === 'string') return r.response;
  const content = r?.choices?.[0]?.message?.content;
  return typeof content === 'string' ? content : '';
}

export async function parseAsk(phrase: string): Promise<AskParse> {
  const ai = (env as { AI?: Ai }).AI;
  if (!ai) {
    return {
      spec: null,
      error: 'Разбор вопроса не настроен: нет привязки Workers AI.',
    };
  }

  let raw: unknown;
  try {
    raw = await ai.run(MODEL as never, {
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: phrase.slice(0, 500) },
      ],
    } as never);
  } catch (e) {
    // Причина наружу как есть: «модель не отвечает» и «такой модели нет»
    // лечатся по-разному, а общая фраза об этом молчит.
    return {
      spec: null,
      error: `Не удалось разобрать вопрос. ${e instanceof Error ? e.message : ''}`.trim(),
    };
  }

  const spec = validateAsk(jsonBlock(answerOf(raw)));
  if (!spec) {
    // Честный отказ, а не тема по умолчанию: см. lib/ask/intent.ts.
    return {
      spec: null,
      error: 'Не понял вопрос. Спросите иначе: про объекты, заявки, сделки,'
        + ' итоги по месяцам или последние события.',
    };
  }

  return { spec, error: null };
}
