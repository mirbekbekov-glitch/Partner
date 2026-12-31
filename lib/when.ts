/**
 * ВРЕМЯ ПОКАЗЫВАЕТСЯ ПО БИШКЕКУ, А НЕ ПО ГРИНВИЧУ.
 *
 * Страницы кабинета собирает воркер, а у воркера часовой пояс UTC. Без
 * указания пояса `toLocaleString` считал временем сервера, и всё в
 * кабинете уезжало на шесть часов назад: звонок в 12:54 показывался как
 * 06:54, вечерний показ попадал на день раньше.
 *
 * Ошибка тихая — ни одна проверка её не ловит, а число на экране
 * выглядит настоящим. Нашлась, когда звонок из переписки Битрикса,
 * помеченный там 12:54, у нас оказался в 06:54: сошлось всё, кроме
 * часа.
 *
 * Пояс зашит, а не берётся у браузера. Агентство работает в Бишкеке, и
 * время сделки — бишкекское: агент из поездки должен видеть тот же час,
 * что коллега в офисе, иначе два человека говорят о разных временах,
 * глядя в одну строку. Понадобится второй город — это одно место.
 */
const ZONE = 'Asia/Bishkek';

/** Дата и время: «01.12.2026, 12:54». Пусто, когда времени нет. */
export const when = (v: string | null | undefined) =>
  v == null || v === ''
    ? ''
    : new Date(v).toLocaleString('ru-RU', {
        dateStyle: 'short', timeStyle: 'short', timeZone: ZONE,
      });

/** То же, но прочерком вместо пустоты — для таблиц, где колонка не должна зиять. */
export const whenOrDash = (v: string | null | undefined) => when(v) || '—';

/** Только дата: «01.12.2026». */
export const whenDate = (v: string | null | undefined) =>
  v == null || v === ''
    ? ''
    : new Date(v).toLocaleDateString('ru-RU', { timeZone: ZONE });

/** Дата словами: «1 дек. 2026 г.» — там, где цифры в ряд читаются хуже. */
export const whenDateLong = (v: string | null | undefined) =>
  v == null || v === ''
    ? ''
    : new Date(v).toLocaleDateString('ru-RU', { dateStyle: 'medium', timeZone: ZONE });

/** Пояс наружу: его просят форматирования со своим набором полей. */
export const TIME_ZONE = ZONE;

/**
 * Срок коротко — для полосы дел, где места на дату нет.
 *
 * «18:00» сегодня, «завтра 18:00», «вчера 18:00», «пт 18:00» внутри
 * недели, «3 дек.» дальше. День сравнивается ПО БИШКЕКУ, а не по
 * серверу: иначе вечерний показ после шести падал бы на «завтра», потому
 * что у воркера уже наступили новые сутки.
 */
export const whenShort = (v: string | null | undefined, at: Date = new Date()) => {
  if (v == null || v === '') return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';

  const time = d.toLocaleTimeString('ru-RU', {
    hour: '2-digit', minute: '2-digit', timeZone: ZONE,
  });

  const days = Math.round((dayNo(d) - dayNo(at)) / 86_400_000);

  if (days === 0) return time;
  if (days === 1) return `завтра ${time}`;
  if (days === -1) return `вчера ${time}`;
  if (days > 1 && days < 7) {
    const wd = d.toLocaleDateString('ru-RU', { weekday: 'short', timeZone: ZONE });
    return `${wd} ${time}`;
  }
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: ZONE });
};

/** Полночь бишкекских суток этой даты, числом — чтобы вычитать одно из другого. */
function dayNo(d: Date): number {
  const [day, month, year] = d
    .toLocaleDateString('ru-RU', {
      day: '2-digit', month: '2-digit', year: 'numeric', timeZone: ZONE,
    })
    .split('.');
  return Date.UTC(Number(year), Number(month) - 1, Number(day));
}

/**
 * Время из поля datetime-local — в UTC.
 *
 * Поле отдаёт «2026-12-30T15:00» без пояса, и набрал его человек в
 * Бишкеке. Сервер живёт в UTC и прочёл бы это как 21:00 по-нашему.
 * Уже полное время проходит как есть.
 */
export const fromInput = (v: string | null): string | null => {
  if (!v || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(v)) return v;
  const d = new Date(`${v}+06:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** Обратно: сохранённый миг — в поле datetime-local, по Бишкеку. */
export const toInput = (v: string | null | undefined): string => {
  const at = Date.parse(fromInput(v ?? null) ?? '');
  return Number.isNaN(at) ? '' : new Date(at + 6 * 3600_000).toISOString().slice(0, 16);
};
