import type { AskSpec } from './intent';
import type { QuerySpec } from '@/lib/match/query';

/**
 * Чипы-подсказки под ответом: следующий шаг кнопкой, а не угадыванием.
 *
 * ЗАЧЕМ. Приём взят у LeoHubs. После ответа агент чаще всего не знает,
 * что спросить дальше, и разговор на этом кончается — не потому, что
 * ответ исчерпывающий, а потому, что формулировать следующий вопрос
 * словами лень. Чип снимает этот шаг: он и показывает, о чём ещё можно
 * спросить, и спрашивает за агента.
 *
 * ЧИП — ЭТО НАСТОЯЩИЙ ВОПРОС, а не кнопка со своей отдельной логикой.
 * Он уводит на ту же страницу с текстом в `q`, и текст проходит тот же
 * разбор и тот же подсчёт. Поэтому чип не может показать того, чего
 * страница не умеет, и не может разойтись с ней в числах: другого пути,
 * кроме общего, у него нет. Своя ветка кода под каждый чип однажды стала
 * бы отвечать иначе, чем тот же вопрос, набранный руками.
 *
 * ЧЕГО ЗДЕСЬ НЕТ. Модели. Чипы собираются из уже разобранного запроса
 * арифметикой: предложить «спросите вот это» и ошибиться в том, умеет ли
 * страница на это ответить, — худший вид обещания, потому что проверять
 * его пойдёт агент.
 */

export type Chip = {
  /** Что написано на чипе. */
  label: string;
  /** Текст вопроса, который он задаёт. */
  q: string;
};

/** Не больше четырёх: пять кнопок под ответом — это уже меню, а не подсказка. */
const LIMIT = 4;

/** Убрать повтор текущего вопроса и лишние чипы. */
function take(chips: Chip[], current: string): Chip[] {
  const seen = new Set([current.trim().toLowerCase()]);
  const out: Chip[] = [];
  for (const c of chips) {
    const key = c.q.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
    if (out.length === LIMIT) break;
  }
  return out;
}

const q = (label: string, text?: string): Chip => ({ label, q: text ?? label });

/**
 * Чипы к ответу помощника по базе.
 *
 * Порядок не случаен: сперва то, что уточняет ТОЛЬКО ЧТО полученный
 * ответ, потом переход к соседней теме. Агент читает слева направо и
 * первым видит продолжение своей же мысли.
 */
export function askChips(spec: AskSpec, phrase: string): Chip[] {
  const chips: Chip[] = [];

  if (spec.topic === 'objects') {
    // Уточнения того же ответа.
    if (!spec.deal) {
      chips.push(q('только аренда', 'мои объекты в аренду'));
      chips.push(q('только продажа', 'мои объекты на продажу'));
    }
    if (!spec.feedGapsOnly) {
      chips.push(q('что не уйдёт на house.kg', 'какие объекты не уйдут на house.kg'));
    }
    if (!spec.state) chips.push(q('черновики', 'мои черновики'));
    chips.push(q('сводка по кабинету', 'что у меня есть'));
  } else if (spec.topic === 'summary') {
    chips.push(q('что не уйдёт на house.kg', 'какие объекты не уйдут на house.kg'));
    chips.push(q('открытые заявки', 'сколько открытых заявок'));
    chips.push(q('сделки в работе', 'сколько сделок в работе'));
    chips.push(q('последние события', 'что я делал последним'));
  } else if (spec.topic === 'requirements') {
    if (!spec.deal) {
      chips.push(q('заявки на аренду', 'открытые заявки на аренду'));
      chips.push(q('заявки на продажу', 'открытые заявки на продажу'));
    }
    chips.push(q('мои объекты', 'какие у меня объекты'));
    chips.push(q('сводка по кабинету', 'что у меня есть'));
  } else if (spec.topic === 'deals') {
    chips.push(q('итоги по месяцам', 'сколько заработали по месяцам'));
    chips.push(q('открытые заявки', 'сколько открытых заявок'));
    chips.push(q('сводка по кабинету', 'что у меня есть'));
  } else if (spec.topic === 'months') {
    chips.push(q('сделки в работе', 'сколько сделок в работе'));
    chips.push(q('мои объекты', 'какие у меня объекты'));
    chips.push(q('сводка по кабинету', 'что у меня есть'));
  } else {
    chips.push(q('сводка по кабинету', 'что у меня есть'));
    chips.push(q('сделки в работе', 'сколько сделок в работе'));
    chips.push(q('мои объекты', 'какие у меня объекты'));
  }

  return take(chips, phrase);
}

