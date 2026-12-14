import { plural } from './plural';
/**
 * Подписи видов недвижимости для кабинета.
 *
 * Отдельно от публичного словаря lib/i18n.ts намеренно: тот знает четыре
 * языка и обслуживает посетителя, а кабинет русский. Тащить в кабинет
 * выбор языка только ради одной строки — лишняя связь между частями,
 * которые живут по разным правилам.
 */
export const KIND_LABEL: Record<string, string> = {
  flat: 'квартира',
  room: 'комната',
  house: 'дом',
  townhouse: 'таунхаус',
  land: 'участок',
  commercial: 'коммерческая',
  garage: 'гараж',
};

/**
 * Площадь словами: «60–90 м²», «от 60 м²», «до 90 м²».
 *
 * Пустая строка, когда не указано ничего, а не прочерк: эта строка идёт
 * внутри перечисления условий, и «—» между бюджетом и районом читался бы
 * как ошибка, а не как «любая».
 *
 * Общая, а не по копии на каждом экране: список потребностей и карточка
 * показывают одно и то же число, и разъехавшиеся подписи заставили бы
 * агента сверять, где правда.
 */
export function areaText(min: number | null, max: number | null): string {
  if (min == null && max == null) return '';
  if (min != null && max != null) return `${min}–${max} м²`;
  return min != null ? `от ${min} м²` : `до ${max} м²`;
}

/**
 * Для чего берут — закрытый список.
 *
 * Открытым полем это было бы бесполезно: отфильтровать «под сдачу» от
 * «жить самому» по свободному тексту нельзя, а именно за фильтр это поле
 * и заводится. При равном бюджете агент предложит разное: тому, кто
 * будет сдавать, важна окупаемость и близость к университету, тому, кто
 * будет жить, — школа и тишина.
 *
 * «Перепродажа» и «вложение» разные: первая считает срок, вторая — доход.
 */
export const PURPOSE_LABEL: Record<string, string> = {
  live: 'жить самому',
  rent_out: 'под сдачу',
  invest: 'вложение',
  business: 'под свой бизнес',
  resale: 'перепродажа',
};

/** Порядок в форме: от самого частого к самому редкому. */
export const PURPOSES = ['live', 'rent_out', 'business', 'invest', 'resale'] as const;

/**
 * Подробный вид помещения — то, что человек выбрал на самом деле.
 *
 * KIND_LABEL выше показывает огрублённое значение, и «коммерческая» в
 * ленте не отвечает на вопрос, звонить ли агенту по офисам или по
 * складам. Здесь — точное.
 */
export const SPACE_LABEL: Record<string, string> = {
  flat: 'квартира',
  room: 'комната, подселение',
  house: 'дом',
  townhouse: 'таунхаус',
  land: 'участок',
  garage: 'гараж, паркинг',
  office: 'офис',
  cabinet: 'кабинет',
  building: 'здание целиком',
  retail: 'торговое помещение',
  warehouse: 'склад',
  production: 'производство',
  desk: 'рабочее место в коворкинге',
};

/**
 * Срок аренды словами: «от 90 до 180 дней», «от года», «до месяца».
 *
 * Дни переводятся в привычные единицы только для глаз — в базе остаются
 * дни. Иначе пришлось бы хранить и единицу, и число, и держать их в
 * согласии.
 */
export function termLabel(min: number | null, max: number | null): string | null {
  if (!min && !max) return null;

  const word = (days: number): string => {
    if (days % 365 === 0) {
      const years = days / 365;
      // Своё правило здесь врало за двадцаткой: «21 лет» вместо «21 год».
      return `${years} ${plural(years, 'год', 'года', 'лет')}`;
    }
    if (days % 30 === 0) {
      const months = days / 30;
      return `${months} мес.`;
    }
    return `${days} дн.`;
  };

  if (min && max) return `${word(min)} — ${word(max)}`;
  if (min) return `от ${word(min)}`;
  return `до ${word(max!)}`;
}

/**
 * Пожелание по этажу. Ключи лежат в базе, подписи показываются людям.
 *
 * Набор держит код, а не CHECK в базе: пожелания ещё будут расти, а
 * CHECK под правилом «только add column» потом не изменить. Здесь же
 * проверяется и пришедшее из формы — чужое значение не роняет заявку, а
 * просто не сохраняется.
 */
