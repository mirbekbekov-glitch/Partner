'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { waitUntil } from 'cloudflare:workers';
import {
  confirmActual, createObject as addObject, deleteObject, getObject, publishObject,
  restoreObject, updateObject as editObject, withdrawObject,
  setOnHome,
} from '@/lib/db/objects';
import { LANGS } from '@/lib/i18n';
import { announceListing } from '@/lib/listing-announce';
import { canEditObject } from '@/lib/db/access';
import { Conflict, Forbidden, NotFound } from '@/lib/db/errors';
import {
  createMandate, setMandateContract, setMandateTerms, terminateMandate,
} from '@/lib/db/mandates';
import { currentAgent } from '@/lib/db/session';
import { updateProfile } from '@/lib/db/agents';
import { toMinor } from '@/lib/db/money';
import { forgetMarketView, recountMarketFor } from '@/lib/db/market-cache';
import { lostConnection } from '@/lib/db/errors';
import { attempt, explain } from '@/lib/db/report';
import { describeObject, type DraftResult } from '@/lib/ai/describe';
import { geocode, type Spot } from '@/lib/geocode';
import { missingFields } from '@/lib/mhouse-feed';
import { fromHouse } from '@/lib/db/house-import';

/**
 * Исход действия с формой.
 *
 * `notice` — не ошибка: действие прошло, но о последствии надо сказать.
 * Понадобилось публикации: объявление уходит на сайт и в группу всегда, а
 * на house.kg — только с полным набором полей площадки, и о пробеле агент
 * должен узнать в момент нажатия, а не из отчёта площадки через сутки.
 * Отказывать в публикации из-за требований чужой площадки нельзя: сайт и
 * группа — наши, и они объявление примут.
 */
export type FormResult = { error: string | null; notice?: string };
export type { DraftResult };

/** Пустое поле формы — это «не задано», а не 0 и не пустая строка. */
const num = (v: FormDataEntryValue | null) => {
  // Пробелы долой, как у денег: «1 200» молча становилось пустым.
  const s = String(v ?? '').replace(/\s/g, '').replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
const str = (v: FormDataEntryValue | null) => {
  // Форма шлёт переводы строк по-своему (\r\n): без замены нетронутое
  // описание при каждом сохранении считалось бы изменённым.
  const s = String(v ?? '').replace(/\r\n/g, '\n').trim();
  return s === '' ? null : s;
};

/**
 * Цена из формы в минорные единицы.
 *
 * Человек вводит «55000», а в базе деньги целые: иначе комиссия, которая
 * делится пополам, теряла бы копейку на каждом делении.
 */
const money = (v: FormDataEntryValue | null) => toMinor(String(v ?? ''));

/**
 * Фотографии: по одной на строку или через запятую.
 *
 * Разбор здесь, а не в слое доступа: это форма ввода, а не правило
 * предметной области.
 */
/**
 * Подписи приходят картой «адрес снимка → текст» в одном поле JSON.
 *
 * Одним полем, а не парой полей на снимок: снимков бывает двадцать, и
 * двадцать пар имён в форме пришлось бы держать в согласии с порядком,
 * который человек меняет прямо на странице.
 */
const captions = (v: FormDataEntryValue | null): Record<string, string> => {
  try {
    const raw: unknown = JSON.parse(String(v ?? '{}'));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Record<string, string> = {};
    for (const [k, text] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof text === 'string') out[k] = text;
    }
    return out;
  } catch {
    // Испорченное поле — не повод терять правку объекта: подписи
    // необязательны, адрес и цена важнее.
    return {};
  }
};

const photos = (v: FormDataEntryValue | null) =>
  String(v ?? '')
    .split(/[\n,]+/)
    .map((x) => x.trim())
    .filter(Boolean);


/**
 * Поля выгрузки из формы.
 *
 * Общие для создания и правки: иначе одно из двух мест однажды отстанет, и
 * объект, заведённый с координатами, потеряет их при первой же правке.
 *
 * Значения списков не проверяются здесь намеренно: в форме это выпадающие
 * списки, а окончательную проверку делает фид — он просто не возьмёт
 * значение, которого нет в справочнике площадки.
 */
