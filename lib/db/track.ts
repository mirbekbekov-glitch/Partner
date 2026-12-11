import 'server-only';
import { all, batch, from_now, newId, now, one, stmt } from './sql';
import { jsonArray } from './sql';
import {
  objectMatchesRequirement, requirementNarrows,
  type MatchObject, type Requirement,
} from '@/lib/match/requirement';

/**
 * Трек-прогон: новые подходящие объекты становятся задачами агенту.
 *
 * Отслеживаемая заявка — «живой запрос» из разбора LeoHub. Раз в сутки
 * расписание смотрит: не появился ли в каталоге объект, подходящий под
 * заявку. Появился — агенту заводится задача «посмотрите объект», и
 * дальше её подхватывают обычные напоминания и бот. Своего канала
 * доставки трек не заводит: задача и есть канал, а конвейер напоминаний
 * уже построен.
 *
 * ПОЧЕМУ ЗАДАЧА, А НЕ ОТДЕЛЬНАЯ ЛЕНТА. Новый объект по заявке — это не
 * «к сведению», а повод позвонить клиенту сегодня. Задача ставит его в
 * тот же список дел, где агент и так живёт, а не в отдельную вкладку,
 * которую надо не забыть открыть.
 *
 * НОВЫМ СЧИТАЕТСЯ ОПУБЛИКОВАННЫЙ ПОЗЖЕ отметки tracked_checked_at.
 * published_at ставится один раз и не меняется (инвариант 5), поэтому
 * объект пересекает эту границу ровно однажды — и задача по нему не
 * повторяется, сколько бы ни было прогонов. Отметка двигается на «сейчас»
 * после каждого прогона.
 *
 * Прогон идёт БЕЗ сессии агента, как и рассылка напоминаний, поэтому
 * активность вставляется напрямую, а не через createActivity (та требует
 * сессию и проверяет права — здесь проверять нечего, автор задачи сам
 * агент заявки).
 */

/** Срок задачи по найденному объекту: через два часа, чтобы попасть в
 *  ближайшую рассылку как «скоро срок», а не «просрочено». */
const TASK_DUE_MS = 2 * 60 * 60 * 1000;

/** Сколько свежих объектов смотрим на заявку за прогон. */
const PER_REQUIREMENT = 100;

export type TrackReport = {
  requirements: number;
  tasks: number;
};

/** Курс доллара: бюджет заявки в долларах, цена объекта бывает в сомах. */
async function usdRate(): Promise<number | null> {
  const row = await one<{ som_per_unit: number }>(
    `select som_per_unit from fx_rates where code = 'USD'`,
  );
  return row?.som_per_unit ?? null;
}

export async function trackRequirements(): Promise<TrackReport> {
  const rate = await usdRate();
  const at = now();
  const due = from_now(TASK_DUE_MS);

  // Отслеживаются только живые заявки. По закрытой или проигранной
  // звонить незачем: клиент уже не ищет.
  const reqs = await all<{
    id: string; agent_id: string; deal_type: 'rent' | 'sale';
    budget_min_minor: number | null; budget_max_minor: number | null;
    budget_currency: string;
    zones: string; rooms: string; kinds: string;
    area_min: number | null; area_max: number | null;
    tracked_checked_at: string | null; created_at: string;
  }>(
    `select id, agent_id, deal_type, budget_min_minor, budget_max_minor,
            zones, rooms, kinds, area_min, area_max, budget_currency,
            tracked_checked_at, created_at
       from requirements
      where tracked = 1 and status not in ('closed', 'lost', 'in_deal')`,
  );

  let tasks = 0;

  for (const r of reqs) {
    const since = r.tracked_checked_at ?? r.created_at;

    const req: Requirement = {
      deal_type: r.deal_type,
      budgetMin: r.budget_min_minor === null ? null : r.budget_min_minor / 100,
      budgetMax: r.budget_max_minor === null ? null : r.budget_max_minor / 100,
      budgetCurrency: r.budget_currency,
      zones: jsonArray<string>(r.zones),
      rooms: jsonArray<number>(r.rooms),
      // Новые условия трек тоже обязан учитывать: иначе клиенту,
      // ищущему дом до 150 м², прилетала бы задача про гараж.
      kinds: jsonArray<string>(r.kinds),
      areaMin: r.area_min,
      areaMax: r.area_max,
    };

    // Заявка, которая ничего не сужает, отсеивается ДО перебора объектов
    // и даже до запроса за ними. То же правило стоит в
    // objectMatchesRequirement, здесь оно только раньше: спрашивать сотню
    // объектов, чтобы сто раз получить «нет», незачем.
    //
    // Отметку просмотра всё равно двигаем — ниже, общим путём: иначе
    // каждый прогон перебирал бы те же заявки заново.
    const narrows = requirementNarrows(req);

    // Только опубликованные ПОЗЖЕ отметки — то есть новые с прошлого
    // прогона. Объект, который уже был в каталоге, когда включили
    // отслеживание, — это история, а не новость.
    const objects = !narrows ? [] : await all<{
      id: string; deal_type: 'rent' | 'sale'; kind: string; address: string;
      zone: string | null; rooms: number | null; area: number | null;
      price: number; currency: string;
    }>(
      `select o.id, o.deal_type, o.kind, o.address, o.zone, o.rooms, o.area,
              o.price_minor / 100.0 as price, o.currency
         from objects o
        where o.publication_state = 'published'
          and o.published_at is not null and o.published_at > ?
          and o.deal_type = ?
        order by o.published_at
        limit ?`,
      since, r.deal_type, PER_REQUIREMENT,
    );

    const writes = [];
    for (const o of objects) {
      const obj: MatchObject = {
        deal_type: o.deal_type, kind: o.kind, address: o.address, zone: o.zone,
        rooms: o.rooms, area: o.area, price: o.price, currency: o.currency,
      };
      if (!objectMatchesRequirement(req, obj, rate)) continue;

      const body = [
        'Новый объект по заявке: ',
        o.address,
        o.rooms ? `, ${o.rooms}-комн.` : '',
        `, ${Math.round(o.price).toLocaleString('ru-RU')} ${o.currency}`,
        '. Нашло отслеживание — посмотрите, подходит ли клиенту.',
      ].join('');

      writes.push(stmt(
        `insert into activities (id, kind, entity_type, entity_id, agent_id, body,
                                 due_at, done, is_shared, created_at, updated_at)
         values (?, 'task', 'requirement', ?, ?, ?, ?, 0, 0, ?, ?)`,
        newId(), r.id, r.agent_id, body, due, at, at,
      ));
      tasks++;
    }

    // Отметку двигаем всегда, даже когда совпадений не было: иначе каждый
    // прогон пересматривал бы одни и те же свежие объекты заново.
    writes.push(stmt(
      `update requirements set tracked_checked_at = ? where id = ?`, at, r.id,
    ));

    // Батч на заявку: задачи и сдвиг отметки одной транзакцией. Если
    // прогон оборвётся между заявками, уже обработанные останутся
    // обработанными, а не повторятся.
    for (let i = 0; i < writes.length; i += 100) {
      await batch(writes.slice(i, i + 100));
    }
  }

  return { requirements: reqs.length, tasks };
}
