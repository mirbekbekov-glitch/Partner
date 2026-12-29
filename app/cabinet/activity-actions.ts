'use server';

import { revalidatePath } from 'next/cache';
import {
  createActivity, deleteActivity as removeActivity, setActivityDone,
  reassignActivity as handOver, recordShowing, editNote, pinNote,
} from '@/lib/db/activities';
import { currentAgent } from '@/lib/db/session';
import { addMentions, markMention } from '@/lib/db/mentions';
import { sendTelegram } from '@/lib/telegram-send';
import { putProof } from '@/lib/db/proofs';
import { attempt } from '@/lib/db/report';
import { Invalid, NotFound } from '@/lib/db/errors';
import { activityFeed, dealCard, showingChoices } from '@/lib/db/cabinet';
import { PLAN } from '@/lib/race';
import { STAGE_TASKS } from '@/lib/deal-stages';

export type ActivityResult = {
  error: string | null;
  /**
   * Только что записанное — чтобы показать его немедленно.
   *
   * Карточка объекта перерисовывается секунд десять: на ней считается
   * сравнение с рынком по сотням объявлений. Ждать их ради одной строки
   * нельзя — кнопка всё это время стоит на «Записываем…», и человек
   * решает, что зависло, и жмёт второй раз.
   */
  added?: {
    id: string; kind: string; body: string | null; due_at: string | null;
    is_shared: boolean; created_at: string;
    /** Имя написавшего: лента подписывает каждую запись, и свою тоже. */
    agent_name: string | null;
    files: Array<{ id: string; note: string | null; mine: boolean }>;
  };
};

const str = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '').trim();
  return s === '' ? null : s;
};

function touch() {
  // Активность висит на сущности и попадает в личный список задач.
  revalidatePath('/cabinet/activities');
  revalidatePath('/cabinet/objects', 'layout');
  revalidatePath('/cabinet/requirements', 'layout');
  revalidatePath('/cabinet/deals', 'layout');
  revalidatePath('/cabinet');
  // Полоса дел живёт в МАКЕТЕ кабинета, а не на странице: без 'layout'
  // она осталась бы с закрытой задачей до перезагрузки страницы, потому
  // что переходы внутри кабинета макет не перерисовывают.
  revalidatePath('/cabinet', 'layout');
}

/**
 * Запись активности.
 *
 * Агент теперь передаётся: задачу ставят и на коллегу — «посмотри объект
 * вместо меня». Но значение из браузера проверяет слой доступа, и только
 * одобренный агент принимается; до появления этого поля параметр был
 * недоступен из формы, и непроверенным он быть не мог.
 *
 * Пусто означает «себе». Поле приходит пустым и тогда, когда выбора в
 * форме не было вовсе — для заметки и звонка его не показывают.
 */
export async function addActivity(formData: FormData): Promise<ActivityResult> {
  const files = formData.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);

  let added: ActivityResult['added'];

  const error = await attempt(async () => {
    const activity = await createActivity({
      kind: String(formData.get('kind') ?? '') as 'call',
      entity_type: String(formData.get('entity_type') ?? '') as 'object',
      entity_id: String(formData.get('entity_id') ?? ''),
      body: str(formData.get('body')),
      due_at: str(formData.get('due_at')),
      // Галочка теперь значит ОБРАТНОЕ: «только для себя». По умолчанию
      // запись видна агентству — решение владельца, 08.12.2026.
      is_shared: formData.get('is_private') !== 'on',
      agent_id: str(formData.get('agent_id')),
    });

    /* ОТМЕТКИ КОЛЛЕГ. Отправка пробуется здесь же, а не расписанием:
       «ты уверен, что она хочет купить?» нужно коллеге сейчас, а не
       через час. Не дошло — строка остаётся в очереди, её доберёт
       рассылка напоминаний, и отметка в карточке видна в любом случае. */
    const mentions = formData.getAll('mentions').map(String).filter(Boolean);
    if (mentions.length > 0) {
      for (const m of await addMentions(activity.id, mentions)) {
        const failed = await sendTelegram(m.telegram_id!, m.body);
        await markMention(activity.id, m.agent_id, failed === null, failed);
      }
    }

    // Файлы — после записи и по одному: вложение принадлежит записи и
    // видно ровно тем, кому видна она. Один негодный файл не должен
    // отменять уже записанное, поэтому ошибка здесь говорит сама за
    // себя, а запись остаётся.
    const saved: Array<{ id: string; note: string | null; mine: boolean }> = [];
    for (const file of files) {
      const proof = await putProof('activity', activity.id, file);
      saved.push({ id: proof.id, note: proof.note, mine: true });
    }

    // Имя берём у сессии: только что записанная строка должна быть
    // подписана так же, как все остальные, иначе своя запись выглядит
    // чужеродной до перезагрузки страницы.
    const me = await currentAgent();

    added = {
      id: activity.id, kind: activity.kind, body: activity.body,
      due_at: activity.due_at, is_shared: activity.is_shared === 1,
      created_at: activity.created_at, agent_name: me?.full_name ?? null,
      files: saved,
    };
  });

  // ЛЁГКОЕ обновление, без карточек сущностей.
  //
  // revalidatePath по карточке объекта заставляет Next перерисовать её
  // в том же переходе, а там считается сравнение с рынком по сотням
  // объявлений — и кнопка держится на «Записываем…» секунд десять,
  // хотя запись давно сохранена и уже показана. Списки дел дешёвые,
  // их обновляем; карточка возьмёт новое при следующем открытии, а
  // только что записанное лента показывает из ответа.
  revalidatePath('/cabinet/activities');
  revalidatePath('/cabinet');

  // Задача СО СРОКОМ попадает в полосу дел, а полоса в макете — её
  // обновляет только 'layout'. Это и есть та самая перерисовка
  // карточки, которой абзац выше велел избегать, поэтому она здесь не
  // всегда, а только когда срок назван: заметка без срока в полосу не
  // идёт, и платить за неё нечем.
  if (!error && str(formData.get('due_at'))) revalidatePath('/cabinet', 'layout');

  return { error, added: error ? undefined : added };
}

