import 'server-only';
import { all, batch, from_now, newId, now, one, stmt } from './sql';
import { jsonArray } from './sql';
import {
  objectMatchesRequirement, requirementNarrows,
  type MatchObject, type Requirement,
} from '@/lib/match/requirement';
import { publicPlace } from '../address';
import { money } from '../list-params';
import { plural } from '../plural';

/**
 * Трек-прогон: новые подходящие объекты становятся задачей агенту.
 *
 * Отслеживаемая заявка — «живой запрос» из разбора LeoHub. Раз в сутки
 * расписание смотрит: не появился ли в каталоге объект, подходящий под
 * заявку. Появились — агенту заводится ОДНА задача на прогон со всеми
 * находками, и дальше её подхватывают обычные напоминания и бот. Своего канала
 * доставки трек не заводит: задача и есть канал, а конвейер напоминаний
 * уже построен.
 *
 * ПОЧЕМУ ЗАДАЧА, А НЕ ОТДЕЛЬНАЯ ЛЕНТА. Новый объект по заявке — это не
 * «к сведению», а повод позвонить клиенту сегодня. Задача ставит его в
 * тот же список дел, где агент и так живёт, а не в отдельную вкладку,
 * которую надо не забыть открыть.
 *
 * ПОЧЕМУ ОДНА. Задача заводилась на каждую пару «объект и заявка», и три
 * новых объекта при четырёхстах отслеживаемых заявках давали агенту
 * двести семьдесят задач за день. Список, который нельзя разобрать, не
 * разбирают вовсе, и настоящие дела терялись под ним.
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

/** Сколько свежих объектов смотрим за прогон. */
const PER_RUN = 100;

/** Сколько объектов назвать в тексте задачи: он уходит и в Telegram. */
const NAMED = 10;

/** Указан ли бюджет хоть с одной стороны: без него робот заявку не берёт. */
const hasBudget = (r: {
  budget_min_minor: number | null; budget_max_minor: number | null;
}) => r.budget_min_minor !== null || r.budget_max_minor !== null;

export type TrackReport = {
  requirements: number;
  /** Задач заведено — по одной на агента с находками. */
  tasks: number;
  /** Пар «объект и заявка» в них. */
  finds: number;
};

type Fresh = {
  id: string; deal_type: 'rent' | 'sale'; kind: string; address: string;
  zone: string | null; landmark: string | null; city: string | null;
  rooms: number | null; area: number | null; price: number; currency: string;
};