const KIND_WORD: Record<string, string> = {
  flat: 'квартира', room: 'комната', house: 'дом', townhouse: 'таунхаус',
  land: 'участок', commercial: 'коммерческое помещение', garage: 'гараж',
};

/**
 * Запрос подбора словами — ровно в том виде, какой разбор понимает.
 *
 * Собирается из уже разобранного запроса, а не из того, что набрал
 * агент: чип должен задать ИЗВЕСТНОЕ условие, изменив одно, и остальные
 * донести без потерь. Формат тот же, на котором разбор обучен примерами
 * («двушка до 60 тысяч в Асанбае»), поэтому обратный разбор даёт то же
 * самое — а если вдруг не даст, это будет видно в эхе на странице.
 */
export function phraseOf(spec: QuerySpec): string {
  const parts: string[] = [];
  if (spec.rooms.length === 1) parts.push(`${spec.rooms[0]}-комнатная`);
  else if (spec.rooms.length > 1) {
    parts.push(`${Math.min(...spec.rooms)}-${Math.max(...spec.rooms)} комнаты`);
  }
  parts.push(spec.kind ? KIND_WORD[spec.kind] ?? spec.kind : 'объект');
  if (spec.deal) parts.push(spec.deal === 'rent' ? 'в аренду' : 'на продажу');

  const cur = spec.currency === 'KGS' ? 'сом' : spec.currency === 'USD' ? 'долларов' : '';
  // Разряды обычным пробелом, а не тем неразрывным, что ставит
  // toLocaleString: фраза уезжает в адрес ссылки и обратно в разбор, и
  // невидимый символ там однажды обернулся бы «не понял вопрос».
  const money = (v: number) =>
    `${String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}${cur ? ` ${cur}` : ''}`;
  if (spec.budgetMin !== null && spec.budgetMax !== null) {
    parts.push(`от ${money(spec.budgetMin)} до ${money(spec.budgetMax)}`);
  } else if (spec.budgetMax !== null) parts.push(`до ${money(spec.budgetMax)}`);
  else if (spec.budgetMin !== null) parts.push(`от ${money(spec.budgetMin)}`);

  if (spec.zone) parts.push(`в ${spec.zone}`);
  return parts.join(' ');
}

/**
 * Чипы к выдаче подбора: каждый ослабляет ОДНО условие.
 *
 * Пустая выдача — честный ответ, но ответ тупиковый: агент видит ноль и
 * уходит. Чип превращает его в следующий шаг, и шаг осмысленный: снять
 * район, поднять бюджет, расширить комнатность. Именно то, что агент
 * сделал бы руками, перебрав формулировки.
 *
 * Чипа «убрать вид» или «убрать сделку» нет нарочно: клиенту нужна
 * квартира в аренду, и показать ему вместо неё участок на продажу — не
 * расширение запроса, а другой запрос.
 */
export function pickChips(spec: QuerySpec, phrase: string): Chip[] {
  const chips: Chip[] = [];

  if (spec.zone) {
    chips.push({ label: 'без района', q: phraseOf({ ...spec, zone: null }) });
  }
  if (spec.budgetMax !== null) {
    // Двадцать процентов, а не круглая сумма: шаг должен быть заметен и
    // на 500 долларах аренды, и на 60 тысячах продажи.
    const up = Math.round((spec.budgetMax * 1.2) / 1000) * 1000 || spec.budgetMax + 1;
    chips.push({ label: 'бюджет выше на 20%', q: phraseOf({ ...spec, budgetMax: up }) });
  }
  if (spec.rooms.length === 1) {
    const r = spec.rooms[0];
    const wider = [r - 1, r, r + 1].filter((x) => x >= 1);
    chips.push({ label: '±1 комната', q: phraseOf({ ...spec, rooms: wider }) });
  }
  if (spec.rooms.length > 0) {
    chips.push({ label: 'любая комнатность', q: phraseOf({ ...spec, rooms: [] }) });
  }

  return take(chips, phrase);
}
