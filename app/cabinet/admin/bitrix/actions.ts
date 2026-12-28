'use server';

import { requireAdmin } from '@/lib/db/session';
import {
  bitrixActivities, bitrixCalls, bitrixCategories, bitrixComments, bitrixConfigured,
  bitrixContacts, bitrixDealsFull, bitrixDealsWindow, bitrixStages, bitrixUserNames,
} from '@/lib/bitrix';
import type { BitrixContact } from '@/lib/bitrix';
import { bitrixCommentsOf } from '@/lib/bitrix';
import { toCall } from '@/lib/bitrix-calls';
import {
  dayOfBitrix, matchPerson, pairByPhone, pairDeals, resolveAuthor, withTitle,
} from '@/lib/bitrix-match';
import {
  landingOf, outcomeOfStage, outcomesOf, stageNamesOf, type Outcome,
} from '@/lib/bitrix-outcome';
import {
  applyOutcomes, createFromDeals, linkDeals, linkedDeals, outcomeTally,
  type NewRequirement, type OutcomeWrite,
} from '@/lib/db/bitrix-outcome';
import { offerTally, saveOffers, type NewOffer } from '@/lib/db/owner-offers';
import { normalizePhone } from '@/lib/db/normalize';
import { plainComment } from '@/lib/bitrix-text';
import {
  agentAliases, agentsForMatch, contactOwners, contactsByPhone,
  requirementOwners, requirementsForMatch, saveComments,
} from '@/lib/db/bitrix-comments';
import { firstLiveCallAt, saveCalls } from '@/lib/db/calls';
import type { Call } from '@/lib/moizvonki';

/**
 * Действия страницы переноса из Битрикса.
 *
 * Сперва РАЗВЕДКА, потом перенос. Лента Битрикса устроена не так, как
 * наша: дела и комментарии лежат порознь, у звонка свой поставщик, у
 * записи разговора — свой способ хранения. Писать импорт по памяти о
 * том, как «обычно устроен Битрикс», значит писать его дважды: один раз
 * наугад и второй раз по правде. Разведка спрашивает портал и
 * показывает, что там есть на самом деле.
 *
 * Только чтение. Ни одно действие здесь ничего в Битриксе не меняет.
 */

export type Said = { ok: boolean; text: string };

/** Исход по-русски. Один словарь на все отчёты переноса. */
const OUTCOME_RU: Record<Outcome, string> = {
  won: 'ВЫИГРАНА', lost: 'провалена', self_found: 'нашли сами',
  refused: 'отказ от сотрудничества', open: 'в работе',
};

/** Воронки портала: без их номеров перенос спроса не с чего начинать. */
export async function funnels(): Promise<Said> {
  try {
    await requireAdmin();
    if (!bitrixConfigured()) {
      return { ok: false, text: 'BITRIX_WEBHOOK не задан: адрес вебхука кладётся секретом воркера.' };
    }

    const rows = await bitrixCategories();
    if (rows.length === 0) return { ok: true, text: 'Портал не вернул ни одной воронки.' };

    return { ok: true, text: rows.map((c) => `${c.ID} — ${c.NAME}`).join('\n') };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Не вышло.' };
  }
}

/**
 * Стадии воронки и сколько сделок стоит на каждой.
 *
 * Разведка перед переносом исходов. При первом переносе стадия не
 * сохранялась вовсе: 1343 сделки из Битрикса легли сюда открытыми
 * потребностями, включая закрытые в 2024 году. Воронка показывает не
 * текущую работу, а всю историю агентства разом.
 *
 * ИСХОД БЕРЁТСЯ У БИТРИКСА, А НЕ УГАДЫВАЕТСЯ ПО НАЗВАНИЮ, и правило
 * живёт одно на весь перенос — в lib/bitrix-outcome.ts. Своя таблица
 * исходов здесь уже была, и она же врала: ждала строку «S:SUCCESS», а
 * портал отвечает буквой «S». «УСПЕШНАЯ СДЕЛКА» подписывалась «в
 * работе», все провальные — «исход не указан». Числа спасло только то,
 * что рядом печаталась сама буква.
 */
export async function stages(_prev: Said | null, form: FormData): Promise<Said> {
  try {
    await requireAdmin();
    if (!bitrixConfigured()) {
      return { ok: false, text: 'BITRIX_WEBHOOK не задан.' };
    }

    const category = Number(form.get('category'));
    if (!Number.isFinite(category)) return { ok: false, text: 'Номер воронки не похож на число.' };

    const [list, deals] = await Promise.all([
      bitrixStages(category),
      bitrixDealsFull(category),
    ]);

    const count = new Map<string, number>();
    for (const d of deals) {
      const key = String(d.STAGE_ID ?? '');
      count.set(key, (count.get(key) ?? 0) + 1);
    }

    const lines = [`Воронка ${category}: сделок ${deals.length}, стадий ${list.length}.`, ''];
    const tally: Record<Outcome, number> = {
      won: 0, lost: 0, self_found: 0, refused: 0, open: 0,
    };
    for (const st of list) {
      const n = count.get(st.STATUS_ID) ?? 0;
      const outcome = outcomeOfStage(st);
      tally[outcome] += n;
      // Буква печатается рядом с подписью намеренно: именно она показала,
      // что подпись врёт, когда разметка была неверной.
      lines.push(
        `${String(n).padStart(5)}  ${st.NAME} — ${OUTCOME_RU[outcome]}`
        + `  [${st.STATUS_ID}, ${st.SEMANTICS ?? '—'}]`,
      );
    }
    lines.push('', `Выиграно ${tally.won}, провалено ${tally.lost},`
      + ` нашли сами ${tally.self_found},`
      + ` отказ от сотрудничества ${tally.refused}, в работе ${tally.open}.`);

    // Стадии, которых нет в справочнике, но на которых стоят сделки:
    // переименованная или удалённая стадия иначе потерялась бы молча.
    const known = new Set(list.map((s) => s.STATUS_ID));
    const orphan = [...count].filter(([k]) => !known.has(k));
    if (orphan.length) {
      lines.push('', 'Стадии вне справочника (их исход неизвестен):');
      for (const [k, n] of orphan) lines.push(`${String(n).padStart(5)}  [${k}]`);
    }

    return { ok: true, text: lines.join('\n') };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Не вышло.' };
  }
}