/**
 * Срок аренды из формы — в дни.
 *
 * Форма присылает код пресета, а не дни: выбор из четырёх понятных
 * строк агент делает за секунду, а два числовых поля он не заполнит
 * никогда — ровно так же не заполнялись координаты, пока не появилась
 * карта. Дни — главное, код — подпись к ним.
 */
const TERM_DAYS: Record<string, [number, number | null]> = {
  daily: [1, 30],
  short: [30, 90],
  months6: [90, 180],
  year: [365, null],
};

const termFields = (formData: FormData) => {
  const [min, max] = TERM_DAYS[str(formData.get('term')) ?? ''] ?? [null, null];
  return { term_days_min: min, term_days_max: max };
};

/*
 * commercial_type и rental_term здесь больше нет нарочно. Значения для
 * площадки ВЫВОДЯТСЯ из нашего subkind и наших дней; спрашивать их отдельно
 * значило бы держать две правды об одном объекте. У объектов, заведённых
 * раньше, прежнее значение остаётся в записи запасным путём — поэтому
 * форма его и не трёт: поля в форме нет, в patch оно не попадает, колонка
 * не меняется.
 */
const platformFields = (formData: FormData) => ({
  latitude: num(formData.get('latitude')),
  longitude: num(formData.get('longitude')),
  region: str(formData.get('region')),
  district: str(formData.get('district')),
  micro_district: str(formData.get('micro_district')),
  house_number: str(formData.get('house_number')),
  landmark: str(formData.get('landmark')),
  building_type: str(formData.get('building_type')),
  serie: str(formData.get('serie')),
  land_area: num(formData.get('land_area')),
  room_location: str(formData.get('room_location')),
  parking_type: str(formData.get('parking_type')),
  build_year: num(formData.get('build_year')),
});


/**
 * Телефон агента — обязателен при заведении объекта.
 *
 * Объявление без связи бессмысленно: покупатель читает карточку и не
 * может ничего спросить. Поэтому номер спрашивается там же, где всё
 * остальное, а не прячется в профиле, куда агент заходит раз в жизнь.
 *
 * Сохраняется он в профиль, а не в объект: номер у агента один, и держать
 * его копию в каждой карточке значит получить десять разных номеров
 * одного человека, из которых девять устареют.
 *
 * Чужой профиль не трогается. Номер записывается только тогда, когда он
 * отличается от своего же: админ, правящий чужой объект, иначе переписал
 * бы СВОЙ номер тем, что стоит в карточке коллеги.
 */
async function saveOwnPhone(formData: FormData): Promise<string | null> {
  const phone = str(formData.get('agent_phone'));
  if (!phone) return 'Впишите свой телефон: без него объявление не опубликовать.';

  const me = await currentAgent();
  if (me && (me.phone ?? '') !== phone) {
    try {
      await updateProfile({ phone });
    } catch (e) {
      return explain(e);
    }
  }

  return null;
}


/**
 * Комиссия из формы.
 *
 * Два числа, которые агент называет словами: сколько он берёт с объекта
 * и сколько отдаёт тому, кто приведёт покупателя. Первое пусто —
 * работает базовое правило (2 % при продаже, половина месяца при
 * аренде). Второе — процентом или суммой, как договорились; пусто —
 * условие не названо, и витрина так и скажет.
 *
 * Процент при аренде считается от МЕСЯЧНОЙ платы, и это другая величина
 * справочника (months_share), а не процент цены: цена у аренды и есть
 * месячная плата, но правило должно называться тем, что оно значит.
 */
