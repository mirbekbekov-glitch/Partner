'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import { ObjectPick } from './ObjectPick';
import { isStubName } from '@/lib/call-name';
import type { FormResult } from './form-actions';
import {
  COMMERCIAL_KINDS, KIND_LABEL, NEEDS, PURPOSE_LABEL, PURPOSES,
} from '@/lib/request-labels';

export type RequirementDraft = {
  id?: string;
  deal_type: string;
  budget_min: number | null;
  budget_max: number | null;
  budget_currency: string;
  zones: string[] | null;
  rooms: number[] | null;
  kinds: string[] | null;
  area_min: number | null;
  area_max: number | null;
  purpose: string | null;
  deadline: string | null;
  requirements_text: string | null;
  activity?: string | null;
  source_object_id?: string | null;
  source_object_label?: string | null;
  subkinds?: string[] | null;
  needs?: string[] | null;
  status?: string;
  closed_reason?: string | null;
  /** Имя клиента. В правке его тоже меняют — см. раздел «Клиент». */
  client_name?: string | null;
  /** Телефон клиента. Показывается, но не правится: см. там же. */
  client_phone?: string | null;
  /** Чей это человек: ссылка из раздела «Клиент» ведёт в его карточку. */
  contact_id?: string | null;
};

/**
 * Типы недвижимости — семь значений словаря объектов.
 *
 * Берутся из KIND_LABEL, а не перечисляются здесь заново: второй список
 * разошёлся бы с первым, и в форме появился бы тип, по которому подбор
 * не находит ничего.
 */
const KINDS = Object.entries(KIND_LABEL);

// «В сделке» в списке нет: он ставится созданием сделки из подбора
// (инвариант 2), и база такую правку вручную отклоняет.
const STATUSES: [string, string][] = [
  ['new', 'новая'],
  ['qualified', 'квалифицирована'],
  ['in_showings', 'в показах'],
  ['closed', 'закрыта'],
  ['lost', 'отвал'],
];