/**
 * Отметка выполнения.
 *
 * Дату выполнения ставит слой доступа, а не этот код. Он же гасит
 * напоминание тем же батчем: иначе выполненная задача всё равно дёрнула бы
 * агента — напоминание уже стояло в очереди.
 */
export async function toggleActivity(formData: FormData): Promise<ActivityResult> {
  const error = await attempt(() => setActivityDone(
    String(formData.get('id') ?? ''),
    formData.get('done') === 'true',
  ));

  touch();
  return { error };
}

/**
 * Исправить и закрепить заметку.
 *
 * Новое состояние возвращается в ответе, а карточка не перерисовывается:
 * причина та же, что у addActivity, — это секунды ожидания ради одной строки.
 */
export type NoteChange = { body: string | null; pinned_at: string | null; edited_at: string | null };
export type NoteResult = { error: string | null; note?: NoteChange };

async function changed(work: () => Promise<NoteChange>): Promise<NoteResult> {
  let note: NoteChange | undefined;
  const error = await attempt(async () => {
    const r = await work();
    note = { body: r.body, pinned_at: r.pinned_at, edited_at: r.edited_at };
  });
  return { error, note: error ? undefined : note };
}

export async function saveNote(id: string, body: string): Promise<NoteResult> {
  return changed(() => editNote(String(id), String(body)));
}

export async function setNotePinned(id: string, pinned: boolean): Promise<NoteResult> {
  return changed(() => pinNote(String(id), pinned === true));
}

export async function deleteActivity(formData: FormData): Promise<ActivityResult> {
  const error = await attempt(() => removeActivity(String(formData.get('id') ?? '')));

  touch();
  return { error };
}

/**
 * Передать запись коллеге.
 *
 * Правило «передаёт тот, на ком она, или админ» живёт в слое доступа, а не
 * здесь: эта функция защищает только путь через форму. Там же живёт и
 * перенос напоминания — без него «позвоните клиенту» уехало бы прежнему
 * владельцу по задаче, которой у него больше нет.
 */
export async function reassign(formData: FormData): Promise<ActivityResult> {
  const error = await attempt(() => handOver(
    String(formData.get('id') ?? ''),
    String(formData.get('to_agent_id') ?? ''),
  ));

  touch();
  return { error };
}

/**
 * ИТОГ ЗВОНКА В ОДИН КЛИК.
 *
 * Агент положил трубку — и раньше должен был выбрать тип «Звонок»,
 * написать «не дозвонился», потом отдельно завести задачу «перезвонить»
 * и поставить ей срок. Четыре движения ради одной строки, и обычно их
 * не делали вовсе: в ленте сделки звонков не было, хотя звонили.
 *
 * Теперь итог — одна кнопка. «Не дозвонился» и «Перезвонить» сразу ставят
 * задачу на завтра, на 10:00 по Бишкеку: забытый перезвон и есть та
 * сделка, которая тихо уходит к другому агентству.
 */