function commissionFields(formData: FormData, deal: string): {
  rule: string | null; rate: number | null; fee: number | null;
} {
  const percent = num(formData.get('commission_percent'));
  const rule = percent === null ? null : JSON.stringify(
    deal === 'rent'
      ? { kind: 'months_share', value: percent / 100 }
      : { kind: 'percent', value: percent },
  );

  // Процент партнёра — от СДЕЛКИ, а не от нашей комиссии: «отдаю 1 % с
  // продажи», «отдаю 20 % месяца». Дробный разрешён: 0,5 % — обычное
  // условие при продаже.
  const rateRaw = str(formData.get('partner_rate'));
  const rate = rateRaw === null ? null : num(formData.get('partner_rate'));

  // Сумма, которую не удалось прочесть, — это NaN, а не «пусто»: слой
  // доступа откажет словами, вместо того чтобы молча стереть условие.
  const feeRaw = str(formData.get('partner_fee'));
  const fee = feeRaw === null ? null : (toMinor(feeRaw) ?? Number.NaN);

  return { rule, rate, fee };
}

export async function createObject(formData: FormData): Promise<FormResult> {
  const price = money(formData.get('price'));
  if (price === null) return { error: 'Укажите цену.' };

  const phoneError = await saveOwnPhone(formData);
  if (phoneError) return { error: phoneError };

  const commission = commissionFields(formData, str(formData.get('deal_type')) ?? 'sale');
  const mandateKind = str(formData.get('mandate_kind'));
  let id: string;

  try {
    const created = await addObject({
      id: str(formData.get('submission')),
      kind: str(formData.get('kind')) ?? 'flat',
      subkind: str(formData.get('subkind')),
      ...termFields(formData),
      deal_type: (str(formData.get('deal_type')) ?? 'sale') as 'sale',
      address: str(formData.get('address')) ?? '',
      price_minor: price,
      city: str(formData.get('city')),
      zone: str(formData.get('zone')),
      rooms: num(formData.get('rooms')),
      area: num(formData.get('area')),
      floor: num(formData.get('floor')),
      floors_total: num(formData.get('floors_total')),
      currency: str(formData.get('currency')) ?? 'USD',
      description: str(formData.get('description')),
      ...platformFields(formData),
      photos: photos(formData.get('photos')),
      photo_captions: captions(formData.get('photo_captions')),
      owner_name: str(formData.get('owner_name')),
      owner_phone: str(formData.get('owner_phone')),
      // Мандат создаётся, только если вид выбран: иначе объект заводится
      // без договора сознательно.
      mandate_kind: mandateKind as 'exclusive' | null,
      mandate_valid_to: str(formData.get('mandate_valid_to')),
      mandate_start_price_minor: money(formData.get('mandate_start_price')),
      mandate_commission_rule: commission.rule,
      mandate_partner_rate: commission.rate,
      mandate_partner_fee_minor: commission.fee,
      contract_confirmed: formData.get('contract_confirmed') === 'on',
      document_url: str(formData.get('document_url')),
    });
    id = created.id;
  } catch (e) {
    if (lostConnection(e)) {
      console.error('обрыв связи при создании объекта', e);
      return {
        error: 'Связь с базой оборвалась, объект пока не сохранён. Не закрывайте страницу: '
          + 'всё заполненное на месте. Нажмите «Создать объект» ещё раз, дубля не будет.',
      };
    }
    return { error: explain(e) };
  }

  revalidatePath('/cabinet/objects');
  revalidatePath('/cabinet');
  // ?created — чтобы карточка показала тост: redirect уносит состояние
  // формы, и об удачном сохранении иначе ничто не говорит. Метку снимает
  // с адреса сам FlashToast.
  redirect(`/cabinet/objects/${id}?created=1`);
}

export async function updateObject(formData: FormData): Promise<FormResult> {
  const id = String(formData.get('id') ?? '');
  const price = money(formData.get('price'));
  if (price === null) return { error: 'Укажите цену.' };

  const phoneError = await saveOwnPhone(formData);
  if (phoneError) return { error: phoneError };

  const error = await attempt(() => editObject(id, {
    kind: str(formData.get('kind')) ?? undefined,
    subkind: str(formData.get('subkind')),
    ...termFields(formData),
    deal_type: (str(formData.get('deal_type')) ?? undefined) as 'sale' | undefined,
    address: str(formData.get('address')) ?? undefined,
    price_minor: price,
    city: str(formData.get('city')) ?? undefined,
    zone: str(formData.get('zone')),
    rooms: num(formData.get('rooms')),
    area: num(formData.get('area')),
    floor: num(formData.get('floor')),
    floors_total: num(formData.get('floors_total')),
    currency: str(formData.get('currency')) ?? 'USD',
    description: str(formData.get('description')),
    photos: photos(formData.get('photos')),
    photo_captions: captions(formData.get('photo_captions')),
    ...platformFields(formData),
  }));

  if (error) return { error };

  revalidatePath(`/cabinet/objects/${id}`);
  revalidatePath('/cabinet/objects');
  redirect(`/cabinet/objects/${id}?saved=1`);
}

