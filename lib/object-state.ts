/**
 * Состояние публикации по-русски.
 *
 * Отдельным модулем, а не в странице списка: карточка объекта показывала
 * сырое значение из базы — «published» вместо «опубликован». Внутреннее
 * слово на экране агента это не мелочь: оно выдаёт, что показывают не
 * продукт, а таблицу.
 */
export const STATE_RU: Record<string, string> = {
  draft: 'черновик',
  published: 'опубликован',
  // «withdrawn» в базе — это архив на экране: объект ушёл с рынка, но не
  // удалён и его можно восстановить. «Снят» звучало как край пути, а он
  // не край.
  withdrawn: 'в архиве',
};

/**
 * Почему объект ушёл в архив.
 *
 * Состояние у архивного объекта одно — «withdrawn», — но причин
 * несколько, и они не равнозначны. Три из них — исход сделки: объект
 * завершён, и кем: нами, самим собственником или агентом-партнёром
 * (соброкеридж). Четвёртая — пауза: объект временно неактуален и
 * вернётся. По паузе работа продолжится, по исходу закончена, и список
 * обязан их различать.
 *
 * Коды исхода не говорят «продано» или «сдано»: то и другое — завершение
 * сделки, и у аренды оно значит ровно то же, что у продажи. Продано это
 * или сдано, решает тип объекта, а не отдельный код, иначе их пришлось
 * бы держать в согласии руками.
 *
 * Набор держит код, а не CHECK в базе: причины — продуктовая вещь, они
 * ещё будут расти, а CHECK под правилом «только add column» потом не
 * изменить. mandate_ended ставит не агент кнопкой, а расторжение мандата:
 * без договора объект в каталоге быть не может и уходит в архив сам.
 */
export const WITHDRAW_REASONS = [
  'paused',
  // Снято расписанием: агенту напомнили, что объявление пора подтвердить,
  // и за неделю ответа не было. Не исход сделки и не пауза, выбранная
  // человеком: объект просто некому подтвердить, и держать его на витрине
  // значит обманывать посетителя свежестью, которой нет.
  'unconfirmed',
  'closed_by_us',
  'closed_by_owner',
  'closed_by_partner',
  'mandate_ended',
] as const;

export type WithdrawReason = (typeof WITHDRAW_REASONS)[number];

export function isWithdrawReason(v: unknown): v is WithdrawReason {
  return typeof v === 'string' && (WITHDRAW_REASONS as readonly string[]).includes(v);
}

/** Три исхода сделки — то, что агент выбирает, завершая объект. */
export const CLOSE_OUTCOMES = ['closed_by_us', 'closed_by_owner', 'closed_by_partner'] as const;
export type CloseOutcome = (typeof CLOSE_OUTCOMES)[number];

/**
 * Причина архива по-русски. Исход завершения зависит от типа объекта:
 * у продажи «продано», у аренды «сдано» — одно завершение, разные слова.
 */
export function reasonLabel(reason: string, dealType: 'rent' | 'sale'): string | null {
  if (!isWithdrawReason(reason)) return null;
  if (reason === 'paused') return 'пауза';
  if (reason === 'unconfirmed') return 'не подтверждён';
  if (reason === 'mandate_ended') return 'расторгнут договор';
  const verb = dealType === 'sale' ? 'продано' : 'сдано';
  if (reason === 'closed_by_us') return `${verb} нами`;
  if (reason === 'closed_by_owner') return `${verb} собственником`;
  return `${verb} партнёром (соброкеридж)`; // closed_by_partner
}

/** «в архиве · продано нами» или просто состояние, если причины нет. */
export function stateLabel(
  state: string,
  reason?: string | null,
  dealType: 'rent' | 'sale' = 'sale',
): string {
  const base = STATE_RU[state] ?? state;
  if (state !== 'withdrawn' || !reason) return base;
  const tail = reasonLabel(reason, dealType);
  return tail ? `${base} · ${tail}` : base;
}

/**
 * Этапы работы с объектом до договора.
 *
 * Отдельно от publication_state: тот отвечает «видно ли объект на сайте»,
 * а это — «на чём стоит работа с собственником». Объект может быть
 * опубликован и при этом вестись без договора, и наоборот.
 *
 * Действуют, пока у объекта нет активного мандата. Появился — этап доски
 * определяет мандат, и колонка берётся оттуда. Набор держит код, а не
 * CHECK в базе: причина записана в миграции 0041.
 */
export const INTAKE_STAGES = ['new', 'calling', 'inspection', 'lost'] as const;

export type IntakeStage = (typeof INTAKE_STAGES)[number];

export const INTAKE_RU: Record<IntakeStage, string> = {
  new: 'новый объект',
  calling: 'обзвон',
  inspection: 'осмотр и оценка',
  lost: 'потерян',
};

export const isIntakeStage = (v: unknown): v is IntakeStage =>
  typeof v === 'string' && (INTAKE_STAGES as readonly string[]).includes(v);
