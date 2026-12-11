'use server';

import { revalidatePath } from 'next/cache';
import {
  createActivity, deleteActivity as removeActivity, setActivityDone,
  reassignActivity as handOver,
} from '@/lib/db/activities';
import { currentAgent } from '@/lib/db/session';
import { putProof } from '@/lib/db/proofs';
import { attempt } from '@/lib/db/report';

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
