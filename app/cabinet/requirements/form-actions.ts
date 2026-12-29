'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  createRequirement as addRequirement, updateRequirement as editRequirement,
  setRequirementTracked,
} from '@/lib/db/requirements';
import { objectList } from '@/lib/db/cabinet';
import { toMinor } from '@/lib/db/money';
import { attempt, explain } from '@/lib/db/report';
import { Conflict } from '@/lib/db/errors';
import { knownClient, type KnownClient } from '@/lib/db/contacts';

/** `client` — чей номер занят: форма предложит записать потребность на него. */
export type FormResult = { error: string | null; client?: KnownClient | null };

const num = (v: FormDataEntryValue | null) => {
  // Пробелы долой, как у денег: «1 200» молча становилось пустым.
  const s = String(v ?? '').replace(/\s/g, '').replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
const str = (v: FormDataEntryValue | null) => {
  // Форма шлёт переводы строк по-своему (\r\n): без замены нетронутый
  // текст при каждом сохранении считался бы изменённым.
  const s = String(v ?? '').replace(/\r\n/g, '\n').trim();
  return s === '' ? null : s;
};

/** Бюджет из формы в минорные единицы: в базе деньги целые. */
const money = (v: FormDataEntryValue | null) => toMinor(String(v ?? ''));

/** Списки из формы: по строке или через запятую. */
const list = (v: FormDataEntryValue | null) =>
  String(v ?? '').split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);

/** Комнаты списком чисел. Нечисловое молча отбрасывается, а не роняет форму. */
const numbers = (v: FormDataEntryValue | null) =>
  list(v).map((x) => Number.parseInt(x, 10)).filter((n) => Number.isFinite(n));

/**
 * Площадь в метрах. Ноль и минус — это «не указано», а не площадь:
 * CHECK в базе их всё равно не примет, и падать на них формой незачем.
 */
const area = (v: FormDataEntryValue | null) => {
  const n = num(v);
  return n !== null && n > 0 ? n : null;
};

/**
 * Типы недвижимости — галочки, то есть НЕСКОЛЬКО значений одного имени.
 * getAll, а не get: get вернул бы только первую, и «дом или таунхаус»
 * молча превратилось бы в «дом».
 */
const checks = (fd: FormData, name: string) =>
  fd.getAll(name).map((v) => String(v).trim()).filter(Boolean);

export async function createRequirement(formData: FormData): Promise<FormResult> {
  let id: string;

  try {
    const created = await addRequirement({
      deal_type: (str(formData.get('deal_type')) ?? 'sale') as 'sale',
      contact_id: str(formData.get('contact_id')),
      client_name: str(formData.get('client_name')),
      client_phone: str(formData.get('client_phone')),
      client_company: str(formData.get('client_company')),
      client_lead_source: str(formData.get('client_lead_source')),
      budget_min_minor: money(formData.get('budget_min')),
      budget_max_minor: money(formData.get('budget_max')),
      budget_currency: str(formData.get('budget_currency')),
      zones: list(formData.get('zones')),
      rooms: numbers(formData.get('rooms')),
      kinds: checks(formData, 'kinds'),
      area_min: area(formData.get('area_min')),
      area_max: area(formData.get('area_max')),
      purpose: str(formData.get('purpose')),
      deadline: str(formData.get('deadline')),
      requirements_text: str(formData.get('requirements_text')),
      activity: str(formData.get('activity')),
      subkinds: checks(formData, 'subkinds'),
      needs: checks(formData, 'needs'),
      source_object_id: str(formData.get('source_object_id')),
    });
    id = created.id;
  } catch (e) {
    return {
      error: explain(e),
      client: e instanceof Conflict ? await knownClient(e.contactId).catch(() => null) : null,
    };
  }

  revalidatePath('/cabinet/requirements');
  revalidatePath('/cabinet');
  redirect(`/cabinet/requirements/${id}`);
}

