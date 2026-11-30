import 'server-only';
import { env } from 'cloudflare:workers';
import { validateQuery, type QuerySpec } from '@/lib/match/query';

/**
 * Разбор фразы агента в фильтры подбора.
 *
 * Агент пишет запрос клиента словами — «двушку до 60 тысяч в Асанбае,
 * можно с ремонтом», — а подбору нужны поля: сделка, вид, комнаты,
 * бюджет, район. Перевести одно в другое и есть работа модели.
 *
 * ГРАНИЦА ДОВЕРИЯ. Модель возвращает ТОЛЬКО значения фильтров, и каждое
 * проходит через validateQuery, прежде чем попасть куда-либо дальше:
 * выдуманный вид объекта отбрасывается, бюджет-строка становится null.
 * Объекты модель не выдумывает — их отдаёт каталог по этим фильтрам, а
 * сами фильтры показываются агенту эхом. Поэтому ошибка разбора видна и
 * поправима, а не уходит в выдачу молча.
 *
 * Модель та же, что у черновика описания (lib/ai/describe.ts), и зовётся
 * так же — привязкой env.AI, без ключа.
 */

const MODEL = '@cf/google/gemma-4-26b-a4b-it';

const SYSTEM = [
  'Ты разбираешь запрос риелтора о жилье для клиента в структуру фильтров.',
  'Риелтор пишет свободным текстом по-русски. Верни ТОЛЬКО JSON, без пояснений.',
  '',
  'Поля (любое неизвестное — null или пропусти):',
  '- deal: "rent" (аренда, снять) или "sale" (продажа, купить).',
  '- kind: "flat" (квартира), "room" (комната), "house" (дом),',
  '  "townhouse" (таунхаус), "land" (участок), "commercial" (коммерческое),',
  '  "garage" (гараж).',
  '- rooms: массив чисел. «двушка» → [2], «1-2 комнаты» → [1,2]. Студия → [1].',
  '- budgetMin, budgetMax: числа. «до 60 тысяч» → budgetMax 60000.',
  '  «от 40 до 60 тыс» → budgetMin 40000, budgetMax 60000. «тысяч» это ×1000.',
  '- currency: "USD" или "KGS", если названа явно (доллары/$, сомы/сом).',
  '  Не названа — null.',
  '- zone: район или ориентир словами, как написал риелтор («Асанбай»,',
  '  «Джал», «рядом с вокзалом»). Нет — null.',
  '',
  'Чего во входе нет — не выдумывай. Про ремонт, мебель, этаж, животных',
  'фильтров нет: это в JSON не попадает.',
  '',
  'Пример. Вход: «однушку до 45 тыс сом в Октябрьском районе».',
  'Выход: {"deal":null,"kind":"flat","rooms":[1],"budgetMin":null,',
  '"budgetMax":45000,"currency":"KGS","zone":"Октябрьский район"}',
].join('\n');

export type ParseResult = { spec: QuerySpec | null; error: string | null };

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

export async function parseQuery(phrase: string): Promise<ParseResult> {
  const text = phrase.trim();
  if (!text) return { spec: null, error: null };

  const ai = (env as { AI?: Ai }).AI;
  if (!ai) {
    return {
      spec: null,
      error: 'Разбор запроса не настроен: нет привязки Workers AI.',
    };
  }

  try {
    const raw = await ai.run(MODEL, {
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: text.slice(0, 500) },
      ],
      chat_template_kwargs: { enable_thinking: false },
      max_tokens: 200,
    });

    const spec = validateQuery(jsonBlock(answerOf(raw)));
    if (!spec) {
      return {
        spec: null,
        error: 'Не удалось понять запрос. Попробуйте проще: «двушка до 60 тысяч в Асанбае».',
      };
    }
    return { spec, error: null };
  } catch (e) {
    console.error('parseQuery:', e);
    return { spec: null, error: 'Не удалось связаться с моделью. Попробуйте ещё раз.' };
  }
}
