'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  createRequirement as addRequirement, updateRequirement as editRequirement,
  setRequirementTracked,
} from '@/lib/db/requirements';
import { toMinor } from '@/lib/db/money';
import { attempt, explain } from '@/lib/db/report';

export type FormResult = { error: string | null };

const num = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '').trim().replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
const str = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '').trim();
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
    });
    id = created.id;
  } catch (e) {
    return { error: explain(e) };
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
    status: (str(formData.get('status')) ?? undefined) as 'new' | undefined,
    closed_reason: str(formData.get('closed_reason')),
  }));

  if (error) return { error };

  revalidatePath(`/cabinet/requirements/${id}`);
  revalidatePath('/cabinet/requirements');
  redirect(`/cabinet/requirements/${id}`);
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
 * Передвинуть потребность по доске.
 *
 * Отдельным действием, а не общей правкой: доска знает только id и
 * колонку, а общая правка переписала бы всю потребность тем, что лежит в
 * форме, — то есть пустотой.
 *
 * Куда двигать можно, решает слой доступа: «в сделке» он выставить не
 * даст (инвариант 2 — это состояние ставится созданием сделки), и доска
 * такую колонку целью не делает. Но проверка остаётся в данных, а не в
 * том, что кнопки не видно.
 */
export async function moveRequirement(formData: FormData): Promise<FormResult> {
  const id = String(formData.get('id') ?? '');
  const status = String(formData.get('status') ?? '');

  const error = await attempt(() => editRequirement(id, {
    status: status as Parameters<typeof editRequirement>[1]['status'],
  }));

  revalidatePath('/cabinet/requirements');
  revalidatePath(`/cabinet/requirements/${id}`);
  revalidatePath('/cabinet');
  return { error };
}