export function RequirementForm({
  action,
  draft,
  mode,
}: {
  action: (fd: FormData) => Promise<FormResult>;
  /** Partial: форму открывают и с одним проставленным полем — объектом. */
  draft?: Partial<RequirementDraft>;
  mode: 'create' | 'edit';
}) {
  // Коммерческий блок показывается по отметке «коммерческая», поэтому
  // отметки живут в состоянии, а не только в DOM: иначе поля «под что
  // ищет» пришлось бы держать открытыми у того, кто ищет квартиру.
  const [kinds, setKinds] = useState<string[]>(draft?.kinds ?? []);
  const commercial = kinds.includes('commercial');

  // Имени нет: либо контакт завёл разбор звонка и человек ещё не
  // назвался, либо запись приехала импортом без имени — таких в базе
  // больше половины. Для формы это один случай: поле пустое, подсказка
  // просит имя, номер показан ниже и не трогается.
  const unnamed = isStubName(draft?.client_name);

  // Ссылка на человека — только когда он этому агенту виден (инвариант
  // 4): у закрытого контакта имя и номер приходят пустыми, и вести
  // туда значило бы обещать страницу, которая откажет.
  const clientHref = draft?.contact_id && (draft.client_name || draft.client_phone)
    ? `/cabinet/contacts/${draft.contact_id}`
    : null;

  const [state, formAction, pending] = useActionState<FormResult, FormData>(
    async (_prev, fd) => action(fd),
    { error: null },
  );

  return (
    <form action={formAction}>
      {draft?.id ? <input type="hidden" name="id" value={draft.id} /> : null}

      <div className="form-wide">

      {/* КЛИЕНТ ПЕРВЫМ: сперва кто, потом что он ищет.

          В ПРАВКЕ ОН ТОЖЕ ЕСТЬ, и это не удобство. Заявка, пришедшая
          звонком, заводится сама, и клиент у неё называется «Звонок
          +996707070730» — имени в разговоре ещё не прозвучало. Агент
          перезванивает, узнаёт, что это Гульназ, открывает правку — а
          назвать её негде: раздел показывался только при заведении, и
          приходилось идти искать карточку контакта. */}
      {mode === 'create' ? (
        <section className="form-sec">
          <h3>Клиент</h3>
          <p className="key sec-hint">
            Телефон виден вам, участникам активной сделки и администратору.
          </p>
          <div className="field">
            <label className="key" htmlFor="client_name">Имя</label>
            <input id="client_name" name="client_name" type="text" required
                   autoComplete="off" placeholder="Жумаев Азамат" />
          </div>
          <div className="field">
            <label className="key" htmlFor="client_phone">Телефон</label>
            <input id="client_phone" name="client_phone" type="tel"
                   autoComplete="off" placeholder="+996 700 00 00 00" />
          </div>
          <p className="key" style={{ marginTop: 10 }}>
            Если клиент уже есть в базе — не заводите второго: один человек, одна
            запись. Заведите ему вторую потребность с его карточки.
          </p>
        </section>
      ) : null}

      {mode === 'edit' ? (
        <section className="form-sec">
          <h3>Клиент</h3>
          <p className="key sec-hint">
            {unnamed
              ? 'Имени пока нет — запись завелась без него. Впишите имя: оно встанет во все его заявки и в карточку контакта. Номер остаётся как есть.'
              : 'Имя одно на все его заявки: исправленное здесь, оно меняется и в карточке контакта, и в списках.'}
          </p>
          <div className="field">
            <label className="key" htmlFor="client_name">Имя</label>
            {/* ПОДПИСЬ ПО НОМЕРУ В ПОЛЕ НЕ СТОИТ. Её написал разбор
                звонка, а не человек, и агент приходил сюда вписать имя —
                но сначала должен был стереть номер, который сам же и
                просил не трогать. Пустое поле с подсказкой просит ровно
                то, чего не хватает; номер показан строкой ниже и никуда
                не девается. Пустым оставленное поле имя не стирает:
                сохранять нечего — подпись по номеру останется. */}
            <input id="client_name" name="client_name" type="text"
                   autoComplete="off"
                   placeholder={unnamed ? 'Как зовут клиента' : 'Жумаев Азамат'}
                   defaultValue={unnamed ? '' : (draft?.client_name ?? '')} />
          </div>
          {/* ТЕЛЕФОН ПОКАЗАН, НО НЕ ПРАВИТСЯ. По нему человека узнают и
              склеивают: один номер — один контакт. Подменённый здесь, он
              либо увёл бы заявку к чужому человеку, либо завёл второго с
              тем же номером.

              И СКАЗАНО, ГДЕ ОН ЖИВЁТ, СО ССЫЛКОЙ. Прежняя строка
              отправляла «в карточку клиента», не говоря, где она и
              почему номера нет здесь: человек-то вот он. Клиент один на
              все свои заявки — номера, почта и остальные заявки у него,
              а не у этой строчки.

              Новой вкладкой: по ссылке идут подсмотреть, а форма к
              этому времени уже наполовину заполнена, и уход со
              страницы стёр бы набранное. */}
          {draft?.client_phone ? (
            <p className="key">
              Телефон: {draft.client_phone} — он у клиента, а не у этой
              заявки.{' '}
              {clientHref ? (
                <>
                  <Link href={clientHref} target="_blank" rel="noreferrer">
                    Карточка клиента ↗
                  </Link>
                  {': номера, почта, остальные его заявки.'}
                </>
              ) : null}
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="form-sec" data-sec="search">
        <h3>Что ищет</h3>
        <p className="key sec-hint">С этого начинается разговор.</p>

        <div className="field">
          <label className="key" htmlFor="deal_type">Сделка</label>
          <select id="deal_type" name="deal_type" required
                  defaultValue={draft?.deal_type ?? 'sale'}>
            <option value="sale">купить</option>
            <option value="rent">снять</option>
          </select>
        </div>

        {/* Объявление идёт перед типом: разговор начинается с «звоню по
            вашему объявлению», и записывается это первым. */}
        <ObjectPick value={draft?.source_object_id}
                    label={draft?.source_object_label} />

        {/* Фишками, а не выпадающим списком: клиент редко ищет ровно один
            тип. «Дом или таунхаус» — один запрос, и выбор из одного
            заставил бы агента завести вторую потребность тому же человеку. */}
        <fieldset className="field">
          <legend className="key">Тип недвижимости</legend>
          <div className="choices">
            {KINDS.map(([code, label]) => (
              <label key={code} className="choice">
                <input type="checkbox" name="kinds" value={code}
                       checked={kinds.includes(code)}
                       onChange={(e) => setKinds((prev) => (
                         e.target.checked
                           ? [...prev, code]
                           : prev.filter((k) => k !== code)
                       ))} />
                <span>{label}</span>
              </label>
            ))}
          </div>
          <p className="key" style={{ marginTop: 8 }}>
            Ничего не отмечено — подойдёт любой тип.
          </p>
        </fieldset>
      </section>

      {/* ПОД ЧТО ИЩУТ — сразу под типом и только у коммерческой, как
          «Вид коммерции» в форме объекта.

          До этих полей потребность знала площадь и бюджет, но не знала
          главного: цветочному нужны витрина, первый этаж и вода, кафе —
          вытяжка и мощность. Агент спрашивал это по телефону и держал в
          голове, а когда через месяц появлялось помещение, вспомнить,
          кому оно подходит, было не по чему.

          Вид деятельности остаётся свободной строкой рядом с галочками:
          «цветочный магазин» и «кофейня навынос» в список не уложить, а
          искать потом будут именно этими словами — они уходят в
          search_text вместе с подписями отмеченного. */}

      <section className="form-sec" data-sec="money">
        <h3>Деньги и место</h3>
        <p className="key sec-hint">По этим числам подбор и отсекает лишнее.</p>

        {/* Бюджет одним полем с двумя границами и валютой: слово
            «бюджет» стояло три раза подряд над тремя полями. */}
        <fieldset className="field">
          <legend className="key">Бюджет</legend>
          <div className="range">
            <input id="budget_min" name="budget_min" type="text" inputMode="decimal"
                   aria-label="Бюджет от" placeholder="от"
                   defaultValue={draft?.budget_min ?? ''} />
            <span className="dash" aria-hidden="true">—</span>
            <input name="budget_max" type="text" inputMode="decimal"
                   aria-label="Бюджет до" placeholder="до"
                   defaultValue={draft?.budget_max ?? ''} />
            {/* Валюта здесь, а не в общих настройках: она относится к этим
                двум числам и ни к чему больше. Цена объекта живёт со своей
                валютой, подбор сводит обе курсом. */}
            <select name="budget_currency" aria-label="Валюта бюджета"
                    defaultValue={draft?.budget_currency ?? 'USD'}>
              <option value="USD">$</option>
              <option value="KGS">сом</option>
            </select>
          </div>
        </fieldset>

        <fieldset className="field">
          <legend className="key">Площадь, м²</legend>
          <div className="range">
            <input id="area_min" name="area_min" type="text" inputMode="decimal"
                   aria-label="Площадь от" placeholder="от"
                   defaultValue={draft?.area_min ?? ''} />
            <span className="dash" aria-hidden="true">—</span>
            <input name="area_max" type="text" inputMode="decimal"
                   aria-label="Площадь до" placeholder="до"
                   defaultValue={draft?.area_max ?? ''} />
          </div>
        </fieldset>

        <div className="field">
          <label className="key" htmlFor="zones">Зоны</label>
          <input id="zones" name="zones" type="text"
                 defaultValue={(draft?.zones ?? []).join(', ')} placeholder="Центр, Юг" />
          <p className="key">Через запятую.</p>
        </div>

        <div className="field">
          <label className="key" htmlFor="rooms">Комнат</label>
          <input id="rooms" name="rooms" type="text"
                 defaultValue={(draft?.rooms ?? []).join(', ')} placeholder="2, 3" />
          <p className="key">Через запятую.</p>
        </div>
      </section>

      {commercial ? (
        /* РЯД ЦЕЛИКОМ: тут две решётки по полтора десятка фишек, и в
           трети ширины слова в них переносились бы по слогам. */
        <section className="form-sec span-all">
          <h3>Под какое дело</h3>
          <p className="key sec-hint">
            Цветочному нужны витрина, первый этаж и вода, кафе — вытяжка и
            мощность. Раньше это держали в голове, и через месяц, когда
            появлялось помещение, вспомнить, кому оно подходит, было не по чему.
          </p>

          <div className="field">
            <label className="key" htmlFor="activity">Вид деятельности</label>
            <input id="activity" name="activity" type="text"
                   defaultValue={draft?.activity ?? ''}
                   placeholder="Цветочный магазин" />
            <p className="key">Словами клиента. По ним помещение потом и находят.</p>
          </div>

          <fieldset className="field">
            <legend className="key">Вид помещения</legend>
            <div className="choices">
              {COMMERCIAL_KINDS.map(([code, label]) => (
                <label key={code} className="choice">
                  <input type="checkbox" name="subkinds" value={code}
                         defaultChecked={(draft?.subkinds ?? []).includes(code)} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <p className="key" style={{ marginTop: 8 }}>
              Отмечайте всё, что подойдёт: объект ищется по этим видам.
            </p>
          </fieldset>

          <fieldset className="field">
            <legend className="key">Требования к помещению</legend>
            <div className="choices">
              {NEEDS.map(([code, label]) => (
                <label key={code} className="choice">
                  <input type="checkbox" name="needs" value={code}
                         defaultChecked={(draft?.needs ?? []).includes(code)} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <p className="key" style={{ marginTop: 8 }}>
              Из-за этого чаще всего отказываются, уже приехав смотреть.
            </p>
          </fieldset>
        </section>
      ) : null}

      <section className="form-sec" data-sec="details">
        <h3>Подробности</h3>
        <p className="key sec-hint">
          То, что не отсекает объекты, но решает дело при показе.
        </p>

        <div className="field">
          <label className="key" htmlFor="purpose">Для чего</label>
          <select id="purpose" name="purpose" defaultValue={draft?.purpose ?? ''}>
            <option value="">не указано</option>
            {PURPOSES.map((p) => (
              <option key={p} value={p}>{PURPOSE_LABEL[p]}</option>
            ))}
          </select>
          <p className="key">Под сдачу и для себя подбирают разное.</p>
        </div>

        <div className="field">
          <label className="key" htmlFor="deadline">Срок</label>
          <input id="deadline" name="deadline" type="date"
                 defaultValue={draft?.deadline ?? ''} />
        </div>

        <div className="field">
          <label className="key" htmlFor="requirements_text">Требования словами</label>
          <textarea id="requirements_text" name="requirements_text" rows={4}
                    defaultValue={draft?.requirements_text ?? ''}
                    placeholder="Не первый и не последний этаж, своя парковка" />
        </div>
      </section>

      {/* СОСТОЯНИЕ — своим разделом и только в правке: при заведении
          потребность всегда новая, и выбор из пяти там лишний. */}
      {mode === 'edit' ? (
        <section className="form-sec" data-sec="state">
          <h3>Состояние</h3>
          <p className="key sec-hint">
            То же, что на полосе этапов в карточке.
          </p>
          <div className="field">
            <label className="key" htmlFor="status">Статус</label>
            <select id="status" name="status" defaultValue={draft?.status ?? 'new'}>
              {STATUSES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              {draft?.status === 'in_deal' ? (
                <option value="in_deal">в сделке</option>
              ) : null}
            </select>
            <p className="key">
              «В сделке» ставится созданием сделки из подбора, вручную — нет.
            </p>
          </div>
          <div className="field">
            <label className="key" htmlFor="closed_reason">Причина</label>
            <input id="closed_reason" name="closed_reason" type="text"
                   defaultValue={draft?.closed_reason ?? ''}
                   placeholder="Дорого" />
            <p className="key">
              Для проигранной. «Дорого» и «сняли в другом месте» — разные разговоры.
            </p>
          </div>
        </section>
      ) : null}

      </div>

      {/* ПОЛОСА КНОПОК ВНЕ СЕТКИ. Внутри неё липкость не работает так, как
          ждёшь: ячейка сетки держит полосу у своего края, и кнопка
          «Сохранить» вставала посреди формы поверх соседнего раздела. */}
      <div className="form-bar">
        <button type="submit" disabled={pending}>
          {pending ? 'Сохраняем…' : mode === 'create' ? 'Создать потребность' : 'Сохранить'}
        </button>
        <Link className="btn ghostlink"
              href={draft?.id ? `/cabinet/requirements/${draft.id}` : '/cabinet/requirements'}>
          отмена
        </Link>
        {state.error ? <p className="error">{state.error}</p> : null}
      </div>
    </form>
  );
}