/**
 * Что лежит в ленте сделок одной воронки.
 *
 * Берётся НЕСКОЛЬКО свежих сделок, а не все: ответ нужен, чтобы понять
 * устройство, а обход тысячи сделок по два запроса на каждую не уложится
 * в отведённое воркеру время и ничего не добавит к ответу.
 */
export async function peek(_prev: Said | null, form: FormData): Promise<Said> {
  try {
    await requireAdmin();
    if (!bitrixConfigured()) {
      return { ok: false, text: 'BITRIX_WEBHOOK не задан.' };
    }

    const category = Number(form.get('category'));
    if (!Number.isFinite(category)) return { ok: false, text: 'Номер воронки не похож на число.' };

    const deals = await bitrixDealsFull(category);

    if (deals.length === 0) {
      return { ok: true, text: `В воронке ${category} сделок нет.` };
    }

    // Самые свежие: у них больше шансов иметь и звонок, и комментарий.
    const sample = deals.slice(-8);

    const lines: string[] = [`Сделок в воронке: ${deals.length}. Смотрим последние ${sample.length}.`];
    const kinds = new Map<string, number>();
    let comments = 0;
    let activities = 0;
    let withFiles = 0;
    let example = '';

    for (const deal of sample) {
      const [acts, notes] = await Promise.all([
        bitrixActivities(String(deal.ID)).catch(() => []),
        bitrixComments(String(deal.ID)).catch(() => []),
      ]);

      activities += acts.length;
      comments += notes.length;

      for (const a of acts) {
        const key = `тип ${a.TYPE_ID}${a.PROVIDER_ID ? ` · ${a.PROVIDER_ID}` : ''}`;
        kinds.set(key, (kinds.get(key) ?? 0) + 1);

        const files = a.FILES;
        if (Array.isArray(files) && files.length > 0) {
          withFiles++;
          // Один пример целиком: по нему видно, где лежит ссылка на
          // запись разговора и достаётся ли она без входа в портал.
          if (!example) example = JSON.stringify({ FILES: files, SETTINGS: a.SETTINGS }).slice(0, 900);
        }
      }

      lines.push(`#${deal.ID} «${String(deal.TITLE ?? '').slice(0, 40)}» — дел ${acts.length}, комментариев ${notes.length}`);
    }

    lines.push('');
    lines.push(`Итого по выборке: дел ${activities}, комментариев ${comments}, дел с файлами ${withFiles}.`);
    if (kinds.size) {
      lines.push('Виды дел:');
      for (const [key, n] of [...kinds].sort((a, b) => b[1] - a[1])) lines.push(`  ${key}: ${n}`);
    }
    if (example) {
      lines.push('');
      lines.push(`Пример файлов у дела: ${example}`);
    }

    return { ok: true, text: lines.join('\n') };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Не вышло.' };
  }
}

/**
 * Где кончается история и начинается живой источник.
 *
 * Страница спрашивает это перед переносом, чтобы знать, по какой месяц
 * идти: звонки, которые уже везут МоиЗвонки, из Битрикса не берутся.
 */
export async function callsBoundary(): Promise<{ ok: boolean; text: string; until?: string }> {
  try {
    await requireAdmin();
    const at = await firstLiveCallAt();
    return {
      ok: true,
      until: at ?? new Date().toISOString(),
      text: at
        ? `Живые звонки в базе с ${new Date(at).toLocaleDateString('ru-RU', { timeZone: 'Asia/Bishkek' })}. Переносим то, что было раньше.`
        : 'Живых звонков в базе нет — переносим всё.',
    };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Не вышло.' };
  }
}

/** Имена сотрудников портала — читаются один раз на весь перенос. */
let names: Map<string, string> | null = null;

/**
 * Перенос звонков за один месяц.
 *
 * Помесячно, а не целиком: в журнале Битрикса шестьдесят пять тысяч
 * разговоров с апреля 2024-го, и один заход за всем сразу не уложится
 * ни во время воркера, ни в предел запросов к порталу. Месяц —
 * естественная порция: видно продвижение, а прерванный перенос
 * продолжается с того месяца, на котором встал, и ничего не задваивает:
 * ключом стоит номер звонка в Битриксе.
 */
