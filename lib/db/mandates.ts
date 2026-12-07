import 'server-only';
import { batch, flag, newId, now, one, run, stmt } from './sql';
import { auditStmt } from './audit';
import { isAdmin, requireAgent } from './session';
import { activeMandateId } from './objects';
import { Conflict, Forbidden, Invalid, NotFound } from './errors';

/**
 * Мандаты — вторая половина инварианта 1.
 *
 * НА ЭКРАНЕ ЭТО «ДОГОВОР», а в схеме, коде и тестах — мандат. Расхождение
 * намеренное: «мандат» агентам незнаком, а переименовать таблицу значило бы
 * тронуть миграции, индекс инварианта 1 и половину тестов ради одного слова.
 * Правило простое: в строках, которые читает человек, — «договор»; в именах
 * таблиц, колонок и функций — mandate. Правя одну сторону, не «чините»
 * другую.
 *
 * Первую держит схема: частичный уникальный индекс не даёт завести второй
 * активный договор на объект. Вторую держит этот модуль: как только мандат
 * перестаёт быть активным, объект уходит из каталога — иначе в каталоге
 * висело бы объявление без действующего договора.
 *
 * В Postgres это делал триггер after update on mandates. Здесь — функция
 * releaseStmts(), и она вызывается из КАЖДОГО места, где мандат теряет
 * активность: расторжение, истечение, закрытие сделкой. Пропустить её
 * означает оставить каталог рассогласованным.
 */

export type MandateRow = {
  id: string;
  object_id: string;
  kind: 'exclusive' | 'non_exclusive';
  valid_from: string;
  valid_to: string | null;
  start_price_minor: number;
  commission_rule: string | null;
  /** Процент от сделки, обещанный партнёру. Пусто — половина комиссии. */
  partner_rate: number | null;
  listing_agent_id: string;
  contract_confirmed: number;
  document_url: string | null;
  document_hash: string | null;
  status: 'active' | 'expired' | 'terminated' | 'closed_by_deal';
  closed_reason: string | null;
  created_at: string;
  updated_at: string;
};

/** Сегодняшняя дата в том виде, в каком лежат valid_from и valid_to. */
function today(): string {
  return now().slice(0, 10);
}

/**
 * Запросы, снимающие объект с публикации вслед за мандатом.
 *
 * Возвращает запросы, а не выполняет: они обязаны ехать тем же батчем, что
 * и смена статуса мандата. Иначе между двумя вызовами существует момент,
 * когда объект опубликован без действующего договора, — и если второй вызов
 * не состоится, он останется таким навсегда.
 */
export function releaseStmts(objectId: string, at: string) {
  return [
    stmt(
      // Причина — «расторгнут мандат»: объект снят не как пауза и не как
      // продажа, а потому что без договора его в каталоге быть не может.
      // В списке это видно наравне с остальными исходами.
      `update objects set publication_state = 'withdrawn',
              withdrawn_reason = 'mandate_ended', withdrawn_at = ?, updated_at = ?
        where id = ? and publication_state = 'published'
          and not exists (select 1 from mandates m
                           where m.object_id = objects.id and m.status = 'active')`,
      at, at, objectId,
    ),
    stmt(
      `update publication_channels set status = 'withdrawn', last_sync_at = ?, updated_at = ?
        where object_id = ? and status in ('exported', 'updated')
          and not exists (select 1 from mandates m
                           where m.object_id = publication_channels.object_id
                             and m.status = 'active')`,
      at, at, objectId,
    ),
  ];
}

// ---------------------------------------------------------------------------
// Заключение
// ---------------------------------------------------------------------------

export type NewMandate = {
  object_id: string;
  kind: 'exclusive' | 'non_exclusive';
  start_price_minor?: number | null;
  valid_to?: string | null;
  contract_confirmed?: boolean;
  document_url?: string | null;
  commission_rule?: string | null;
  /** Процент от сделки, обещанный партнёру. Пусто — половина комиссии. */
  partner_rate?: number | null;
};