export async function updateRequirement(formData: FormData): Promise<FormResult> {
  const id = String(formData.get('id') ?? '');

  const error = await attempt(() => editRequirement(id, {
    budget_min_minor: money(formData.get('budget_min')),
    budget_max_minor: money(formData.get('budget_max')),
    budget_currency: str(formData.get('budget_currency')),
    zones: list(formData.get('zones')),
    rooms: numbers(formData.get('rooms')),
    kinds: checks(formData, 'kinds'),
    area_min: area(formData.get('area_min')),
    area_max: area(formData.get('area_max')),
    purpose: str(formData.get('purpose')),
    deadline: str(formData.get('deadline')),
    requirements_text: str(formData.get('requirements_text')),
    activity: str(formData.get('activity')),
    subkinds: checks(formData, 'subkinds'),
    needs: checks(formData, 'needs'),
    source_object_id: str(formData.get('source_object_id')),
    status: (str(formData.get('status')) ?? undefined) as 'new' | undefined,
    closed_reason: str(formData.get('closed_reason')),
    // ИМЯ КЛИЕНТА ПРАВИТСЯ ОТСЮДА ЖЕ. Заявка со звонка заводится сама, и
    // клиент у неё зовётся «Звонок +996707070730»: имени в разговоре ещё
    // не было. Агент перезванивает, узнаёт его — и называть человека
    // должен там, где он на него смотрит, а не в другом разделе.
    client_name: str(formData.get('client_name')),
  }));

  if (error) return { error };

  revalidatePath(`/cabinet/requirements/${id}`);
  revalidatePath('/cabinet/requirements');
  // Имя клиента видно и в его карточке, и в списке контактов: правка
  // здесь меняет человека, а не подпись у этой заявки.
  revalidatePath('/cabinet/contacts');
  redirect(`/cabinet/requirements/${id}`);
}

export type TermsResult = { error: string | null };

/**
 * Условия подбора — из самой карточки, без перехода на страницу правки.
 *
 * Шлёт только их: остальные поля в эту форму не входят, и трогать их она
 * не вправе. Право и порядок границ проверяет тот же editRequirement.
 */
export async function saveTerms(formData: FormData): Promise<TermsResult> {
  const id = String(formData.get('id') ?? '');
  const error = await attempt(() => editRequirement(id, {
    budget_min_minor: money(formData.get('budget_min')),
    budget_max_minor: money(formData.get('budget_max')),
    budget_currency: str(formData.get('budget_currency')),
    zones: list(formData.get('zones')),
    rooms: numbers(formData.get('rooms')),
    kinds: checks(formData, 'kinds'),
    area_min: area(formData.get('area_min')),
    area_max: area(formData.get('area_max')),
  }));
  if (error) return { error };
  revalidatePath(`/cabinet/requirements/${id}`);
  revalidatePath('/cabinet/requirements');
  return { error: null };
}

/**
 * Включить или выключить отслеживание заявки.
 *
 * Отдельным действием, а не через общую правку: это не поле формы, а
 * кнопка-переключатель, и у неё свой простой контракт — id и желаемое
 * состояние.
 */
export async function toggleTracked(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const on = String(formData.get('on') ?? '') === '1';
  // Право проверяет setRequirementTracked (владелец заявки или админ);
  // кнопка и так показывается только им, но проверка в данных, а не в
  // том, что кнопки не видно.
  await setRequirementTracked(id, on);
  revalidatePath(`/cabinet/requirements/${id}`);
}

/**
 * Поиск объявления, по которому позвонили.
 *
 * Выпадающим списком не обойтись: объектов тысячи. Поэтому — поиск по
 * тому же запросу, что в базе объектов, и первые восемь попаданий.
 *
 * Отдаются только id и подпись: форма не должна знать про объект
 * ничего сверх того, что покажет строкой.
 */
export async function findObjects(
  q: string,
): Promise<{ id: string; label: string }[]> {
  const text = q.trim();
  if (text.length < 2) return [];
  // Нет доступа или сорвался запрос — пустой список, а не ошибка на всю
  // форму: поле вспомогательное, и из-за него нельзя терять заполненное.
  const found = await objectList({ q: text, perPage: 8 }).catch(() => null);
  if (!found) return [];
  return found.rows.map((o) => ({
    id: o.id,
    label: [
      o.address,
      o.rooms ? `${o.rooms} комн.` : null,
      o.area ? `${o.area} м²` : null,
      `${Math.round(o.price).toLocaleString('ru-RU')} ${o.currency}`,
    ].filter(Boolean).join(' · '),
  }));
}
