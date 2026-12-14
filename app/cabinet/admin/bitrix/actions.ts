'use server';

import { requireAdmin } from '@/lib/db/session';
import {
  bitrixActivities, bitrixCalls, bitrixCategories, bitrixComments, bitrixConfigured,
  bitrixContacts, bitrixDealsFull, bitrixStages, bitrixUserNames,
} from '@/lib/bitrix';
import { bitrixCommentsOf } from '@/lib/bitrix';
import { toCall } from '@/lib/bitrix-calls';
import { pairByPhone, pairDeals, resolveAuthor, withTitle } from '@/lib/bitrix-match';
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
 * ИСХОД БЕРЁТСЯ У БИТРИКСА, А НЕ УГАДЫВАЕТСЯ ПО НАЗВАНИЮ. У каждой
 * стадии есть поле SEMANTICS: S — в работе, S:SUCCESS — выиграна,
 * S:FAILURE — провалена. Называться стадия может как угодно —
 * «Апологетика», «Роял», — и читать исход из названия значит однажды
 * объявить проигранной выигранную сделку.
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

    // ИСХОД У БИТРИКСА ОДНОЙ БУКВОЙ, а не строкой «S:SUCCESS», как я
    // предположил в первой версии. Из-за этого «УСПЕШНАЯ СДЕЛКА»
    // подписывалась «в работе», а все провальные — «исход не указан».
    // Числа спасло только то, что рядом печаталась сама буква: по ней и
    // стало видно, что подпись врёт.
    //   S — выиграна, F — провалена, P или пусто — ещё в работе.
    const RU: Record<string, string> = {
      S: 'ВЫИГРАНА', F: 'провалена', P: 'в работе',
    };

    const lines = [`Воронка ${category}: сделок ${deals.length}, стадий ${list.length}.`, ''];
    for (const st of list) {
      const n = count.get(st.STATUS_ID) ?? 0;
      // Пустой исход — это «в работе»: у открытых стадий Битрикс поля не
      // заполняет вовсе. Писать «исход не указан» значило бы пугать там,
      // где всё в порядке.
      const outcome = RU[st.SEMANTICS ?? ''] ?? (st.SEMANTICS ? `неизвестно (${st.SEMANTICS})` : 'в работе');
      lines.push(`${String(n).padStart(5)}  ${st.NAME} — ${outcome}  [${st.STATUS_ID}]`);
    }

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