export const FLOOR_LABEL: Record<string, string> = {
  any: 'Не важно',
  not_first: 'Не первый',
  not_last: 'Не последний',
  not_first_last: 'Не первый и не последний',
};

export function isFloorPref(value: string | null | undefined): boolean {
  return Boolean(value && Object.prototype.hasOwnProperty.call(FLOOR_LABEL, value));
}

/** Подпись для показа. Пусто и «не важно» — одно и то же. */
export function floorLabel(value: string | null | undefined): string {
  return (value && FLOOR_LABEL[value]) || FLOOR_LABEL.any;
}

/**
 * Виды недвижимости для фильтра — и что за каждым пунктом стоит.
 *
 * «Жилая» — не вид, а группа: в словаре её нет, но спрашивают именно
 * так, потому что в Битриксе вид был крупнее нашего. Поэтому пункт
 * раскрывается в четыре вида, а не ищет значение «residential»,
 * которого в базе не существует.
 *
 * «Не указан» нужен не меньше остальных: вида нет у 612 заявок из 1343,
 * и без этого пункта любой выбранный вид молча прятал бы половину
 * базы — а так её можно найти и дозаполнить.
 */
export const KIND_FILTER: Array<{ key: string; label: string; kinds: string[] }> = [
  { key: 'residential', label: 'жилая', kinds: ['flat', 'room', 'house', 'townhouse'] },
  { key: 'flat', label: 'квартира', kinds: ['flat'] },
  { key: 'room', label: 'комната', kinds: ['room'] },
  { key: 'house', label: 'дом', kinds: ['house'] },
  { key: 'townhouse', label: 'таунхаус', kinds: ['townhouse'] },
  { key: 'land', label: 'участок', kinds: ['land'] },
  { key: 'commercial', label: 'коммерческая', kinds: ['commercial'] },
  { key: 'garage', label: 'гараж', kinds: ['garage'] },
  { key: 'none', label: 'не указан', kinds: [] },
];

/** Виды за пунктом фильтра. Пустой массив у «не указан» — это не «любой». */
export const kindsOf = (key: string | null): string[] | null =>
  KIND_FILTER.find((k) => k.key === key)?.kinds ?? null;

/** Статусы потребности по-русски. Один словарь на список и карточку:
 *  карточка показывала сырое «new», потому что своего словаря у неё не было. */
export const REQ_STATUS_RU: Record<string, string> = {
  new: 'новая',
  qualified: 'квалифицирована',
  in_showings: 'в показах',
  in_deal: 'в сделке',
  closed: 'закрыта',
  lost: 'отвал',
};

/**
 * Пункты отбора по статусу.
 *
 * Шире, чем сами статусы, ровно на один. «Отказ от сотрудничества» в базе
 * не статус, а этап при статусе lost — седьмого значения CHECK статуса не
 * знает. Но ищут его именно как статус: это список на повторный обзвон, и
 * без своего пункта он тонет в пяти тысячах провальных заявок. Отвал при
 * этом отбирается БЕЗ отказов — иначе он показывает провал, которого не
 * было (lib/db/cabinet.ts, requirementList).
 */
export const REQ_STATUS_FILTER: Record<string, string> = {
  ...REQ_STATUS_RU,
  closed: 'закрыто нами',
  self_found: 'нашли сами',
  refused: 'отказ от сотрудничества',
};

/**
 * Текст пожеланий отдельно от справки о происхождении.
 *
 * При переносе из Битрикса к словам клиента дописан хвост «Из Битрикс24:
 * воронка «…», стадия «…», заведена …». В карточке он сливался с самим
 * запросом, и «массажный салон» терялся в служебной строке втрое длиннее.
 */
export function splitRequirementText(text: string | null): { wish: string; source: string } {
  const full = (text ?? '').trim();
  const at = full.indexOf('Из Битрикс24:');
  if (at < 0) return { wish: full, source: '' };
  return { wish: full.slice(0, at).trim(), source: full.slice(at).trim() };
}

export type Tone = 'info' | 'ok' | 'warn' | 'muted';

/**
 * Тон метки статуса заявки. Новая — янтарная: её ещё никто не
 * разобрал, и это единственное состояние, которое требует действия
 * прямо сейчас. В работе — синие, в сделке и закрытые — зелёные, отвал —
 * серый, чтобы не спорил за внимание с живыми.
 */
