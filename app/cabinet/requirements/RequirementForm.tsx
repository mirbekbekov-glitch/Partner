'use client';

import Link from 'next/link';
import { startTransition, useActionState, useState } from 'react';
import { ObjectPick } from './ObjectPick';
import { RoomChips, ZoneChips } from './ZoneChips';
import { isStubName } from '@/lib/call-name';
import type { FormResult } from './form-actions';
import type { KnownClient } from '@/lib/db/contacts';
import {
  COMMERCIAL_KINDS, KIND_LABEL, NEEDS, PURPOSE_LABEL, PURPOSES, splitRequirementText,
} from '@/lib/request-labels';
import { phoneText } from '@/lib/contact-links';

/** «50000» → «50 000»: лишний ноль виден глазом. Непонятное не трогаем. */
const spaced = (v: string) => {
  const s = v.replace(/\s/g, '');
  const m = /^(\d+)([.,]\d+)?$/.exec(s);
  return m ? m[1].replace(/\B(?=(\d{3})+$)/g, ' ') + (m[2] ?? '') : v;
};

/* Не число — браузер скажет об этом у самого поля. Раньше «50к»
   сохранялось пустым, и агент об этом не узнавал. */
const NUMBER = { pattern: '[\\d\\s]+([.,]\\d{1,2})?', title: 'Только число, например 50 000' };

