import 'server-only';
import { all, batch, now, one, run, stmt } from './sql';
import { Conflict, Forbidden, NotFound } from './errors';
import { formatMinor } from './money';
import { plural } from '../plural';
import type { Button } from '../telegram-send';
import { auditStmt } from './audit';
import { siteUrl } from '../site';

/**
 * Актуальность объявлений: напоминание и снятие с витрины.
 *
 * Зачем вообще. Объявление, которое никто не трогал месяц, в каталоге
 * выглядит ровно как вчерашнее — и этим обманывает посетителя. Цена
 * устарела, квартира сдана, а карточка висит. Сам по себе объект не
 * протухает: кто-то должен сказать, что он ещё в силе.
 *
 * Подтверждение в площадке уже есть — confirmActual в objects.ts, третий
 * случай инварианта 5. Чего не было, так это повода его нажать. Здесь
 * ровно он: напоминание через неделю и снятие ещё через неделю.
 *
 * Решение принимается ЗДЕСЬ, доставка — в маршруте расписания. Разделение
 * не формальное: решение проверяемо тестами, отправка в Telegram — нет.
 */

/** Через сколько дней без подтверждения напоминаем. */
export const CONFIRM_AFTER_DAYS = 7;

/** И через сколько дней после напоминания снимаем, если ответа не было. */
export const HIDE_AFTER_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Причина снятия. Не исход сделки: объект не завершён, он просто не подтверждён. */
export const UNCONFIRMED = 'unconfirmed';

export type ActualityNudge = {
  object_id: string;
  telegram_id: number;
  /** «Юнусалиева / Джантошева, аренда, 70 м², 1 400 $». */
  label: string;
  days: number;
};

/** Сколько объектов в одном письме: дальше список перестают читать. */
export const PER_LETTER = 15;

export type ActualityLetter = {
  telegram_id: number;
  object_ids: string[];
  body: string;
  buttons: Button[][];
};

/** Что возвращает кнопка под письмом. */
export const actualButton = (id: string): string => `actual:${id}`;
export const actualFrom = (data: string): string | null =>
  /^actual:([\w-]{1,56})$/.exec(data)?.[1] ?? null;

/**
 * Письма вместо россыпи: одно агенту на все его объекты.
 *
 * По сообщению на объект шестнадцать штук подряд — это поток, который
 * смахивают не читая, а через неделю за него снимают объявления.
 *
 * Кнопка — на КАЖДЫЙ объект, общей «всё в силе» нет нарочно: её нажмут не
 * глядя, и клиент снова увидит «подтверждено» на сданной квартире.
 */
export function actualityLetters(nudges: ActualityNudge[]): ActualityLetter[] {
  const byAgent = new Map<number, ActualityNudge[]>();
  for (const n of nudges) {
    const mine = byAgent.get(n.telegram_id);
    if (mine) mine.push(n); else byAgent.set(n.telegram_id, [n]);
  }

  const letters: ActualityLetter[] = [];
  for (const [telegram_id, all_] of byAgent) {
    for (let i = 0; i < all_.length; i += PER_LETTER) {
      const part = all_.slice(i, i + PER_LETTER);
      letters.push({
        telegram_id,
        object_ids: part.map((n) => n.object_id),
        body: [
          `Проверьте объявления: ${part.length} ${plural(part.length, 'объект', 'объекта', 'объектов')} давно не подтверждали`,
          '',
          ...part.map((n, k) => `${k + 1}. ${n.label} — ${n.days} ${plural(n.days, 'день', 'дня', 'дней')}`),
          '',
          'Ещё в силе — нажмите кнопку с его номером. Уже нет — снимите его в кабинете:',
          siteUrl('/cabinet/objects?stale=1'),
          '',
          `Что останется без ответа, через ${HIDE_AFTER_DAYS} дней само уйдёт с сайта в кабинет.`,
        ].join('\n'),
        buttons: part.map((n, k) => [{
          text: `✅ ${k + 1}. ${n.label}`.slice(0, 60), data: actualButton(n.object_id),
        }]),
      });
    }
  }
  return letters;
}

/**
 * Кому напомнить.
 *
 * Отвечает за объект listing-агент действующего мандата, а если мандата
 * почему-то нет — тот, кто объект завёл. Тот же порядок, что и в правах
 * на правку: напоминание обязано прийти тому, кто вправе подтвердить,
 * иначе оно бесполезно.
 *
 * Агент без привязанного Telegram и неодобренный в выборку не попадают:
 * доставить нечем. Следствие намеренное — такой объект и не снимется,
 * потому что снятие считается от напоминания, а напоминания не было.
 * Молча снимать объект у агента, которого не предупредили, нельзя.
 */