export const REQ_STATUS_TONE: Record<string, Tone> = {
  new: 'warn', qualified: 'info', in_showings: 'info',
  in_deal: 'ok', closed: 'ok', lost: 'muted',
};

/** Тон публикации объекта: на сайте — зелёный, черновик — янтарный, снят — серый. */
export const PUBLICATION_TONE: Record<string, Tone> = {
  published: 'ok', draft: 'warn', withdrawn: 'muted',
};

/**
 * ЭТАПЫ СПРОСА — по образцу воронок Битрикса, откуда пришли заявки.
 *
 * Статус заявки в базе ограничен CHECK'ом из шести значений, и новое
 * туда добавить можно только пересозданием таблицы, а с ней каскадом
 * связаны подборы. Поэтому этап — отдельная колонка stage рядом со
 * статусом, как этап работы с объектом рядом с мандатом (0041). Статус
 * при этом остаётся грубым и верным: у каждого этапа есть свой базовый
 * статус, и всё, что смотрит на статус (отслеживание, фильтры,
 * инвариант 2), продолжает работать как раньше.
 *
 * Наборы у аренды и покупки различаются хвостом, как в Битриксе: у аренды
 * «В ожидании», у покупки «Royalololo» — этап под проект Royal ololo.
 */
export type DemandStage = {
  key: string;
  title: string;
  /** Статус в базе, который этот этап означает. */
  status: 'new' | 'qualified' | 'in_showings';
};

const COMMON_STAGES: DemandStage[] = [
  { key: 'new', title: 'Новая', status: 'new' },
  { key: 'qualified', title: 'Квалифицирована', status: 'qualified' },
  { key: 'kp_sent', title: 'КП отправлено', status: 'qualified' },
  { key: 'showings', title: 'Показы', status: 'in_showings' },
  { key: 'deciding', title: 'Принимают решение', status: 'in_showings' },
];

export const DEMAND_STAGES: Record<'rent' | 'sale', DemandStage[]> = {
  rent: [...COMMON_STAGES, { key: 'waiting', title: 'В ожидании', status: 'in_showings' }],
  sale: [...COMMON_STAGES, { key: 'royal', title: 'Royalololo', status: 'in_showings' }],
};

/**
 * ЧЕМ ЗАЯВКА КОНЧИЛАСЬ — три исхода, и каждый ставится щелчком.
 *
 * Раньше завершать можно было только через «Редактировать»: на полосе
 * этапов «Закрыта» была нарисована, но не нажималась. Агент открывал
 * карточку, искал форму, менял статус — и так на каждой заявке. При
 * пяти тысячах заявок это не мелкое неудобство, а причина не отмечать
 * исход вовсе.
 *
 * Причину исхода раньше пришлось бы спрашивать отдельным полем — и
 * именно поэтому завершение не пускали на доску. Теперь спрашивать
 * нечего: ПРИЧИНА И ЕСТЬ НАЗВАНИЕ ЭТАПА. «Закрыто нами» — сдали или
 * продали через нас. «Нашли сами» — клиент снял или купил мимо нас, и
 * это провал, как бы хорошо ни шла работа до того. «Отказ от
 * сотрудничества» — не провал вовсе: с такими связываются повторно.
 *
 * В базе два последних лежат под статусом lost: CHECK статуса знает
 * шесть значений, и седьмое добавить можно только пересозданием
 * таблицы, а с ней каскадом связаны подборы. Различает их этап, и по
 * нему же они отбираются — иначе список на повторный обзвон растворился
 * бы в пяти тысячах провальных заявок.
 */
export const DEMAND_FINAL: Array<{
  key: string;
  title: string;
  status: 'closed' | 'lost';
  /** Причина закрытия. Для «закрыто нами» её нет: это не провал. */
  reason: string | null;
}> = [
  { key: 'closed', title: 'Закрыто нами', status: 'closed', reason: null },
  { key: 'self_found', title: 'Нашли сами', status: 'lost', reason: 'нашли сами' },
  { key: 'refused', title: 'Отказ от сотрудничества', status: 'lost',
    reason: 'отказ от сотрудничества' },
];

/** Этапы, которые ставит не щелчок, а сделка. */
export const DEMAND_LOCKED: Array<{ key: string; title: string }> = [
  { key: 'in_deal', title: 'В сделке' },
  ...DEMAND_FINAL.map((s) => ({ key: s.key, title: s.title })),
];

