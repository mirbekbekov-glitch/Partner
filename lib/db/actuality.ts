import 'server-only';
import { all, batch, now, run, stmt } from './sql';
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
  body: string;
};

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
    id: string; address: string; zone: string | null; deal_type: string;
    actual_at: string; telegram_id: number;
  }>(
    `select o.id, o.address, o.zone, o.deal_type, o.actual_at, ag.telegram_id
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
    body: [
      `Объявление не подтверждали ${days(row.actual_at)} дн.: `
      + [row.address, row.zone].filter(Boolean).join(', '),
      row.deal_type === 'sale' ? 'Оно ещё в продаже?' : 'Оно ещё сдаётся?',
      `Если да — подтвердите актуальность, иначе через ${HIDE_AFTER_DAYS} дн.`
      + ' объявление уйдёт с витрины в кабинет.',
      siteUrl(`/cabinet/objects/${row.id}`),
    ].join('\n'),
  }));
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