/**
 * Удаление объекта.
 *
 * Право — только у админа, и проверяет его слой доступа, а не это
 * действие: форму обойти тривиально.
 *
 * При успехе уводим в список: карточки больше нет, и остаться на ней
 * значило бы показать 404 на месте только что удалённого объекта.
 */
export async function removeObject(formData: FormData): Promise<FormResult> {
  const error = await attempt(() => deleteObject(String(formData.get('id') ?? '')));
  if (error) return { error };

  revalidatePath('/cabinet/objects');
  revalidatePath('/cabinet');
  redirect('/cabinet/objects?deleted=1');
}

/** Публикация, снятие, мандат — действия с карточки объекта. */
export async function objectAction(formData: FormData): Promise<FormResult> {
  const id = String(formData.get('id') ?? '');
  const what = String(formData.get('what') ?? '');

  let error: string | null;

  let notice: string | undefined;

  if (what === 'publish') {
    // Состояние ДО публикации: по нему видно, настоящий ли это переход.
    // Без него повторное нажатие «Опубликовать» на уже опубликованном
    // объекте слало бы в группу дубль — а нажимают его и по второму разу,
    // не поняв, сработало ли с первого.
    const was = (await getObject(id))?.publication_state;

    error = await attempt(() => publishObject(id));

    if (!error && was !== 'published') {
      // Объявление в группу. Не ждём и не роняем публикацию: объект уже
      // опубликован, и отменять это из-за недоставленного сообщения
      // нельзя. Но неудачу записываем — молчащая группа иначе не
      // отличима от того, что объявлений просто нет.
      //
      // waitUntil: Worker вправе оборвать незавершённое вместе с ответом,
      // и тогда не уйдёт ни сообщение, ни запись о том, что оно не ушло.
      const published = await getObject(id);
      if (published) {
        // Пробелы для house.kg — тем же missingFields, которым строится
        // сам фид, и которым карточка показывает строку «Выгрузка». Здесь
        // он нужен ещё раз, потому что строку на карточке можно не
        // прочитать, а на кнопку нажимают глядя на кнопку. Без этого
        // объявление уходило на сайт и молча не уходило на площадку.
        // Привезённое с площадки спрашивается ПЕРВЫМ: пробелы у такой
        // карточки тоже бывают, но закрывать их незачем — объявление на
        // house.kg уже стоит, и назад оно не поедет в любом случае.
        if (fromHouse(published.source)) {
          notice = 'Опубликовано на сайте. На house.kg не уйдёт:'
            + ' объявление привезено оттуда, и там оно уже есть.';
        } else {
          const gaps = missingFields(published);
          if (gaps.length > 0) {
            notice = `Опубликовано на сайте, но на house.kg не уйдёт:`
              + ` не хватает ${gaps.join(', ')}.`;
          }
        }

        waitUntil(
          announceListing(published).then(({ sent, note }) => {
            if (!sent) console.error(`объявление ${id} не ушло в группу — ${note}`);
            else if (note) console.error(`объявление ${id}: ${note}`);
          }),
        );
      }
    }
  } else if (what === 'announce') {
    // Выложить в группу вручную. Нужна и для объявлений, опубликованных
    // ДО появления автоматической отправки, и потом: цену поменяли,
    // объявление стоит показать снова.
    //
    // Здесь ЖДЁМ ответа, в отличие от публикации: человек нажал кнопку
    // ради этого и должен увидеть, вышло или нет. При публикации ждать
    // нечего — там главное уже произошло.
    error = await attempt(async () => {
      if (!(await canEditObject(id))) {
        throw new Forbidden('Выкладывает объявление тот, кто его ведёт, или админ');
      }
      const o = await getObject(id);
      if (!o) throw new NotFound('Объект не найден');
      if (o.publication_state !== 'published') {
        throw new Conflict('В группу выкладывается только опубликованное объявление.');
      }
      const { sent, note } = await announceListing(o);
      // Не ушло — это ошибка действия: человек ждал результата.
      // Ушло с оговоркой — тоже скажем, но тревоги тут нет.
      if (!sent) throw new Conflict(`Не ушло в группу: ${note}`);
      if (note) console.error(`объявление ${id}: ${note}`);
    });
  } else if (what === 'withdraw') {
    // Причину проверяет слой доступа (object-state): сюда она приходит
    // из формы и может быть пустой — снятие без исхода остаётся «в архиве».
    error = await attempt(() => withdrawObject(id, str(formData.get('reason'))));
  } else if (what === 'restore') {
    error = await attempt(() => restoreObject(id));
  } else if (what === 'confirm_actual') {
    error = await attempt(() => confirmActual(id));
  } else if (what === 'home_on' || what === 'home_off') {
    error = await attempt(() => setOnHome(id, what === 'home_on'));
    if (!error) for (const l of LANGS) revalidatePath(`/${l}`);
  } else if (what === 'create_mandate') {
    // Комиссия задаётся здесь же, а не отдельным шагом после: её называют
    // в том же разговоре с собственником, что и вид договора.
    const commission = commissionFields(formData, str(formData.get('deal_type')) ?? 'sale');
    error = await attempt(() => createMandate({
      object_id: id,
      kind: (str(formData.get('mandate_kind')) ?? 'non_exclusive') as 'non_exclusive',
      valid_to: str(formData.get('mandate_valid_to')),
      contract_confirmed: formData.get('contract_confirmed') === 'on',
      document_url: str(formData.get('document_url')),
      commission_rule: commission.rule,
      partner_rate: commission.rate,
      partner_fee_minor: commission.fee,
    }));
  } else if (what === 'contract_terms') {
    // Сам договор: вид, срок, документ и подтверждение. Раньше это
    // задавалось только при создании объекта, и объект, заведённый до
    // формы, застревал на «договор требует подтверждения» навсегда.
    const mandateId = String(formData.get('mandate_id') ?? '');
    error = await attempt(async () => {
      await setMandateContract(mandateId, {
        kind: (str(formData.get('mandate_kind')) ?? undefined) as 'exclusive' | undefined,
        valid_to: formData.get('mandate_valid_to') === null
          ? undefined : str(formData.get('mandate_valid_to')),
        document_url: formData.get('document_url') === null
          ? undefined : str(formData.get('document_url')),
        contract_confirmed: formData.get('contract_confirmed') === 'on',
      });

      // Комиссия едет своим вызовом и своей записью в журнале: это другое
      // условие и другой вопрос к договору. Кнопка «Подтвердить» полей
      // комиссии не присылает вовсе — тогда её и не трогаем.
      if (formData.has('commission_percent') || formData.has('partner_rate')
          || formData.has('partner_fee')) {
        const commission = commissionFields(formData, str(formData.get('deal_type')) ?? 'sale');
        await setMandateTerms(mandateId, {
          commission_rule: commission.rule, partner_rate: commission.rate,
          partner_fee_minor: commission.fee,
        });
      }
    });
  } else if (what === 'commission_terms') {
    // Условия комиссии действующего договора: их меняют чаще, чем
    // заключают договор заново, и ради этого незачем расторгать мандат.
    const deal = str(formData.get('deal_type')) ?? 'sale';
    const commission = commissionFields(formData, deal);
    error = await attempt(() => setMandateTerms(
      String(formData.get('mandate_id') ?? ''),
      {
        commission_rule: commission.rule, partner_rate: commission.rate,
        partner_fee_minor: commission.fee,
      },
    ));
  } else if (what === 'terminate_mandate') {
    error = await attempt(() => terminateMandate(
      String(formData.get('mandate_id') ?? ''),
      str(formData.get('reason')),
    ));
  } else {
    return { error: 'Неизвестное действие.' };
  }

  if (error) return { error };

  revalidatePath(`/cabinet/objects/${id}`);
  revalidatePath('/cabinet/objects');
  revalidatePath('/cabinet');
  return { error: null, notice };
}

