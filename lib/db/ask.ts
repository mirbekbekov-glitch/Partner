import 'server-only';
import { requireAgent } from './session';
import {
  cabinetCounters, dealCounts, objectList, openRequirements, recentActivity,
  type ObjectListItem,
} from './cabinet';
import { agentMonths } from './stats';
import type { AskSpec } from '@/lib/ask/intent';

/**
 * Ответ на вопрос агента — числами из базы.
 *
 * Модель выбрала тему (lib/ai/ask.ts), а считает здесь база, и считает
 * теми же функциями, которыми живут страницы кабинета: objectList,
 * cabinetCounters, dealCounts, openRequirements, agentMonths,
 * recentActivity. Это не экономия кода, а то, ради чего всё: ответ
 * помощника и число на странице не могут разойтись, потому что считает
 * их один и тот же запрос с той же проверкой видимости.
 *
 * Поэтому помощник НЕ видит больше, чем агент. Своя выдача останется
 * своей: видимость сидит внутри этих функций, а не в фильтре поверх
 * них. Итоги по агентам доступны только админу — так же, как страница
 * сравнения, и отказ здесь честный, а не пустой ответ.
 */

/** Одна строка ответа: подпись и число или короткое значение. */
export type Fact = { label: string; value: string };

export type AskAnswer = {
  /** Одна фраза о том, что посчитано. */
  summary: string;
  facts: Fact[];
  /** Объекты, если вопрос был о них. Пусто — показывать нечего. */
  objects: ObjectListItem[];
  /** Куда пойти за подробностями. */
  link: { href: string; label: string } | null;
  /** Оговорка: чего в ответе нет и почему. */
  note: string | null;
};

const n = (v: number | null | undefined) =>
  v == null ? '—' : new Intl.NumberFormat('ru-RU').format(v);

const DEAL_RU = { rent: 'аренда', sale: 'продажа' } as const;

const STATE_RU: Record<string, string> = {
  draft: 'черновики', published: 'опубликованные', withdrawn: 'снятые',
};

/** Условия вопроса словами — для подписи «посчитано вот по чему». */
function conditions(spec: AskSpec): string {
  const parts: string[] = [];
  if (spec.deal) parts.push(DEAL_RU[spec.deal]);
  if (spec.state) parts.push(STATE_RU[spec.state] ?? spec.state);
  if (spec.zone) parts.push(spec.zone);
  if (spec.text) parts.push(`адрес: ${spec.text}`);
  if (spec.feedGapsOnly) parts.push('не уходят на house.kg');
  return parts.join(' · ');
}