/**
 * Заключить мандат.
 *
 * Здесь когда-то стояла проверка «только тот, кто завёл объект», и она
 * оказалась неверной. Обычная ситуация: объект внёс один агент, а договор с
 * собственником есть у другого. При строгой проверке второй не может его
 * оформить, и объект остаётся непубликуемым, пока не вмешается первый.
 *
 * Заключение договора — это принесённая работа, а не действие над чужой.
 * Поэтому требование одно: активного мандата у объекта ещё нет. Публикация,
 * снятие и подтверждение актуальности остаются строгими — это действия над
 * объектом, который уже кому-то принадлежит.
 *
 * Остаточный риск признаю: агент может оформить договор на объект, который
 * внёс другой, и получить половину комиссии. Он виден — в журнале записано,
 * кто и когда завёл мандат, — и обратим: админ расторгает. Запрет же ломает
 * честный случай каждый раз.
 */
/**
 * Процент партнёра из формы: от 0 до 100, дробный — или пусто.
 *
 * Дробный обязателен: 0,5 % при продаже — обычное условие, и в целых
 * процентах его не записать.
 *
 * Ноль разрешён и означает именно ноль: «клиентов ищу сам, делиться не
 * готов». Это честный ответ, и прятать его нельзя — иначе агент напишет
 * «1» и партнёр потратит время на звонок впустую.
 */
function partnerRateValue(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new Invalid('Комиссия партнёру — процент от 0 до 100');
  }
  // Сотые доли процента рынку не нужны, а в базе дают длинный хвост.
  return Math.round(value * 10) / 10;
}