/**
 * Черновик описания: модель пишет, агент правит и сохраняет.
 *
 * Проверка прав здесь своя, и она нужна. Остальные действия страницы
 * кончаются обращением к слою доступа, который сам зовёт requireAgent().
 * Но модель живёт ВНЕ базы: генерация ничего не читает и не пишет, значит
 * ни одна проверка слоя доступа её не прикрывает. Без этой строки любой,
 * кто дотянулся до действия, тратил бы чужие деньги на генерацию.
 *
 * Ничего не сохраняется: результат возвращается в форму. Описание
 * попадает в базу тогда же, когда и остальные поля, — когда агент нажал
 * «Сохранить», прочитав текст.
 */
export async function draftDescription(formData: FormData): Promise<DraftResult> {
  if (!(await currentAgent())) {
    return { text: null, error: 'Генерация доступна одобренным агентам.' };
  }

  return describeObject({
    kind: str(formData.get('kind')) ?? 'flat',
    deal_type: str(formData.get('deal_type')) ?? 'sale',
    address: str(formData.get('address')),
    zone: str(formData.get('zone')),
    rooms: num(formData.get('rooms')),
    area: num(formData.get('area')),
    floor: num(formData.get('floor')),
    floors_total: num(formData.get('floors_total')),
    price: num(formData.get('price')),
    currency: str(formData.get('currency')),
    notes: str(formData.get('description')),
  });
}