export async function answerAsk(spec: AskSpec): Promise<AskAnswer> {
  const me = await requireAgent();
  const where = conditions(spec);

  if (spec.topic === 'summary') {
    const c = await cabinetCounters();
    return {
      summary: 'Сводка по вашему кабинету',
      facts: [
        { label: 'Объектов', value: n(c?.objects) },
        { label: 'Из них опубликовано', value: n(c?.published) },
        { label: 'Без активного мандата', value: n(c?.need_mandate) },
        { label: 'Контактов', value: n(c?.contacts) },
        { label: 'Открытых заявок', value: n(c?.open_requirements) },
        { label: 'Сделок в работе', value: n(c?.open_deals) },
        { label: 'Просроченных задач', value: n(c?.tasks_overdue) },
        { label: 'Новых обращений по объектам', value: n(c?.leads_new) },
      ],
      objects: [],
      link: { href: '/cabinet', label: 'Главная кабинета' },
      note: 'Считается только то, что видно вам: чужие объекты и контакты в эти числа не входят.',
    };
  }

  if (spec.topic === 'objects') {
    const page = await objectList({
      state: spec.state,
      // Состояние выбрано вопросом — значит, архив прятать нельзя:
      // «сколько у меня снятых» иначе ответило бы нулём.
      view: spec.state ? 'all' : 'active',
      deal: spec.deal,
      zone: spec.zone,
      q: spec.text,
      perPage: 200,
    });

    const rows = spec.feedGapsOnly
      ? page.rows.filter((o) => o.publication_state === 'published' && o.feed_gaps.length > 0)
      : page.rows;

    return {
      summary: spec.feedGapsOnly
        ? 'Опубликованные объекты, которые не уйдут на house.kg'
        : `Объекты${where ? `: ${where}` : ''}`,
      facts: [
        { label: 'Найдено', value: n(rows.length) },
        ...(spec.feedGapsOnly
          ? []
          : [{ label: 'Всего по этим условиям', value: n(page.total) }]),
      ],
      objects: rows.slice(0, 20),
      link: { href: '/cabinet/objects', label: 'Список объектов' },
      note: spec.feedGapsOnly
        ? 'У каждого показано, чего не хватает. Заполните — и объект попадёт в следующую выгрузку.'
        : rows.length > 20
          ? 'Показаны первые 20. Остальные — в списке объектов с теми же фильтрами.'
          : null,
    };
  }

  if (spec.topic === 'requirements') {
    const rows = await openRequirements(spec.deal);
    const withBudget = rows.filter((r) => r.budget_max != null).length;
    return {
      summary: `Открытые заявки клиентов${spec.deal ? `: ${DEAL_RU[spec.deal]}` : ''}`,
      facts: [
        { label: 'Открытых заявок', value: n(rows.length) },
        { label: 'С названным бюджетом', value: n(withBudget) },
      ],
      objects: [],
      link: { href: '/cabinet/requirements', label: 'Заявки' },
      note: 'Закрытые и проигранные заявки сюда не входят.',
    };
  }

  if (spec.topic === 'deals') {
    const counts = await dealCounts();
    return {
      summary: 'Сделки, в которых вы сторона',
      facts: [
        { label: 'В работе', value: n(counts.open) },
        { label: 'Завершено и сорвалось', value: n(counts.done) },
      ],
      objects: [],
      link: { href: '/cabinet/deals', label: 'Сделки' },
      note: 'Чужие сделки не видны — ни здесь, ни на странице сделок.',
    };
  }

  if (spec.topic === 'months') {
    if (me.role !== 'admin') {
      return {
        summary: 'Итоги по месяцам',
        facts: [],
        objects: [],
        link: { href: '/cabinet/deals', label: 'Свои сделки' },
        // Отказ, а не пустая сводка: сводка по всем агентам обошла бы
        // правило, по которому сделку видят только её стороны.
        note: 'Сводку по агентам и комиссиям видит только админ. Свои сделки — на странице сделок.',
      };
    }

    const stats = await agentMonths();
    const last = stats.months[stats.months.length - 1] ?? null;
    const feeOf = (i: number) => stats.agents.reduce((s, a) => s + (a.fee[i] ?? 0), 0);
    const lastIndex = stats.months.length - 1;

    return {
      summary: `Комиссии по месяцам${last ? ` (последний — ${last})` : ''}`,
      facts: [
        { label: 'Месяцев в сводке', value: n(stats.months.length) },
        { label: 'Агентов', value: n(stats.agents.length) },
        {
          label: last ? `Комиссия за ${last}, USD` : 'Комиссия, USD',
          value: lastIndex >= 0 ? n(Math.round(feeOf(lastIndex))) : '—',
        },
        {
          label: 'Комиссия за все месяцы, USD',
          value: n(Math.round(
            stats.months.reduce((s, _m, i) => s + feeOf(i), 0),
          )),
        },
      ],
      objects: [],
      link: { href: '/cabinet', label: 'Сводка на главной' },
      note: stats.skipped > 0
        ? `Пропущено закрытых сделок: ${stats.skipped} — валюта не доллары, а курса на тот день нет.`
        : 'Считаются только закрытые сделки: до закрытия суммы индикативны.',
    };
  }

  const items = await recentActivity(10);
  return {
    summary: 'Последнее, что вы делали',
    facts: [{ label: 'Записей', value: n(items.length) }],
    objects: [],
    link: { href: '/cabinet/activities', label: 'Задачи и события' },
    note: items.length === 0
      ? 'Пока ничего не записано: заметки и выполненные задачи попадут сюда.'
      : items.map((a) => `${a.entity_title ?? a.entity_type}: ${a.body ?? a.kind}`)
        .slice(0, 5).join(' · '),
  };
}