/** «5 новых объектов по вашим заявкам» и строка на каждый. */
function taskBody(found: Array<{ object: Fresh; clients: number }>): string {
  const n = found.length;
  const lines = found.slice(0, NAMED).map(({ object: o, clients }) => [
    `• ${publicPlace(o)}`,
    o.rooms ? `, ${o.rooms}-комн.` : '',
    o.area ? `, ${o.area} м²` : '',
    `, ${money(Math.round(o.price), o.currency)}`,
    ` — подходит ${clients} ${plural(clients, 'клиенту', 'клиентам', 'клиентам')}`,
  ].join(''));
  if (n > NAMED) lines.push(`…и ещё ${n - NAMED}`);
  return [
    `${n} ${plural(n, 'новый объект', 'новых объекта', 'новых объектов')} по вашим заявкам`,
    ...lines,
  ].join('\n');
}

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

  // Свежие объекты спрашиваются один раз на отметку и вид сделки: у почти
  // всех заявок отметка одна, от прошлого прогона, и девятьсот заявок
  // задавали бы базе девятьсот одинаковых вопросов.
  const cache = new Map<string, Promise<Fresh[]>>();
  const freshSince = (since: string, deal: string) => {
    const key = `${deal} ${since}`;
    let hit = cache.get(key);
    if (!hit) {
      hit = all<Fresh>(
        `select o.id, o.deal_type, o.kind, o.address, o.zone, o.landmark, o.city,
                o.rooms, o.area, o.price_minor / 100.0 as price, o.currency
           from objects o
          where o.publication_state = 'published'
            and o.published_at is not null and o.published_at > ?
            and o.deal_type = ?
          order by o.published_at
          limit ?`,
        since, deal, PER_RUN,
      );
      cache.set(key, hit);
    }
    return hit;
  };

  type AgentRun = {
    checked: string[];
    found: Map<string, { object: Fresh; reqs: string[] }>;
  };
  const byAgent = new Map<string, AgentRun>();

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
    // Заявка БЕЗ БЮДЖЕТА тоже ждёт: так решил Мирбек 29.12.2026. Из 159
    // заявок первой дневной задачи бюджет был у 18, и одному клиенту
    // предлагались офисы и за 120, и за 608 тысяч — такой список не
    // обзванивают. Бюджет впишут — следующий прогон её возьмёт.
    //
    // Правило стоит ТОЛЬКО здесь, а не в общем подборе: на карточке
    // заявки агент смотрит сам и вправе увидеть всё похожее.
    //
    // Отметку просмотра всё равно двигаем — ниже, общим путём: иначе
    // каждый прогон перебирал бы те же заявки заново.
    const ready = hasBudget(r) && requirementNarrows(req);

    // Только опубликованные ПОЗЖЕ отметки — то есть новые с прошлого
    // прогона. Объект, который уже был в каталоге, когда включили
    // отслеживание, — это история, а не новость.
    const objects = ready ? await freshSince(since, r.deal_type) : [];

    const mine: AgentRun = byAgent.get(r.agent_id) ?? { checked: [], found: new Map() };
    byAgent.set(r.agent_id, mine);
    mine.checked.push(r.id);

    for (const o of objects) {
      const obj: MatchObject = {
        deal_type: o.deal_type, kind: o.kind, address: o.address, zone: o.zone,
        rooms: o.rooms, area: o.area, price: o.price, currency: o.currency,
      };
      if (!objectMatchesRequirement(req, obj, rate)) continue;
      const hit = mine.found.get(o.id) ?? { object: o, reqs: [] };
      hit.reqs.push(r.id);
      mine.found.set(o.id, hit);
    }
  }

  let tasks = 0;
  let finds = 0;

  for (const [agentId, { checked, found }] of byAgent) {
    // Отметку двигаем всегда, даже когда совпадений не было: иначе каждый
    // прогон пересматривал бы одни и те же свежие объекты заново.
    const writes = [stmt(
      `update requirements set tracked_checked_at = ?
        where id in (select value from json_each(?))`,
      at, JSON.stringify(checked),
    )];

    if (found.size > 0) {
      // Первым — объект, который подошёл большему числу клиентов.
      const list = [...found.values()].sort((a, b) => b.reqs.length - a.reqs.length);
      const id = newId();
      const pairs = list.flatMap((f) => f.reqs.map((req) => [f.object.id, req]));

      writes.push(
        stmt(
          `insert into activities (id, kind, entity_type, entity_id, agent_id, body,
                                   due_at, done, is_shared, created_at, updated_at)
           values (?, 'task', 'object', ?, ?, ?, ?, 0, 0, ?, ?)`,
          id, list[0].object.id, agentId,
          taskBody(list.map((f) => ({ object: f.object, clients: f.reqs.length }))),
          due, at, at,
        ),
        stmt(
          `insert into track_finds (activity_id, object_id, requirement_id)
           select ?, json_extract(value, '$[0]'), json_extract(value, '$[1]')
             from json_each(?)`,
          id, JSON.stringify(pairs),
        ),
      );
      tasks++;
      finds += pairs.length;
    }

    // Батч на агента: задача, находки и сдвиг отметок одной транзакцией.
    // Если прогон оборвётся между агентами, обработанные останутся
    // обработанными, а не повторятся.
    await batch(writes);
  }

  return { requirements: reqs.length, tasks, finds };
}