const CALL_OUTCOME = {
  reached: { body: 'Звонок: дозвонился, поговорили', callback: false },
  missed: { body: 'Звонок: не дозвонился', callback: true },
  callback: { body: 'Звонок: просили перезвонить', callback: true },
} as const;

export type CallOutcome = keyof typeof CALL_OUTCOME;

/** Завтра в 10:00 по Бишкеку (UTC+6, без перехода на летнее время). */
function tomorrowMorning(at = new Date()): string {
  const bishkek = new Date(at.getTime() + 6 * 3600_000);
  const day = Date.UTC(bishkek.getUTCFullYear(), bishkek.getUTCMonth(), bishkek.getUTCDate() + 1);
  return new Date(day + 4 * 3600_000).toISOString();
}

export async function logCall(
  entityType: 'deal' | 'object' | 'requirement' | 'contact',
  entityId: string,
  outcome: CallOutcome,
  note?: string,
): Promise<{ error: string | null }> {
  const plan = CALL_OUTCOME[outcome];
  const error = await attempt(async () => {
    if (!plan) throw new Invalid('Неизвестный итог звонка');
    const extra = (note ?? '').trim().slice(0, 500);
    await createActivity({
      kind: 'call', entity_type: entityType, entity_id: entityId,
      body: extra ? `${plan.body}. ${extra}` : plan.body,
    });
    if (plan.callback) {
      await createActivity({
        kind: 'task', entity_type: entityType, entity_id: entityId,
        body: 'Перезвонить', due_at: tomorrowMorning(),
      });
    }
  });
  touch();
  return { error };
}

/**
 * ЗАДАЧИ ЭТАПА — одной кнопкой.
 *
 * У каждого этапа сделки есть дела, без которых он не закрывается.
 * Держать их в голове — значит забывать на третьей сделке подряд.
 * Кнопка ставит их задачами с разнесёнными сроками; дальше они живут как
 * обычные задачи: отмечаются, переносятся, передаются коллеге.
 */
export async function addStageTasks(dealId: string): Promise<{ error: string | null }> {
  const error = await attempt(async () => {
    // Сделку читаем через dealCard: она отдаётся только стороне сделки,
    // и этап берётся из базы, а не из браузера.
    const deal = await dealCard(dealId);
    if (!deal) throw new NotFound('Сделка не найдена');
    const list = STAGE_TASKS[deal.status as keyof typeof STAGE_TASKS];
    if (!list) throw new Invalid('У закрытой сделки задач этапа нет');
    // Уже поставленные не дублируем: кнопку могут нажать второй раз.
    const have = new Set((await activityFeed('deal', dealId))
      .filter((a) => a.kind === 'task').map((a) => a.body));
    for (const [i, body] of list.filter((t) => !have.has(t)).entries()) {
      const due = new Date(tomorrowMorning());
      due.setUTCDate(due.getUTCDate() + i);
      await createActivity({
        kind: 'task', entity_type: 'deal', entity_id: dealId, body, due_at: due.toISOString(),
      });
    }
  });
  touch();
  return { error };
}

/**
 * Объекты для окна «Записать показ»: пусто — свои опубликованные, с буквами
 * — поиск по всей базе. Показывают и чужие объекты, поэтому не только свои.
 */
export async function showingObjects(
  q: string,
): Promise<Array<{ id: string; label: string; more: string }>> {
  const found = await showingChoices(q.trim().length >= 2 ? q : '');
  return found.map((o) => ({
    id: o.id,
    label: o.place,
    more: [
      o.deal_type === 'sale' ? 'продажа' : 'аренда',
      o.rooms ? `${o.rooms} комн.` : null,
      o.area ? `${o.area.toLocaleString('ru-RU')} м²` : null,
      `${Math.round(o.price).toLocaleString('ru-RU')} ${o.currency === 'USD' ? '$' : 'сом'}`,
    ].filter(Boolean).join(' · '),
  }));
}

/** Записать проведённый показ. Возвращает, что сказать агенту. */
export async function addShowing(
  objectId: string, ago: number, note: string,
): Promise<{ error: string | null; said: string }> {
  let said = '';
  const error = await attempt(async () => {
    const r = await recordShowing({ object_id: objectId, ago, note });
    // Админ в гонке не бежит, и плана у него нет.
    if ((await currentAgent())?.role === 'admin') said = 'Показ записан';
    else if (r.counted) said = `Показ записан: ${r.week} из ${PLAN.shows} за неделю`;
    else said = 'Показ записан за прошлую неделю, в план этой не вошёл';
  });
  revalidatePath('/cabinet/activities');
  revalidatePath('/cabinet');
  return { error, said };
}