/** Где заявка на доске: этап, а если его нет — то, что следует из статуса. */
export function demandStageOf(status: string, stage: string | null): string {
  // Названные исходы проверяются ДО статуса: статусом они lost, и
  // проверка статуса первой стёрла бы их в общий провал. А разница
  // существенная: «нашли сами» — провал, «отказ от сотрудничества» —
  // список на повторный обзвон.
  if (stage === 'refused' || stage === 'self_found') return stage;
  if (status === 'in_deal' || status === 'closed' || status === 'lost') return status;
  if (stage) return stage;
  return status === 'in_showings' ? 'showings' : status;
}

/** Название этапа для подписи; для статусов вне доски — их русское имя. */
export function demandStageTitle(deal: 'rent' | 'sale', key: string): string {
  return DEMAND_STAGES[deal].find((s) => s.key === key)?.title
    ?? DEMAND_LOCKED.find((s) => s.key === key)?.title
    ?? REQ_STATUS_RU[key] ?? key;
}

/** Тон метки этапа: новая — внимание, в работе — синий, сделка — зелёный. */
export function demandStageTone(key: string): Tone {
  // Отказ не серый: серое читается как «забудь», а по этим и надо
  // перезвонить. Янтарный — «вернуться к этому».
  if (key === 'new' || key === 'refused') return 'warn';
  if (key === 'in_deal' || key === 'closed') return 'ok';
  if (key === 'lost' || key === 'self_found') return 'muted';
  return 'info';
}

/**
 * ВИД КОММЕРЦИИ — один список на объект и на потребность.
 *
 * Пока он лежал только в форме объекта, потребность не могла сказать,
 * что человек ищет магазин: в ней был лишь тип «коммерческая», один на
 * склад, кабинет и общепит. Подбор по такому типу приносит всё подряд.
 *
 * Коды те же, что у объектов (lib/mhouse.ts, COMMERCIAL_CODE) — иначе
 * совпадение «ищет retail» и «объект retail» пришлось бы переводить
 * словарём, и перевод однажды разошёлся бы.
 */
export const COMMERCIAL_KINDS: [string, string][] = [
  ['office', 'офис'],
  ['cabinet', 'кабинет'],
  ['desk', 'рабочее место в коворкинге'],
  ['building', 'здание целиком'],
  ['retail', 'магазин, бутик'],
  ['container', 'торговый контейнер'],
  ['warehouse', 'склад'],
  ['production', 'цех, завод, мастерская'],
  ['catering', 'ресторан, кафе, общепит'],
  ['hotel', 'отель, хостел, зона отдыха'],
  ['auto', 'автосервис, автомойка'],
  ['beauty', 'салон красоты'],
  ['medical', 'медцентр, аптека'],
  ['agriculture', 'сельское хозяйство'],
];

export const COMMERCIAL_LABEL: Record<string, string> =
  Object.fromEntries(COMMERCIAL_KINDS);

/**
 * ТРЕБОВАНИЯ К ПОМЕЩЕНИЮ — то, из-за чего отказываются на пороге.
 *
 * Семь галочек, а не пятнадцать полей. Отобраны по одному признаку: от
 * каждой зависит, поедет клиент смотреть или нет. Высота потолков,
 * проходимость и число сотрудников так не работают — они уточняются на
 * показе и живут в свободном тексте.
 *
 * Цветочному решают витрина, первый этаж и вода; кафе — вытяжка и
 * мощность; складу — ворота и подъезд. Поэтому список общий, а не свой
 * на каждый вид деятельности: один набор помнится, четырнадцать — нет.
 */
export const NEEDS: [string, string][] = [
  ['first_floor', 'первый этаж'],
  ['own_entrance', 'отдельный вход'],
  ['window', 'витрина, фасад на улицу'],
  ['water', 'вода и канализация'],
  ['hood', 'вытяжка, вентиляция'],
  ['power', 'большая мощность, кВт'],
  ['parking', 'парковка'],
  ['ready', 'готово к въезду, без ремонта'],
];

export const NEED_LABEL: Record<string, string> = Object.fromEntries(NEEDS);

/** Чужое значение из формы не роняет сохранение, а просто не ложится. */
export const cleanCodes = (
  values: string[] | null | undefined,
  dict: Record<string, string>,
): string[] =>
  (values ?? []).filter((v) => Object.prototype.hasOwnProperty.call(dict, v));