/** К полю, которого не хватает: по середине экрана, а не под полосой. */
const goTo = (id: string) => {
  const el = document.getElementById(id);
  (el?.closest('.field') ?? el)?.scrollIntoView({ block: 'center' });
  el?.focus({ preventScroll: true });
};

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
  client: given = null,
}: {
  action: (fd: FormData) => Promise<FormResult>;
  /** Partial: форму открывают и с одним проставленным полем — объектом. */
  draft?: Partial<RequirementDraft>;
  mode: 'create' | 'edit';
  /** Клиент, который уже есть в базе: его не вводят, а показывают. */
  client?: KnownClient | null;
}) {
  const [client, setClient] = useState<KnownClient | null>(given);
  // Коммерческий блок показывается по отметке «коммерческая», поэтому
  // отметки живут в состоянии, а не только в DOM: иначе поля «под что
  // ищет» пришлось бы держать открытыми у того, кто ищет квартиру.
  const [kinds, setKinds] = useState<string[]>(draft?.kinds ?? []);
  const commercial = kinds.includes('commercial');
  const [deal, setDeal] = useState(draft?.deal_type ?? 'sale');
  const [status, setStatus] = useState(draft?.status ?? 'new');
  const [zones, setZones] = useState<string[]>(draft?.zones ?? []);
  const start = (v: number | null | undefined) => (v == null ? '' : spaced(String(v)));
  const [nums, setNums] = useState({
    budget_min: start(draft?.budget_min), budget_max: start(draft?.budget_max),
    area_min: start(draft?.area_min), area_max: start(draft?.area_max),
  });
  const number = (name: keyof typeof nums) => ({
    name,
    type: 'text',
    inputMode: 'decimal' as const,
    ...NUMBER,
    value: nums[name],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setNums((p) => ({ ...p, [name]: e.target.value })),
    onBlur: () => setNums((p) => ({ ...p, [name]: spaced(p[name]) })),
  });

  /* СПРАВКА О ПЕРЕНОСЕ — не слова клиента, и править её незачем: она
     показана строкой под полем. Не тронутый текст уходит ровно тем, каким
     пришёл: по нему заявка сверяется с Битриксом. */
  const whole = draft?.requirements_text ?? '';
  const { wish: firstWish, source } = splitRequirementText(whole);
  const [wish, setWish] = useState(firstWish);
  const words = wish === firstWish ? whole : [wish.trim(), source].filter(Boolean).join('\n\n');

  // Те же четыре условия, что названы в карточке: по ним ищет подбор.
  const needed: [string, string, boolean][] = [
    ['тип', 'kinds', kinds.length > 0],
    ['бюджет', 'budget_min', Boolean(nums.budget_min.trim() || nums.budget_max.trim())],
    ['площадь', 'area_min', Boolean(nums.area_min.trim() || nums.area_max.trim())],
    ['район', 'zones', zones.length > 0],
  ];
  const missing = needed.filter(([, , ok]) => !ok);
  const ended = status === 'lost' || status === 'closed';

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
    /* Отправляем сами: после ответа React сбрасывает форму к начальным
       значениям, и отказ «верхняя граница ниже нижней» стирал всё, что
       агент успел набрать. */
    <form action={formAction} className="req-form" onSubmit={(e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      startTransition(() => formAction(fd));
    }}>
      {draft?.id ? <input type="hidden" name="id" value={draft.id} /> : null}

      <div className="form-wide">
      <div className="req-col">

      {/* КЛИЕНТ ПЕРВЫМ: сперва кто, потом что он ищет.

          В ПРАВКЕ ОН ТОЖЕ ЕСТЬ, и это не удобство. Заявка, пришедшая
          звонком, заводится сама, и клиент у неё называется «Звонок
          +996707070730» — имени в разговоре ещё не прозвучало. Агент
          перезванивает, узнаёт, что это Гульназ, открывает правку — а
          назвать её негде: раздел показывался только при заведении, и
          приходилось идти искать карточку контакта. */}
      {mode === 'create' && client ? (
        <section className="form-sec">
          <h3>Клиент</h3>
          <input type="hidden" name="contact_id" value={client.id} />
          <p className="req-deal">
            {isStubName(client.name) ? 'Без имени' : client.name}
          </p>
          <p className="key">
            {client.phone ? <>{phoneText(client.phone) ?? client.phone}{' · '}</> : null}
            <Link href={`/cabinet/contacts/${client.id}`} target="_blank" rel="noreferrer">
              Карточка клиента ↗
            </Link>
            {' · '}
            <button type="button" className="linklike" onClick={() => setClient(null)}>
              другой клиент
            </button>
          </p>
        </section>
      ) : null}

      {mode === 'create' && !client ? (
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
            Клиент уже есть в базе? Впишите его телефон: форма узнает его и
            предложит записать потребность на него.
          </p>
        </section>
      ) : null}

      {mode === 'edit' ? (
        <section className="form-sec">
          <h3>Клиент</h3>
          <p className="key sec-hint">
            {unnamed
              ? 'Имени пока нет. Впишите — оно встанет во все его заявки.'
              : 'Имя меняется сразу во всех его заявках.'}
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
              {phoneText(draft.client_phone) ?? draft.client_phone}
              {clientHref ? (
                <>
                  {' · '}
                  <Link href={clientHref} target="_blank" rel="noreferrer">
                    Карточка клиента ↗
                  </Link>
                </>
              ) : null}
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="form-sec">
        <h3>Что ищет</h3>

        {/* В ПРАВКЕ — СЛОВОМ. Выбор здесь стоял и раньше, но сервер его не
            принимал: у покупки и аренды разные воронки. Агент переключал,
            сохранял и не узнавал, что ничего не изменилось. */}
        <div className="field">
          <span className="key" id="deal_type">Сделка</span>
          {mode === 'edit' ? (
            <p className="req-deal">{deal === 'sale' ? 'Купить' : 'Снять'}</p>
          ) : (
            <div className="choices" role="radiogroup" aria-labelledby="deal_type">
              {[['sale', 'купить'], ['rent', 'снять']].map(([v, t]) => (
                <label key={v} className="choice">
                  <input type="radio" name="deal_type" value={v}
                         checked={deal === v} onChange={() => setDeal(v)} />
                  <span>{t}</span>
                </label>
              ))}
            </div>
          )}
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
            {KINDS.map(([code, label], i) => (
              <label key={code} className="choice">
                <input type="checkbox" name="kinds" value={code}
                       id={i === 0 ? 'kinds' : undefined}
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
            Можно отметить несколько.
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
      {commercial ? (
        <section className="form-sec">
          <h3>Под какое дело</h3>
          <div className="field">
            <label className="key" htmlFor="activity">Вид деятельности</label>
            <input id="activity" name="activity" type="text"
                   defaultValue={draft?.activity ?? ''}
                   placeholder="Цветочный магазин" />
            <p className="key">Словами клиента: по ним помещение потом находят.</p>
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
              Отметьте всё, что подойдёт.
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
          </fieldset>
        </section>
      ) : null}
      </div>

      <div className="req-col">
      <section className="form-sec">
        <h3>Деньги и место</h3>

        {/* Бюджет одним полем с двумя границами и валютой: слово
            «бюджет» стояло три раза подряд над тремя полями. */}
        <fieldset className="field">
          <legend className="key">{deal === 'rent' ? 'Бюджет в месяц' : 'Бюджет'}</legend>
          <div className="range">
            <input id="budget_min" {...number('budget_min')}
                   aria-label="Бюджет от" placeholder="от" />
            <span className="dash" aria-hidden="true">—</span>
            <input {...number('budget_max')}
                   aria-label="Бюджет до" placeholder="до" />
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
            <input id="area_min" {...number('area_min')}
                   aria-label="Площадь от" placeholder="от" />
            <span className="dash" aria-hidden="true">—</span>
            <input {...number('area_max')}
                   aria-label="Площадь до" placeholder="до" />
          </div>
        </fieldset>

        <ZoneChips value={zones} onChange={setZones} />
        <RoomChips initial={draft?.rooms ?? []} />
      </section>

      <section className="form-sec">
        <h3>Подробности</h3>
        <div className="field">
          <label className="key" htmlFor="purpose">Для чего</label>
          <select id="purpose" name="purpose" defaultValue={draft?.purpose ?? ''}>
            <option value="">не указано</option>
            {PURPOSES.map((p) => (
              <option key={p} value={p}>{PURPOSE_LABEL[p]}</option>
            ))}
          </select>
        </div>

        <div className="field">
          <label className="key" htmlFor="deadline">Срок</label>
          <input id="deadline" name="deadline" type="date"
                 defaultValue={draft?.deadline ?? ''} />
        </div>

        <div className="field">
          <label className="key" htmlFor="requirements_text">Требования словами</label>
          <input type="hidden" name="requirements_text" value={words} />
          <textarea id="requirements_text" rows={4}
                    value={wish} onChange={(e) => setWish(e.target.value)}
                    placeholder="Не первый и не последний этаж, своя парковка" />
          {source ? <p className="key">{source}</p> : null}
        </div>
      </section>

      {/* СОСТОЯНИЕ — своим разделом и только в правке: при заведении
          потребность всегда новая, и выбор из пяти там лишний. */}
      {mode === 'edit' ? (
        <section className="form-sec">
          <h3>Состояние</h3>
          <div className="field">
            <label className="key" htmlFor="status">Статус</label>
            <select id="status" name="status" value={status}
                    onChange={(e) => setStatus(e.target.value)}>
              {STATUSES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              {draft?.status === 'in_deal' ? (
                <option value="in_deal">в сделке</option>
              ) : null}
            </select>
            <p className="key">
              «В сделке» появится само, когда создадите сделку из подбора.
            </p>
          </div>
          {/* Причина нужна законченной. У живой заявки поле спрятано, но
              записанное раньше уходит как было, а не стирается. */}
          {ended ? (
            <div className="field">
              <label className="key" htmlFor="closed_reason">Причина</label>
              <input id="closed_reason" name="closed_reason" type="text"
                     defaultValue={draft?.closed_reason ?? ''}
                     placeholder="Дорого, сняли в другом месте" />
            </div>
          ) : <input type="hidden" name="closed_reason" value={draft?.closed_reason ?? ''} />}
        </section>
      ) : null}
      </div>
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
        {/* Номер занят открытым клиентом — предлагаем записать на него, не
            теряя набранного. Выбрали — отказ больше ни о чём не говорит. */}
        {state.error && !(state.client && client) ? (
          <p className="error">
            {state.error}
            {state.client ? (
              <>
                {'. '}
                <button type="button" className="linklike"
                        onClick={() => setClient(state.client ?? null)}>
                  Записать на этого клиента
                </button>
                {' · '}
                <Link href={`/cabinet/contacts/${state.client.id}`} target="_blank" rel="noreferrer">
                  Карточка ↗
                </Link>
              </>
            ) : null}
          </p>
        ) : null}
        {/* ЧЕГО НЕ ХВАТАЕТ — рядом с «Сохранить» и нажатием ведёт к полю.
            Не запрет: клиент ещё не всё сказал, а сохранить надо сейчас. */}
        <p className="req-need">
          {missing.length === 0 ? 'Для подбора всё заполнено' : (
            <>
              Для подбора не хватает:{' '}
              {missing.map(([label, id], i) => (
                <span key={id}>
                  {i ? ', ' : ''}
                  <button type="button" className="linklike" onClick={() => goTo(id)}>{label}</button>
                </span>
              ))}
            </>
          )}
        </p>
      </div>
    </form>
  );
}
