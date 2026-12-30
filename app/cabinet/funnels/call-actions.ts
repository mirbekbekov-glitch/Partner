'use server';

import { revalidatePath } from 'next/cache';
import { canHandleCall, markCallsHandled, returnCalls } from '@/lib/db/calls';
import { createContact } from '@/lib/db/contacts';
import { createRequirement } from '@/lib/db/requirements';
import { canonicalPhone } from '@/lib/db/normalize';
import { callStubName } from '@/lib/call-name';
import { tellClashes } from '@/lib/tell-clashes';

/**
 * Разбор нового звонка.
 *
 * ЧЕТЫРЕ КНОПКИ ПО ИМЕНАМ ВОРОНОК, а не два вопроса подряд. «Снять в
 * аренду» и «Покупка» — это спрос: звонил тот, кто ищет. «Сдать в
 * аренду» и «Продажа» — предложение: звонил собственник. Агент уже
 * знает эти четыре слова, он работает с ними каждый день, и выбор
 * одним нажатием отвечает сразу и на «спрос или объект», и на «аренда
 * или продажа».
 *
 * РАЗОБРАННЫЙ ЗВОНОК ВСЕГДА ЧЕЙ-ТО. В обоих случаях заводится контакт,
 * даже когда объекта ещё нет: звонок привязывается к человеку по
 * номеру, и разговор можно будет послушать с его карточки. Иначе
 * нажатие «Сдать в аренду» и брошенная на полпути форма объекта стёрли
 * бы звонок из виду навсегда.
 */

export type Sorted = { ok: boolean; text: string; go?: string };

const FUNNELS = {
  rent_in: { side: 'demand', deal: 'rent', label: 'снять в аренду' },
  buy: { side: 'demand', deal: 'sale', label: 'купить' },
  rent_out: { side: 'supply', deal: 'rent', label: 'сдать в аренду' },
  sell: { side: 'supply', deal: 'sale', label: 'продать' },
} as const;

type FunnelKey = keyof typeof FUNNELS;

/** Имя, когда агент его не вписал: подпись по номеру. */
const nameFor = (typed: string, phone: string) =>
  typed.trim() || callStubName(canonicalPhone(phone));

export async function sortCall(_prev: Sorted | null, form: FormData): Promise<Sorted> {
  const phone = String(form.get('phone') ?? '').trim();
  const key = String(form.get('funnel') ?? '') as FunnelKey | 'skip';
  const typed = String(form.get('name') ?? '');
  const lead_source = String(form.get('lead_source') ?? '');

  if (!phone) return { ok: false, text: 'Номер потерялся.' };

  try {
    // Чужой звонок не разбирают. Проверка ПЕРЕД заведением: иначе
    // контакт коллеги уже создан, а отказ приходит после.
    if (!await canHandleCall(phone)) {
      return { ok: false, text: 'Этот звонок разбирает другой агент.' };
    }

    // «Не по делу» — тоже разбор. Без него колонка заполнится
    // ошибочными наборами и рекламой, и в ней перестанут искать.
    if (key === 'skip') {
      await markCallsHandled(phone, 'не по делу');
      revalidatePath('/cabinet/funnels');
      return { ok: true, text: 'Убрали в «Не по делу».' };
    }

    const funnel = FUNNELS[key as FunnelKey];
    if (!funnel) return { ok: false, text: 'Неизвестная воронка.' };

    const name = nameFor(typed, phone);

    if (funnel.side === 'demand') {
      // Потребность вместе с контактом заводит один вызов — он же
      // проверяет, не занят ли номер коллегой.
      const made = await createRequirement({
        deal_type: funnel.deal,
        client_name: name,
        client_phone: phone,
        client_lead_source: lead_source,
        requirements_text: `Пришёл звонком. Что нужно — уточнить.`,
      });
      await markCallsHandled(phone, `спрос: ${funnel.label}`);
      // Этот же человек мог звонить и коллеге: теперь известно, кто ведёт.
      await tellClashes();
      revalidatePath('/cabinet/funnels');
      return { ok: true, text: 'Завели заявку.', go: `/cabinet/requirements/${made.id}` };
    }

    const contact = await createContact({
      name,
      phone,
      roles: ['owner'],
      source: 'звонок',
      lead_source,
      note: `Позвонил сам. Хочет ${funnel.label}.`,
    });
    await markCallsHandled(phone, `объект: ${funnel.label}`);
    await tellClashes();
    revalidatePath('/cabinet/funnels');

    // Дальше — форма объекта с подставленным собственником: данные
    // объекта знает только агент, и выдумывать их за него нечем.
    return {
      ok: true,
      text: 'Завели собственника.',
      go: `/cabinet/objects/new?owner=${encodeURIComponent(contact.id)}&deal=${funnel.deal}`,
    };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Не вышло.' };
  }
}

/** Вернуть отложенный номер в новые звонки. */
export async function returnCall(_prev: Sorted | null, form: FormData): Promise<Sorted> {
  const phone = String(form.get('phone') ?? '').trim();
  try {
    const n = await returnCalls(phone);
    revalidatePath('/cabinet/funnels');
    return n > 0
      ? { ok: true, text: 'Номер снова в новых звонках.' }
      : { ok: false, text: 'Номер уже вернули или его отложил другой агент.' };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Не вышло.' };
  }
}