/**
 * Догадка о координатах по тому, что уже введено в карточке.
 *
 * Проверка на агента — по той же причине, что и у генерации описания:
 * действие ходит НАРУЖУ, мимо слоя доступа, и без этой строки любой, кто
 * дотянулся до него, ходил бы в чужую службу от нашего имени.
 *
 * Ничего не сохраняется: точка возвращается в форму, агент видит её на
 * карте и сохраняет вместе с остальными полями — или двигает, или
 * убирает. Догадка, записанная молча, однажды отправит покупателя не в
 * тот двор.
 */
export async function findOnMap(formData: FormData): Promise<{
  point: Spot | null;
  error?: string;
}> {
  if (!(await currentAgent())) {
    return { point: null, error: 'Поиск по адресу доступен одобренным агентам.' };
  }

  // Город и район сужают поиск: «Московская» есть и в Бишкеке, и в Оше.
  const query = [
    str(formData.get('address')),
    str(formData.get('zone')),
    str(formData.get('city')) ?? 'Бишкек',
  ].filter(Boolean).join(', ');

  if (!str(formData.get('address'))) {
    return { point: null, error: 'Сначала впишите адрес.' };
  }

  try {
    const point = await geocode(query);
    return point
      ? { point }
      : { point: null, error: 'По такому адресу ничего не нашлось — поставьте точку сами.' };
  } catch {
    // Служба чужая и может молчать. Это не повод ронять форму: карта
    // остаётся, точку всегда можно поставить рукой.
    return { point: null, error: 'Служба карт не ответила — поставьте точку сами.' };
  }
}

/**
 * Пересчитать сравнение с рынком по этому объекту.
 *
 * Отдельным действием, а не правкой объекта: цена могла не меняться, а
 * рынок с утра ушёл, и агенту нужен сегодняшний ответ. Считает не это
 * действие, а следующая отрисовка карточки — здесь только забываем
 * старое.
 */
export async function recountMarket(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  /* Забыть и тут же посчитать заново. Карточка больше не считает рынок
     сама — иначе агент ждал бы секунд десять при каждом открытии, — но
     здесь ожидание попросили, и ответ должен появиться по нажатию, а не
     в следующий прогон расписания.

     Отказ ничего не ломает: не забыли старое — значит, показали прежний
     ответ, и человек нажмёт ещё раз. */
  await attempt(async () => {
    await forgetMarketView(id);
    await recountMarketFor(id);
  });
  revalidatePath(`/cabinet/objects/${id}`);
}