export async function importCallMonth(
  month: string,
  untilIso: string,
): Promise<{ ok: boolean; text: string; read?: number; created?: number }> {
  try {
    await requireAdmin();
    if (!bitrixConfigured()) return { ok: false, text: 'BITRIX_WEBHOOK не задан.' };

    if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, text: 'Месяц не в том виде.' };

    const from = `${month}-01T00:00:00`;
    const [y, m] = month.split('-').map(Number);
    const nextMonth = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    const to = `${nextMonth}-01T00:00:00`;

    const rows = await bitrixCalls(from, to);

    if (!names) names = await bitrixUserNames().catch(() => new Map());

    const until = new Date(untilIso).getTime();
    const calls: Call[] = [];
    for (const row of rows) {
      const call = toCall(row, names.get(String(row.PORTAL_USER_ID ?? '')));
      // Граница: то, что уже везут МоиЗвонки, из Битрикса не берём.
      if (call && new Date(call.startedAt).getTime() < until) calls.push(call);
    }

    const saved = await saveCalls(calls);
    return {
      ok: true,
      read: rows.length,
      created: saved.created,
      text: `${month}: прочитано ${rows.length}, записано новых ${saved.created}.`,
    };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Не вышло.' };
  }
}

/* ───────────────── Перенос комментариев ─────────────────
 *
 * Перенос в декабре взял сделки и контакты и не взял ленту. Вернуть
 * комментарии мешает одно: идентификатор сделки при переносе не
 * сохранили, и какой сделке отвечает какая заявка, заранее неизвестно.
 *
 * Поэтому сперва СВЕРКА — она ничего не пишет и показывает, сколько
 * сцепилось однозначно, сколько спорных и сколько осталось в стороне.
 * Правило сцепки и его испытания живут в lib/bitrix-match.ts.
 */

/** Сцепить сделки воронки с заявками и показать, что вышло. */
export async function matchReport(_prev: Said | null, form: FormData): Promise<Said> {
  try {
    await requireAdmin();
    if (!bitrixConfigured()) return { ok: false, text: 'BITRIX_WEBHOOK не задан.' };

    const category = Number(form.get('category'));
    if (!Number.isFinite(category)) return { ok: false, text: 'Номер воронки не похож на число.' };

    const [deals, reqs] = await Promise.all([
      bitrixDealsFull(category),
      requirementsForMatch(),
    ]);
    const p = pairDeals(deals, reqs);

    const lines = [
      `Сделок в воронке ${category}: ${deals.length}. Заявок с пометкой переноса: ${reqs.length}.`,
      `Сцеплено однозначно: ${p.pairs.length}.`,
      `Спорных ключей (заголовок и день совпали у нескольких): ${p.ambiguous.length}.`,
      `Сделок без заявки: ${p.dealsAlone}. Заявок без сделки этой воронки: ${p.requirementsAlone}.`,
      `Без ключа (нет заголовка или даты): сделок ${p.keyless.deals}, заявок ${p.keyless.requirements}.`,
    ];
    if (p.ambiguous.length > 0) {
      lines.push('', 'Спорные (первые десять):');
      for (const a of p.ambiguous.slice(0, 10)) {
        const [day, title] = a.key.split('\u0000');
        lines.push(`  ${day} «${title}» — сделок ${a.deals}, заявок ${a.requirements}`);
      }
    }
    return { ok: true, text: lines.join('\n') };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Не вышло.' };
  }
}

/** Сколько сделок берём за один прогон: больше воркер не успеет. */
const PER_RUN = 200;

/**
 * Перенести комментарии сцепленных сделок.
 *
 * Прогон идёт окном: сделки берутся по порядку, начиная с указанного
 * места. Так он укладывается во время воркера, а повторное нажатие
 * безопасно — у каждой перенесённой записи стоит идентификатор
 * комментария в Битриксе, и второй раз она не ляжет.
 */