export async function createMandate(input: NewMandate): Promise<MandateRow> {
  const agent = await requireAgent();

  const object = await one<{ id: string; price_minor: number }>(
    'select id, price_minor from objects where id = ?', input.object_id,
  );
  if (!object) throw new NotFound('Объект не найден');

  if (await activeMandateId(input.object_id)) {
    throw new Conflict(
      'У объекта уже есть договор. Сначала расторгните действующий.',
    );
  }

  // Мандат нельзя активировать со сроком, который уже прошёл: иначе объект
  // публикуется договором, которого нет.
  if (input.valid_to && input.valid_to < today()) {
    throw new Invalid(`Договор нельзя заключить со сроком до ${input.valid_to}`);
  }

  const id = newId();
  const at = now();
  const startPrice = input.start_price_minor ?? object.price_minor;
  if (!(startPrice > 0)) throw new Invalid('Цена по договору должна быть больше нуля');

  const rate = partnerRateValue(input.partner_rate);

  await batch([
    stmt(
      `insert into mandates (id, object_id, kind, valid_from, valid_to,
                             start_price_minor, commission_rule, partner_rate,
                             listing_agent_id,
                             contract_confirmed, document_url, status,
                             created_at, updated_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      id, input.object_id, input.kind, today(), input.valid_to ?? null,
      startPrice, input.commission_rule ?? null, rate, agent.id,
      flag(input.contract_confirmed ?? false),
      (input.document_url ?? '').trim() || null, at, at,
    ),
    auditStmt('mandates', id, 'insert', agent.id, {
      object_id: input.object_id, kind: input.kind,
    }),
  ]);

  const row = await one<MandateRow>('select * from mandates where id = ?', id);
  if (!row) throw new NotFound('Договор не сохранился');
  return row;
}

// ---------------------------------------------------------------------------
// Расторжение и истечение
// ---------------------------------------------------------------------------

/** Расторгнуть договор. Объект уходит из каталога тем же батчем. */
export async function terminateMandate(
  mandateId: string,
  reason?: string | null,
): Promise<MandateRow> {
  const agent = await requireAgent();

  const mandate = await one<MandateRow>(
    'select * from mandates where id = ?', mandateId,
  );
  if (!mandate || mandate.status !== 'active') {
    throw new NotFound('Действующий договор не найден');
  }

  if (mandate.listing_agent_id !== agent.id && !(await isAdmin())) {
    throw new Forbidden('Расторгнуть договор может его listing-агент или админ');
  }

  const at = now();

  await batch([
    stmt(
      `update mandates set status = 'terminated', closed_reason = ?, updated_at = ?
        where id = ? and status = 'active'`,
      (reason ?? '').trim() || null, at, mandateId,
    ),
    ...releaseStmts(mandate.object_id, at),
    auditStmt('mandates', mandateId, 'update', agent.id, {
      status: { from: 'active', to: 'terminated' },
    }),
  ]);

  const row = await one<MandateRow>('select * from mandates where id = ?', mandateId);
  if (!row) throw new NotFound('Договор не найден');
  return row;
}

/**
 * Условия комиссии действующего договора.
 *
 * Отдельным действием, а не частью правки объекта: комиссия — условие
 * ДОГОВОРА, и менять её вправе тот, кто договор заключил. Правка самого
 * объекта (адрес, цена, снимки) открыта шире, и протаскивать через неё
 * чужие деньги нельзя.
 *
 * Меняется на действующем договоре, а не на закрытой сделке: в закрытой
 * сделке доли уже записаны суммами, и пересчитывать их задним числом
 * значит переписывать историю.
 */
export async function setMandateTerms(
  mandateId: string,
  terms: { commission_rule?: string | null; partner_rate?: number | null },
): Promise<MandateRow> {
  const agent = await requireAgent();

  const mandate = await one<MandateRow>(
    'select * from mandates where id = ?', mandateId,
  );
  if (!mandate || mandate.status !== 'active') {
    throw new NotFound('Действующий договор не найден');
  }

  if (mandate.listing_agent_id !== agent.id && !(await isAdmin())) {
    throw new Forbidden('Условия комиссии меняет listing-агент договора или админ');
  }

  const rate = partnerRateValue(terms.partner_rate);
  const at = now();

  await batch([
    stmt(
      `update mandates set commission_rule = ?, partner_rate = ?, updated_at = ?
        where id = ? and status = 'active'`,
      terms.commission_rule ?? null, rate, at, mandateId,
    ),
    // В журнал — что изменилось, а не новое состояние целиком: по этой
    // записи потом объясняют клиенту, почему доля стала другой.
    auditStmt('mandates', mandateId, 'update', agent.id, {
      commission_rule: { from: mandate.commission_rule, to: terms.commission_rule ?? null },
      partner_rate: { from: mandate.partner_rate ?? null, to: rate },
    }),
  ]);

  const row = await one<MandateRow>('select * from mandates where id = ?', mandateId);
  if (!row) throw new NotFound('Договор не найден');
  return row;
}

/**
 * Условия самого договора: вид, срок, документ и подтверждение.
 *
 * Всё это задавалось ровно один раз — в форме создания объекта, в блоке,
 * который при правке не показывался вовсе. Договор, заключённый кнопкой с
 * карточки, навсегда оставался «требует подтверждения»: подтвердить его было
 * нечем ни на карточке, ни в правке, а перезаключение ставило ту же галочку в
 * ноль. Объекты, заведённые до этой правки, из-за этого не могли дойти до
 * этапа «договор подтверждён» в принципе.
 *
 * Поле, которого в input нет, не трогается: форма присылает то, что человек
 * заполнил, и пустая строка в «ссылке на документ» значит «очистить», а
 * отсутствие поля — «оставить как было». Подтверждение приходит всегда:
 * галочка снята — значит снята, иначе подтверждение нельзя было бы отменить
 * после ошибки.
 *
 * Правит тот же, кто правит комиссию: listing-агент договора или админ.
 * Договор — его работа и его деньги, а правка объекта открыта шире.
 */
export async function setMandateContract(
  mandateId: string,
  input: {
    kind?: 'exclusive' | 'non_exclusive';
    valid_to?: string | null;
    document_url?: string | null;
    contract_confirmed?: boolean;
  },
): Promise<MandateRow> {
  const agent = await requireAgent();

  const mandate = await one<MandateRow>(
    'select * from mandates where id = ?', mandateId,
  );
  if (!mandate || mandate.status !== 'active') {
    throw new NotFound('Действующий договор не найден');
  }

  if (mandate.listing_agent_id !== agent.id && !(await isAdmin())) {
    throw new Forbidden('Договор правит его listing-агент или админ');
  }

  const kind = input.kind ?? mandate.kind;
  if (kind !== 'exclusive' && kind !== 'non_exclusive') {
    throw new Invalid('Вид договора — эксклюзив или неэксклюзив');
  }

  const validTo = input.valid_to === undefined
    ? mandate.valid_to
    : ((input.valid_to ?? '').trim() || null);
  // Та же проверка, что при заключении: срок, который уже прошёл, означает
  // объект в каталоге по договору, которого нет. Расписание снимет его в
  // ближайший прогон, и выглядеть это будет как необъяснимая пропажа.
  if (validTo && validTo < today()) {
    throw new Invalid(`Срок договора нельзя поставить до ${validTo}`);
  }

  const doc = input.document_url === undefined
    ? mandate.document_url
    : ((input.document_url ?? '').trim() || null);

  const was = mandate.contract_confirmed === 1;
  const confirmed = input.contract_confirmed ?? was;

  const at = now();

  // В журнал — что изменилось, а не состояние целиком: подтверждение
  // договора это то, по чему потом объясняют, почему объект вышел на
  // витрину, и запись «было / стало» отвечает на это прямо.
  const changed: Record<string, { from: unknown; to: unknown }> = {};
  if (kind !== mandate.kind) changed.kind = { from: mandate.kind, to: kind };
  if (validTo !== mandate.valid_to) changed.valid_to = { from: mandate.valid_to, to: validTo };
  if (doc !== mandate.document_url) {
    changed.document_url = { from: mandate.document_url, to: doc };
  }
  if (confirmed !== was) changed.contract_confirmed = { from: was, to: confirmed };

  await batch([
    stmt(
      `update mandates set kind = ?, valid_to = ?, document_url = ?,
              contract_confirmed = ?, updated_at = ?
        where id = ? and status = 'active'`,
      kind, validTo, doc, flag(confirmed), at, mandateId,
    ),
    auditStmt('mandates', mandateId, 'update', agent.id, changed),
  ]);

  const row = await one<MandateRow>('select * from mandates where id = ?', mandateId);
  if (!row) throw new NotFound('Договор не найден');
  return row;
}

/**
 * Подтвердить или снять подтверждение договора объекта.
 *
 * По объекту, а не по мандату: полоса этапов на карточке знает объект, а
 * «договор подтверждён» и «договор не подтверждён» — это её два последних
 * этапа. Искать мандат на стороне экрана значило бы повторять там правило
 * «активный — один».
 */
export async function setObjectContractConfirmed(
  objectId: string,
  confirmed: boolean,
): Promise<MandateRow> {
  const mandateId = await activeMandateId(objectId);
  if (!mandateId) {
    throw new NotFound('У объекта нет действующего договора — сначала заключите его');
  }
  return setMandateContract(mandateId, { contract_confirmed: confirmed });
}

/**
 * Погасить мандаты, у которых вышел срок, — и снять их объекты с каталога.
 *
 * Вызывается расписанием. Без этого вызова объект остаётся опубликованным с
 * просроченным договором: инвариант 1 держится датой, а дата сама себя не
 * проверяет.
 *
 * Здесь нет require_agent(): это фоновое задание, сессии у него нет. В
 * Postgres такую функцию мог позвать любой вошедший агент, и однажды это
 * опустошило каталог. Теперь позвать её извне нечем — она не выставлена
 * наружу ни одним маршрутом, кроме расписания Worker.
 */
export async function expireMandates(): Promise<number> {
  const at = now();
  const day = today();

  const due = await (await import('./sql')).all<{ id: string; object_id: string }>(
    `select id, object_id from mandates
      where status = 'active' and valid_to is not null and valid_to < ?`,
    day,
  );
  if (due.length === 0) return 0;

  const writes = [
    stmt(
      `update mandates set status = 'expired', updated_at = ?
        where status = 'active' and valid_to is not null and valid_to < ?`,
      at, day,
    ),
  ];
  for (const m of due) {
    writes.push(...releaseStmts(m.object_id, at));
    writes.push(auditStmt('mandates', m.id, 'update', null, {
      status: { from: 'active', to: 'expired' },
    }));
  }

  await batch(writes);
  return due.length;
}

export { run };