export async function staleObjects(): Promise<ActualityNudge[]> {
  const since = new Date(Date.now() - CONFIRM_AFTER_DAYS * DAY_MS).toISOString();

  const rows = await all<{
    id: string; address: string; landmark: string | null; deal_type: string;
    area: number | null; price_minor: number; currency: string;
    actual_at: string; telegram_id: number;
  }>(
    `select o.id, o.address, o.landmark, o.deal_type, o.area, o.price_minor, o.currency,
            o.actual_at, ag.telegram_id
       from objects o
       left join mandates m on m.object_id = o.id and m.status = 'active'
       join agents ag on ag.id = coalesce(m.listing_agent_id, o.created_by_agent_id)
      where o.publication_state = 'published'
        and o.actual_at < ?
        -- Одно напоминание на один период молчания: отметка, поставленная
        -- позже подтверждения, закрывает объект от повторов. Подтверждение
        -- поднимет actual_at, и условие откроется снова.
        and (o.actuality_nudged_at is null or o.actuality_nudged_at <= o.actual_at)
        and ag.status = 'approved'
        and ag.telegram_id is not null`,
    since,
  );

  return rows.map((row) => ({
    object_id: row.id,
    telegram_id: row.telegram_id,
    label: [
      row.landmark || row.address,
      row.deal_type === 'sale' ? 'продажа' : 'аренда',
      row.area ? `${row.area.toLocaleString('ru-RU')} м²` : null,
      formatMinor(row.price_minor, row.currency),
    ].filter(Boolean).join(', '),
    days: Number(days(row.actual_at)),
  }));
}

/**
 * Подтверждение кнопкой в боте.
 *
 * Сессии у бота нет, поэтому право проверяется здесь и тем же условием,
 * что и в кабинете: тот, кто завёл объект, listing-агент или админ.
 */
export async function confirmFromBot(telegramId: number, objectId: string): Promise<string> {
  const agent = await one<{ id: string; role: string }>(
    `select id, role from agents where telegram_id = ? and status = 'approved'`, telegramId,
  );
  if (!agent) throw new Forbidden('Этот Telegram не привязан к кабинету');

  const object = await one<{ address: string; publication_state: string; mine: number }>(
    `select coalesce(nullif(o.landmark, ''), o.address) as address, o.publication_state,
            (o.created_by_agent_id = ?2 or exists (
              select 1 from mandates m where m.object_id = o.id
                 and m.status = 'active' and m.listing_agent_id = ?2)) as mine
       from objects o where o.id = ?1`,
    objectId, agent.id,
  );
  if (!object) throw new NotFound('Объект не найден');
  if (!object.mine && agent.role !== 'admin') throw new Forbidden('Этот объект ведёт другой агент');
  if (object.publication_state !== 'published') {
    throw new Conflict('Объявление уже снято. Вернуть его можно в кабинете');
  }

  const at = now();
  await batch([
    stmt('update objects set actual_at = ?, updated_at = ? where id = ?', at, at, objectId),
    auditStmt('objects', objectId, 'update', agent.id, {
      actual_at: { from: null, to: at }, via: { from: null, to: 'telegram' },
    }),
  ]);
  return object.address;
}

/** Отметка о напоминании. Ставится ПОСЛЕ удачной отправки, а не до. */
export async function markActualityNudged(objectId: string): Promise<void> {
  await run('update objects set actuality_nudged_at = ? where id = ?', now(), objectId);
}

export type HiddenObject = {
  object_id: string;
  address: string;
  telegram_id: number | null;
};

/**
 * Снять с витрины то, что не подтвердили после напоминания.
 *
 * Объект уходит в архив с причиной «не подтверждён» — это не исход
 * сделки, и в списке завершённых он не появится. В кабинете он виден и
 * возвращается обычным восстановлением: агент подтверждает актуальность и
 * публикует заново.
 *
 * Каналы публикации гасятся тем же разом, что и у расторгнутого мандата:
 * объекта нет в каталоге — значит, нет и в выгрузках, иначе витрина и
 * чужие площадки разойдутся.
 */
export async function hideUnconfirmed(): Promise<HiddenObject[]> {
  const deadline = new Date(Date.now() - HIDE_AFTER_DAYS * DAY_MS).toISOString();

  const due = await all<{ id: string; address: string; telegram_id: number | null }>(
    `select o.id, o.address, ag.telegram_id
       from objects o
       left join mandates m on m.object_id = o.id and m.status = 'active'
       left join agents ag on ag.id = coalesce(m.listing_agent_id, o.created_by_agent_id)
      where o.publication_state = 'published'
        and o.actuality_nudged_at is not null
        and o.actuality_nudged_at < ?
        -- Подтверждения после напоминания не было: actual_at не сдвинулся.
        and o.actual_at <= o.actuality_nudged_at`,
    deadline,
  );

  if (due.length === 0) return [];

  const at = now();
  const writes = [];

  for (const row of due) {
    writes.push(stmt(
      `update objects set publication_state = 'withdrawn',
              withdrawn_reason = ?, withdrawn_at = ?, updated_at = ?
        where id = ? and publication_state = 'published'`,
      UNCONFIRMED, at, at, row.id,
    ));
    writes.push(stmt(
      `update publication_channels set status = 'withdrawn', last_sync_at = ?, updated_at = ?
        where object_id = ? and status in ('exported', 'updated')`,
      at, at, row.id,
    ));
    // Снял не человек, а расписание — агента в записи нет, как и у
    // гашения мандатов.
    writes.push(auditStmt('objects', row.id, 'update', null, {
      publication_state: { from: 'published', to: 'withdrawn' },
      withdrawn_reason: { from: null, to: UNCONFIRMED },
    }));
  }

  await batch(writes);

  return due.map((row) => ({
    object_id: row.id,
    address: row.address,
    telegram_id: row.telegram_id,
  }));
}

/** Сколько полных дней прошло. Для текста напоминания. */
function days(since: string): number {
  const ms = Date.now() - new Date(since).getTime();
  return Math.max(0, Math.floor(ms / DAY_MS));
}