export async function importComments(_prev: Said | null, form: FormData): Promise<Said> {
  try {
    await requireAdmin();
    if (!bitrixConfigured()) return { ok: false, text: 'BITRIX_WEBHOOK не задан.' };

    const category = Number(form.get('category'));
    if (!Number.isFinite(category)) return { ok: false, text: 'Номер воронки не похож на число.' };
    const from = Math.max(0, Number(form.get('from') ?? 0) || 0);

    const [deals, reqs, owners, agents, aliases, names] = await Promise.all([
      bitrixDealsFull(category),
      requirementsForMatch(),
      requirementOwners(),
      agentsForMatch(),
      agentAliases(),
      bitrixUserNames(),
    ]);

    const pairs = pairDeals(deals, reqs).pairs;
    const window = pairs.slice(from, from + PER_RUN);
    if (window.length === 0) {
      return { ok: true, text: `Сцеплено сделок: ${pairs.length}. С места ${from} брать нечего — перенос закончен.` };
    }

    const byDeal = new Map(window.map((p) => [p.dealId, p.requirementId]));
    const comments = await bitrixCommentsOf(window.map((p) => p.dealId));

    const rows = [];
    const strangers = new Map<string, number>();
    let empty = 0;
    let ownerless = 0;

    for (const [dealId, list] of comments) {
      const requirementId = byDeal.get(dealId);
      if (!requirementId) continue;

      for (const c of list) {
        const body = plainComment(c.COMMENT);
        if (!body) { empty += 1; continue; }

        // Автор: сотрудник Битрикса, если он есть у нас под тем же
        // именем. В портале сотрудников больше, чем агентов у нас, и
        // чаще всего его там НЕТ.
        //
        // Запись при этом достаётся владельцу заявки — ничьей записи в
        // ленте быть не может, этого не позволяет схема. Но тогда в
        // ленте стояло бы имя человека, который этого не писал. Поэтому
        // настоящий автор подписывается в самом тексте: лента скажет
        // правду даже там, где поле автора сказать её не может.
        const authorName = c.AUTHOR_ID ? names.get(String(c.AUTHOR_ID)) : undefined;
        const author = resolveAuthor(authorName ?? null, agents, aliases);
        if (author.signed) {
          ownerless += 1;
          const who = authorName ?? 'без имени';
          strangers.set(who, (strangers.get(who) ?? 0) + 1);
        }
        const agentId = author.agentId ?? owners.get(requirementId);
        if (!agentId) continue;

        const signed = author.signed
          ? `${body}\n\n— ${authorName ?? 'автор неизвестен'}, Битрикс24`
          : body;

        rows.push({
          externalId: `bx:comment:${c.ID}`,
          entityType: 'requirement' as const,
          entityId: requirementId,
          agentId,
          body: signed,
          createdAt: c.CREATED ?? new Date().toISOString(),
        });
      }
    }

    const written = await saveComments(rows);
    const done = from + window.length;
    const left = Math.max(0, pairs.length - done);

    return {
      ok: true,
      text: [
        `Сцеплено сделок: ${pairs.length}. Прогон взял ${window.length}, с места ${from}.`,
        `Комментариев найдено: ${rows.length + empty}. Пустых после снятия разметки: ${empty}.`,
        `Записано впервые: ${written}. Переписано поверх прежнего переноса: ${rows.length - written}.`,
        `Подписаны именем из Битрикса: ${ownerless} — автора нет среди агентов либо его записи переданы.`,
        ...(strangers.size > 0 ? [
          'Чьи это записи:',
          ...[...strangers.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
            .map(([who, n]) => `  ${who} — ${n}`),
        ] : []),
        left > 0
          ? `Осталось сделок: ${left}. Нажмите ещё раз, поставив место ${done}.`
          : 'Это были последние сцепленные сделки воронки.',
      ].join('\n'),
    };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Не вышло.' };
  }
}

/* ──────────── Сторона предложения ────────────
 *
 * Воронки «Сдать в аренду» и «Продажа» сцепкой по заголовку дают ноль,
 * и это верный ответ: их сделки — предложения собственников, а не
 * заявки клиентов. При переносе из них получились СОБСТВЕННИКИ,
 * склеенные по телефону. По телефону их и находим обратно.
 */

/** Сцепить сделки предложения с собственниками и показать, что вышло. */
export async function supplyReport(_prev: Said | null, form: FormData): Promise<Said> {
  try {
    await requireAdmin();
    if (!bitrixConfigured()) return { ok: false, text: 'BITRIX_WEBHOOK не задан.' };

    const category = Number(form.get('category'));
    if (!Number.isFinite(category)) return { ok: false, text: 'Номер воронки не похож на число.' };

    const p = await pairSupply(category);
    return {
      ok: true,
      text: [
        `Сделок в воронке ${category}: ${p.deals}.`,
        `Сцеплено с собственниками: ${p.pairs.length}.`,
        `Без контакта в Битриксе: ${p.noContact}. Контакт без номера: ${p.noPhone}.`,
        `Номер есть, собственника у нас нет: ${p.unknownPhone}.`,
        `Несколько наших контактов на одном номере: ${p.ambiguous}.`,
        `Собственников, которых это касается: ${new Set(p.pairs.map((x) => x.contactId)).size}.`,
      ].join('\n'),
    };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Не вышло.' };
  }
}

/** Общая часть сверки и переноса: сцепка сделок воронки с собственниками. */
async function pairSupply(category: number) {
  const deals = await bitrixDealsFull(category);

  // Телефоны контактов Битрикса: сделка знает контакт, а номер — у него.
  const contactIds = [...new Set(deals.map((d) => d.CONTACT_ID).filter(Boolean))] as string[];
  const theirs = await bitrixContacts(contactIds);

  const phoneOfContact = new Map<string, string>();
  for (const [id, c] of theirs) {
    const raw = c.PHONE?.[0]?.VALUE ?? null;
    const phone = raw ? normalizePhone(raw) : null;
    if (phone) phoneOfContact.set(id, phone);
  }

  const ours = await contactsByPhone([...new Set(phoneOfContact.values())]);
  return { deals: deals.length, ...pairByPhone(deals, phoneOfContact, ours) };
}

/** Перенести комментарии сделок предложения в карточки собственников. */
export async function importSupply(_prev: Said | null, form: FormData): Promise<Said> {
  try {
    await requireAdmin();
    if (!bitrixConfigured()) return { ok: false, text: 'BITRIX_WEBHOOK не задан.' };

    const category = Number(form.get('category'));
    if (!Number.isFinite(category)) return { ok: false, text: 'Номер воронки не похож на число.' };
    const from = Math.max(0, Number(form.get('from') ?? 0) || 0);

    const [p, agents, aliases, names] = await Promise.all([
      pairSupply(category),
      agentsForMatch(),
      agentAliases(),
      bitrixUserNames(),
    ]);

    const window = p.pairs.slice(from, from + PER_RUN);
    if (window.length === 0) {
      return { ok: true, text: `Сцеплено сделок: ${p.pairs.length}. С места ${from} брать нечего — перенос закончен.` };
    }

    const owners = await contactOwners([...new Set(window.map((x) => x.contactId))]);
    const byDeal = new Map(window.map((x) => [x.dealId, x]));
    const comments = await bitrixCommentsOf(window.map((x) => x.dealId));

    const rows = [];
    const strangers = new Map<string, number>();
    let empty = 0;
    let ownerless = 0;

    for (const [dealId, list] of comments) {
      const pair = byDeal.get(dealId);
      if (!pair) continue;

      for (const c of list) {
        const body = plainComment(c.COMMENT);
        if (!body) { empty += 1; continue; }

        const authorName = c.AUTHOR_ID ? names.get(String(c.AUTHOR_ID)) : undefined;
        const author = resolveAuthor(authorName ?? null, agents, aliases);
        if (author.signed) {
          ownerless += 1;
          const who = authorName ?? 'без имени';
          strangers.set(who, (strangers.get(who) ?? 0) + 1);
        }
        const agentId = author.agentId ?? owners.get(pair.contactId);
        if (!agentId) continue;

        // Заголовок сделки в начале: карточка собственника собирает
        // комментарии по всем его объектам, и без него непонятно, о
        // каком идёт речь.
        const signed = withTitle(pair.title, author.signed
          ? `${body}\n\n— ${authorName ?? 'автор неизвестен'}, Битрикс24`
          : body);

        rows.push({
          externalId: `bx:comment:${c.ID}`,
          entityType: 'contact' as const,
          entityId: pair.contactId,
          agentId,
          body: signed,
          createdAt: c.CREATED ?? new Date().toISOString(),
        });
      }
    }

    const written = await saveComments(rows);
    const done = from + window.length;
    const left = Math.max(0, p.pairs.length - done);

    return {
      ok: true,
      text: [
        `Сцеплено сделок: ${p.pairs.length}. Прогон взял ${window.length}, с места ${from}.`,
        `Комментариев найдено: ${rows.length + empty}. Пустых после снятия разметки: ${empty}.`,
        `Записано впервые: ${written}. Переписано поверх прежнего переноса: ${rows.length - written}.`,
        `Подписаны именем из Битрикса: ${ownerless} — автора нет среди агентов либо его записи переданы.`,
        ...(strangers.size > 0 ? [
          'Чьи это записи:',
          ...[...strangers.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
            .map(([who, n]) => `  ${who} — ${n}`),
        ] : []),
        left > 0
          ? `Осталось сделок: ${left}. Нажмите ещё раз, поставив место ${done}.`
          : 'Это были последние сцепленные сделки воронки.',
      ].join('\n'),
    };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Не вышло.' };
  }
}

/* ──────────────────── Перенос исходов ────────────────────
 *
 * Первый перенос взял только сделки В РАБОТЕ: 940 заявок из 5284 по
 * аренде, 403 из 480 по покупке. 499 выигранных сделок агентства и 5747
 * провальных остались в Битриксе, и воронка у нас показывала агентство
 * без прошлого.
 *
 * Три шага, и порядок важен. РАЗВЕДКА только читает и показывает, что
 * выйдет. ПРИВЯЗКА проставляет заявкам номер сделки: первый перенос его
 * не сохранил, и без него перенос завёл бы 1343 существующие заявки
 * второй раз. ПЕРЕНОС идёт окном по номеру сделки и опирается уже на
 * номер, а не на догадку по заголовку.
 *
 * Воронки спроса — 4 «Снять в аренду» и 26 «Покупка». Сделки воронок
 * предложения (2 и 28) — это предложения собственников, им заявок не
 * отвечает, и исход у них ложится не сюда.
 */

/** Вид сделки по номеру воронки. Воронки предложения сюда не ходят. */
const DEMAND: Record<number, 'rent' | 'sale'> = { 4: 'rent', 26: 'sale' };

function demandOf(category: number): 'rent' | 'sale' | null {
  return DEMAND[category] ?? null;
}

/**
 * Что даст перенос, ничего не меняя.
 *
 * Отвечает на вопросы, которые до записи задавать поздно: сколько сделок
 * сцепится с нашими заявками, сколько останется спорными, сколько заявок
 * придётся завести и скольким из них контакт у нас уже есть.
 */
export async function outcomeReport(_prev: Said | null, form: FormData): Promise<Said> {
  try {
    await requireAdmin();
    if (!bitrixConfigured()) return { ok: false, text: 'BITRIX_WEBHOOK не задан.' };

    const category = Number(form.get('category'));
    if (!Number.isFinite(category)) return { ok: false, text: 'Номер воронки не похож на число.' };
    const kind = demandOf(category);
    if (!kind) {
      return { ok: false, text:
        `Воронка ${category} не относится к спросу. Исходы переносятся по 4 «Снять в аренду» и 26 «Покупка»: `
        + 'сделки воронок предложения — это предложения собственников, заявок им не отвечает.' };
    }

    const [deals, stageRows, reqs, linked] = await Promise.all([
      bitrixDealsFull(category), bitrixStages(category),
      requirementsForMatch(), linkedDeals(),
    ]);

    const outcome = outcomesOf(stageRows);
    const tally: Record<Outcome, number> = {
      won: 0, lost: 0, self_found: 0, refused: 0, open: 0,
    };
    for (const d of deals) tally[outcome.get(String(d.STAGE_ID)) ?? 'open'] += 1;

    const p = pairDeals(deals, reqs);
    const alreadyLinked = deals.filter((d) => linked.has(String(d.ID))).length;

    // Что перенос ЗАВЕДЁТ: закрытые сделки, которых у нас нет ни по
    // номеру, ни по сцепке. Открытые не заводятся — их первый перенос
    // уже взял, и дубликат живой заявки хуже отсутствующей истории.
    const pairedIds = new Set(p.pairs.map((x) => x.dealId));
    const toCreate = deals.filter((d) => {
      const o = outcome.get(String(d.STAGE_ID)) ?? 'open';
      return o !== 'open' && !linked.has(String(d.ID)) && !pairedIds.has(String(d.ID));
    });
    const noContact = toCreate.filter((d) => !d.CONTACT_ID).length;

    return { ok: true, text: [
      `Воронка ${category} (${kind === 'rent' ? 'аренда' : 'покупка'}): сделок ${deals.length}.`,
      `Исходы: выиграно ${tally.won}, провалено ${tally.lost},`
        + ` нашли сами ${tally.self_found},`
        + ` отказ от сотрудничества ${tally.refused}, в работе ${tally.open}.`,
      '',
      `Уже привязано номером сделки: ${alreadyLinked}.`,
      `Сцепится по заголовку и дню: ${p.pairs.length}. Спорных ключей: ${p.ambiguous.length}.`,
      `Наших заявок переноса всего: ${reqs.length}; без сделки этой воронки: ${p.requirementsAlone}.`,
      '',
      `Перенос ЗАВЕДЁТ заявок: ${toCreate.length}.`,
      `Из них без контакта в Битриксе: ${noContact} — такие пропускаются, цеплять их не к кому.`,
      '',
      'Разведка ничего не записала. Дальше: сперва «Привязать сделки», потом «Перенести исходы».',
    ].join('\n') };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Не вышло.' };
  }
}

/**
 * Проставить заявкам номер их сделки.
 *
 * Шаг отдельный и прогоняется один раз на воронку. Он читает воронку
 * целиком — иначе спорные ключи не разглядеть: два одинаковых заголовка
 * в один день, попавшие в разные окна, каждый выглядел бы единственным.
 */
export async function linkOutcomeDeals(_prev: Said | null, form: FormData): Promise<Said> {
  try {
    await requireAdmin();
    if (!bitrixConfigured()) return { ok: false, text: 'BITRIX_WEBHOOK не задан.' };

    const category = Number(form.get('category'));
    if (!Number.isFinite(category)) return { ok: false, text: 'Номер воронки не похож на число.' };
    if (!demandOf(category)) return { ok: false, text: `Воронка ${category} не относится к спросу.` };

    const [deals, reqs] = await Promise.all([bitrixDealsFull(category), requirementsForMatch()]);
    const p = pairDeals(deals, reqs);
    const linked = await linkDeals(p.pairs);

    return { ok: true, text: [
      `Воронка ${category}: сделок ${deals.length}, сцеплено однозначно ${p.pairs.length}.`,
      `Номер сделки проставлен впервые: ${linked}.`,
      `Уже стоял: ${p.pairs.length - linked} — повторный прогон их не трогает.`,
      `Спорных ключей: ${p.ambiguous.length} — эти заявки остались без номера намеренно.`,
      '',
      'Теперь «Перенести исходы».',
    ].join('\n') };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Не вышло.' };
  }
}

/**
 * Сколько сделок берём за прогон.
 *
 * Пятьсот — это десять обращений к порталу за контактами (по 50) плюс
 * десять страниц сделок. Больше воркер не успеет; меньше — и воронку на
 * пять тысяч сделок придётся щёлкать двадцать раз.
 */
const OUTCOME_PER_RUN = 500;

/**
 * Перенести исходы окном по номеру сделки.
 *
 * Привязанным заявкам проставляется исход, закрытым сделкам без заявки
 * заводится своя. Открытые сделки НЕ ТРОГАЮТСЯ: их этапы агенты двигали
 * руками, и возврат на стадию из Битрикса отменил бы эту работу.
 */
/**
 * Один прогон переноса, вызываемый напрямую.
 *
 * Отдельно от действия формы, потому что у прогона есть ПРОДОЛЖЕНИЕ, и
 * страница должна уметь нажать кнопку за человека. Воронка «Снять в
 * аренду» — это одиннадцать прогонов подряд; первый раз я щёлкал их
 * руками через браузер, на втором браузер отвалился, и перенос встал на
 * середине. Человек, сидящий над вкладкой пятнадцать минут ради десяти
 * одинаковых нажатий, — это не работа, а надзор за машиной.
 *
 * Поэтому `next` возвращается ОТДЕЛЬНЫМ ПОЛЕМ, а не только в тексте:
 * выковыривать номер регулярным выражением из фразы для человека значит
 * сломать перенос в тот день, когда фразу перепишут.
 */
export async function importOutcomesRun(
  category: number, from: number,
): Promise<Said & { next: number | null }> {
  try {
    await requireAdmin();
    if (!bitrixConfigured()) {
      return { ok: false, text: 'BITRIX_WEBHOOK не задан.', next: null };
    }
    if (!Number.isFinite(category)) {
      return { ok: false, text: 'Номер воронки не похож на число.', next: null };
    }
    const kind = demandOf(category);
    if (!kind) return { ok: false, text: `Воронка ${category} не относится к спросу.`, next: null };

    const pages = Math.ceil(OUTCOME_PER_RUN / 50);
    const [slice, stageRows, linked, agents, aliases, names] = await Promise.all([
      bitrixDealsWindow(category, from, pages),
      bitrixStages(category),
      linkedDeals(),
      agentsForMatch(),
      agentAliases(),
      bitrixUserNames(),
    ]);

    const { deals, total } = slice;

    if (deals.length === 0) {
      return {
        ok: true,
        text: `С места ${from} сделок больше нет — воронка ${category} пройдена.`,
        next: null,
      };
    }

    const outcome = outcomesOf(stageRows);
    const stageName = stageNamesOf(stageRows);

    // Кому достаётся заявка: ответственный из Битрикса, если он у нас
    // есть. Иначе — тот, кто нажал кнопку: заявка не может быть ничьей,
    // это не позволяет схема. Сколько таких, говорится в отчёте.
    const me = await requireAdmin();
    const ours = (bitrixUserId: string | null): { id: string; mine: boolean } => {
      const name = bitrixUserId ? names.get(String(bitrixUserId)) : undefined;
      const found = matchPerson(name ?? null, agents, aliases);
      return found ? { id: found, mine: false } : { id: me.id, mine: true };
    };

    const updates: OutcomeWrite[] = [];
    const fresh: NewRequirement[] = [];
    let open = 0;
    let orphanStage = 0;
    let noContact = 0;
    let onMe = 0;

    const closed = deals.filter((d) => {
      const o = outcome.get(String(d.STAGE_ID));
      if (o === undefined) { orphanStage += 1; return false; }
      if (o === 'open') { open += 1; return false; }
      return true;
    });

    // Контакты спрашиваются только у тех сделок, которым заявку заводить:
    // у привязанных контакт уже есть, и лишние десять обращений к порталу
    // прогону не нужны.
    const needContact = closed.filter((d) => !linked.has(String(d.ID)) && d.CONTACT_ID);
    const contacts = needContact.length > 0
      ? await bitrixContacts([...new Set(needContact.map((d) => String(d.CONTACT_ID)))])
      : new Map<string, BitrixContact>();

    for (const d of closed) {
      const id = String(d.ID);
      const o = outcome.get(String(d.STAGE_ID))!;
      const name = stageName.get(String(d.STAGE_ID)) ?? '';
      const landing = landingOf(o, name);
      if (!landing) continue;

      const mine = linked.get(id);
      if (mine) { updates.push({ requirementId: mine, landing }); continue; }

      if (!d.CONTACT_ID) { noContact += 1; continue; }
      const c = contacts.get(String(d.CONTACT_ID));
      const who = ours(d.ASSIGNED_BY_ID);
      if (who.mine) onMe += 1;

      const day = dayOfBitrix(d.DATE_CREATE);
      fresh.push({
        dealId: id,
        dealType: kind,
        // Имя собирается в том же порядке, что и у первого переноса.
        contactName: c ? [c.LAST_NAME, c.NAME, c.SECOND_NAME].filter(Boolean).join(' ').trim() : '',
        phone: c?.PHONE?.[0]?.VALUE ?? null,
        agentId: who.id,
        // Текст в том же виде, что писал первый перенос: по нему работает
        // и сцепка, и разбор даты (0042). Своего формата здесь заводить
        // нельзя — он рассорил бы новые строки со старыми.
        text: `${(d.TITLE ?? '').trim()}\n\nИз Битрикс24: воронка «${category === 4 ? 'Снять в аренду' : 'Покупка'}»`
          + `, стадия «${name}»`
          + (day ? `, заведена ${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}.` : '.'),
        originAt: day,
        createdAt: d.DATE_CREATE ?? new Date().toISOString(),
        landing,
      });
    }

    const changed = await applyOutcomes(updates);
    const made = await createFromDeals(fresh);
    const tally = await outcomeTally();

    const more = deals.length >= OUTCOME_PER_RUN;
    return { ok: true, next: more ? from + deals.length : null, text: [
      `Воронка ${category}: прогон взял ${deals.length} сделок,`
        + ` места с ${from + 1} по ${from + deals.length} из ${total}.`,
      `В работе — не тронуто: ${open}.`
        + (orphanStage > 0 ? ` Стадия вне справочника: ${orphanStage}.` : ''),
      '',
      `Исход проставлен существующим заявкам: ${updates.length}, из них изменил: ${changed}.`,
      `Заведено заявок: ${made.requirements}, контактов: ${made.contacts}.`,
      `Пропущено — номер уже привязан: ${made.already}; без имени и телефона: ${made.nameless};`
        + ` без контакта в Битриксе: ${noContact}.`,
      ...(onMe > 0 ? [`Поставлено на вас — ответственного не нашлось среди агентов: ${onMe}.`] : []),
      '',
      `Сейчас в базе: заявок ${tally.total}, из них с номером сделки ${tally.linked};`
        + ` закрытых ${tally.won}, провальных ${tally.lost},`
        + ` нашли сами ${tally.self_found}, отказов ${tally.refused}.`,
      more
        ? `Дальше с места ${from + deals.length}.`
        // Прогон сверяется с числом портала, а не со своим ощущением
        // конца. Иначе «последний прогон» значит лишь «страница
        // вернула меньше, чем я просил», и это уже один раз соврало.
        : from + deals.length >= total
          ? `Воронка пройдена целиком: ${from + deals.length} из ${total}.`
          : `ОСТАНОВИЛОСЬ РАНЬШЕ ВРЕМЕНИ: пройдено ${from + deals.length} из ${total}.`
            + ' Запустите ещё раз с этого места.',
    ].join('\n') };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Не вышло.', next: null };
  }
}

/* ──────────────────── Предложения собственников ────────────────────
 *
 * Воронки 2 «Сдать в аренду» (2074 сделки) и 28 «Продажа» (659) — это
 * обратная сторона рынка: не клиент ищет, а собственник предлагает.
 * Заявок им не отвечает, и перенос исходов спроса их не касается.
 *
 * Из 499 выигранных сделок агентства 223 лежат именно здесь, и здесь же
 * все 93 отказа от сотрудничества — те, кому ещё позвонят.
 */

/** Вид сделки по номеру воронки предложения. */
const SUPPLY: Record<number, 'rent' | 'sale'> = { 2: 'rent', 28: 'sale' };

function supplyOf(category: number): 'rent' | 'sale' | null {
  return SUPPLY[category] ?? null;
}

/**
 * Перенести предложения собственников окном.
 *
 * ПЕРЕНОСЯТСЯ ВСЕ, А НЕ ТОЛЬКО ЗАКРЫТЫЕ. У спроса открытую сделку
 * трогать нельзя: её этап агенты двигали руками уже у нас. Здесь
 * двигать нечего — предложений у нас не было вовсе, и открытое
 * предложение это ровно то, что агенту нужно видеть на карточке
 * собственника: «по этому объекту работа идёт прямо сейчас».
 */
export async function importOwnerOffersRun(
  category: number, from: number,
): Promise<Said & { next: number | null }> {
  try {
    const me = await requireAdmin();
    if (!bitrixConfigured()) {
      return { ok: false, text: 'BITRIX_WEBHOOK не задан.', next: null };
    }
    if (!Number.isFinite(category)) {
      return { ok: false, text: 'Номер воронки не похож на число.', next: null };
    }
    const kind = supplyOf(category);
    if (!kind) {
      return { ok: false, next: null, text:
        `Воронка ${category} не относится к предложению. Предложения переносятся по 2 «Сдать в аренду»`
        + ' и 28 «Продажа»: в воронках спроса сделка — это заявка клиента, и ей место в потребностях.' };
    }

    const pages = Math.ceil(OUTCOME_PER_RUN / 50);
    const [slice, stageRows, agents, aliases, names] = await Promise.all([
      bitrixDealsWindow(category, from, pages),
      bitrixStages(category),
      agentsForMatch(),
      agentAliases(),
      bitrixUserNames(),
    ]);
    const { deals, total } = slice;

    if (deals.length === 0) {
      return { ok: true, next: null,
        text: `С места ${from} сделок больше нет — воронка ${category} пройдена.` };
    }

    const outcome = outcomesOf(stageRows);
    const stageName = stageNamesOf(stageRows);

    const withContact = deals.filter((d) => d.CONTACT_ID);
    const contacts = withContact.length > 0
      ? await bitrixContacts([...new Set(withContact.map((d) => String(d.CONTACT_ID)))])
      : new Map<string, BitrixContact>();

    const fresh: NewOffer[] = [];
    const tally: Record<Outcome, number> = {
      won: 0, lost: 0, self_found: 0, refused: 0, open: 0,
    };
    let noContact = 0;
    let onMe = 0;

    for (const d of deals) {
      const o = outcome.get(String(d.STAGE_ID)) ?? 'open';
      tally[o] += 1;

      if (!d.CONTACT_ID) { noContact += 1; continue; }
      const c = contacts.get(String(d.CONTACT_ID));

      const who = matchPerson(
        d.ASSIGNED_BY_ID ? names.get(String(d.ASSIGNED_BY_ID)) ?? null : null,
        agents, aliases,
      );
      if (!who) onMe += 1;

      const name = stageName.get(String(d.STAGE_ID)) ?? '';
      fresh.push({
        dealId: String(d.ID),
        dealType: kind,
        title: (d.TITLE ?? '').trim(),
        phone: c?.PHONE?.[0]?.VALUE ?? null,
        contactName: c
          ? [c.LAST_NAME, c.NAME, c.SECOND_NAME].filter(Boolean).join(' ').trim() : '',
        agentId: who ?? me.id,
        outcome: o,
        // Причина — название стадии целиком. «СЛИШКОМ ДОРОГО», «ВЫБРАЛИ
        // ДРУГИХ» и «БЕЗ ПРИЧИНЫ» это разные истории; у работающего
        // предложения причины нет, потому что ничем ещё не кончилось.
        closedReason: o === 'open' ? null : name.trim() || null,
        originAt: dayOfBitrix(d.DATE_CREATE),
        createdAt: d.DATE_CREATE ?? new Date().toISOString(),
      });
    }

    const written = await saveOffers(fresh);
    const now = await offerTally();
    const more = deals.length >= OUTCOME_PER_RUN;

    return { ok: true, next: more ? from + deals.length : null, text: [
      `Воронка ${category} (${kind === 'rent' ? 'сдать' : 'продать'}):`
        + ` прогон взял ${deals.length} сделок, места с ${from + 1} по ${from + deals.length} из ${total}.`,
      `Исходы в окне: выиграно ${tally.won}, провалено ${tally.lost},`
        + ` нашли сами ${tally.self_found}, отказ от сотрудничества ${tally.refused},`
        + ` в работе ${tally.open}.`,
      '',
      `Заведено предложений: ${written.made}, обновлено: ${written.updated}.`,
      `Заведено собственников: ${written.contacts}.`,
      `Пропущено — без контакта в Битриксе: ${noContact};`
        + ` без имени и телефона: ${written.nameless}.`,
      ...(onMe > 0 ? [`Поставлено на вас — ответственного не нашлось среди агентов: ${onMe}.`] : []),
      '',
      `Сейчас в базе предложений: ${now.total}. Выиграно ${now.won}, провалено ${now.lost},`
        + ` нашли сами ${now.self_found}, отказ ${now.refused}, в работе ${now.open}.`,
      more
        ? `Дальше с места ${from + deals.length}.`
        : from + deals.length >= total
          ? `Воронка пройдена целиком: ${from + deals.length} из ${total}.`
          : `ОСТАНОВИЛОСЬ РАНЬШЕ ВРЕМЕНИ: пройдено ${from + deals.length} из ${total}.`
            + ' Запустите ещё раз с этого места.',
    ].join('\n') };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Не вышло.', next: null };
  }
}
