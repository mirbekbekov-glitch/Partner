'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import { ObjectPick } from './ObjectPick';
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

  const [state, formAction, pending] = useActionState<FormResult, FormData>(
    async (_prev, fd) => action(fd),
    { error: null },
  );

  return (
    <form action={formAction} className="stack">
      {draft?.id ? <input type="hidden" name="id" value={draft.id} /> : null}

      <div className="field">
        <label className="key" htmlFor="deal_type">Что нужно</label>
        <select id="deal_type" name="deal_type" required defaultValue={draft?.deal_type ?? 'sale'}>
          <option value="sale">купить</option>
          <option value="rent">снять</option>
        </select>
      </div>

      {mode === 'create' ? (
        <>
          <h2>Клиент</h2>
          <p className="key">
            Телефон виден вам, участникам активной сделки и администратору.
          </p>
          <div className="grid2">
            <div className="field">
              <label className="key" htmlFor="client_name">Имя</label>
              <input id="client_name" name="client_name" type="text" required
                     placeholder="Жумаев Азамат" />
            </div>
            <div className="field">
              <label className="key" htmlFor="client_phone">Телефон</label>
              <input id="client_phone" name="client_phone" type="tel"
                     placeholder="+996 700 00 00 00" />
            </div>
          </div>
          <p className="key">
            Если клиент уже есть в базе — не заводите второго: один человек, одна запись.
            Заведите ему вторую потребность с его карточки.
          </p>
        </>
      ) : null}

      <h2>Условия</h2>

      {/* Галочками, а не выпадающим списком: клиент редко ищет ровно один
          тип. «Дом или таунхаус» — один запрос, и выбор из одного
          заставил бы агента завести вторую потребность тому же человеку. */}
      {/* Объявление идёт перед типом: разговор начинается с «звоню по
          вашему объявлению», и записывается это первым. */}
      <ObjectPick value={draft?.source_object_id}
                  label={draft?.source_object_label} />

      <fieldset className="field">
        <legend className="key">Тип недвижимости</legend>
        <div className="checks">
          {KINDS.map(([code, label]) => (
            <label key={code} className="check">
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
        <p className="key">
          Ничего не отмечено — подойдёт любой тип.
        </p>
      </fieldset>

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
        <>
          <div className="field">
            <label className="key" htmlFor="activity">Вид деятельности</label>
            <input id="activity" name="activity" type="text"
                   defaultValue={draft?.activity ?? ''}
                   placeholder="Цветочный магазин" />
            <p className="key">
              Словами клиента. По ним помещение потом и находят.
            </p>
          </div>

          <fieldset className="field">
            <legend className="key">Вид помещения</legend>
            <div className="checks">
              {COMMERCIAL_KINDS.map(([code, label]) => (
                <label key={code} className="check">
                  <input type="checkbox" name="subkinds" value={code}
                         defaultChecked={(draft?.subkinds ?? []).includes(code)} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <p className="key">
              Отмечайте всё, что подойдёт: объект ищется по этим видам.
            </p>
          </fieldset>

          <fieldset className="field">
            <legend className="key">Требования к помещению</legend>
            <div className="checks">
              {NEEDS.map(([code, label]) => (
                <label key={code} className="check">
                  <input type="checkbox" name="needs" value={code}
                         defaultChecked={(draft?.needs ?? []).includes(code)} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <p className="key">
              Из-за этого чаще всего отказываются, уже приехав смотреть.
            </p>
          </fieldset>
        </>
      ) : null}

      <div className="grid2">
        <div className="field s1">
          <label className="key" htmlFor="budget_min">Бюджет от</label>
          <input id="budget_min" name="budget_min" type="text" inputMode="decimal"
                 defaultValue={draft?.budget_min ?? ''} />
        </div>
        <div className="field s1">
          <label className="key" htmlFor="budget_max">Бюджет до</label>
          <input id="budget_max" name="budget_max" type="text" inputMode="decimal"
                 defaultValue={draft?.budget_max ?? ''} />
        </div>
        {/* Валюта рядом с бюджетом, а не в общих настройках: она
            относится к этим двум числам и ни к чему больше. Цена
            объекта живёт со своей валютой, подбор сводит обе курсом. */}
        <div className="field s1">
          <label className="key" htmlFor="budget_currency">Валюта</label>
          <select id="budget_currency" name="budget_currency"
                  defaultValue={draft?.budget_currency ?? 'USD'}>
            <option value="USD">доллары</option>
            <option value="KGS">сомы</option>
          </select>
        </div>
        <div className="field">
          <label className="key" htmlFor="zones">Зоны</label>
          <input id="zones" name="zones" type="text"
                 defaultValue={(draft?.zones ?? []).join(', ')} placeholder="Центр, Юг" />
          <p className="key">Через запятую.</p>
        </div>
        <div className="field s1">
          <label className="key" htmlFor="rooms">Комнат</label>
          <input id="rooms" name="rooms" type="text"
                 defaultValue={(draft?.rooms ?? []).join(', ')} placeholder="2, 3" />
          <p className="key">Через запятую.</p>
        </div>
        <div className="field s1">
          <label className="key" htmlFor="area_min">Площадь от, м²</label>
          <input id="area_min" name="area_min" type="text" inputMode="decimal"
                 defaultValue={draft?.area_min ?? ''} placeholder="60" />
        </div>
        <div className="field s1">
          <label className="key" htmlFor="area_max">Площадь до, м²</label>
          <input id="area_max" name="area_max" type="text" inputMode="decimal"
                 defaultValue={draft?.area_max ?? ''} placeholder="90" />
        </div>
        <div className="field s1">
          <label className="key" htmlFor="purpose">Для чего</label>
          <select id="purpose" name="purpose" defaultValue={draft?.purpose ?? ''}>
            <option value="">не указано</option>
            {PURPOSES.map((p) => (
              <option key={p} value={p}>{PURPOSE_LABEL[p]}</option>
            ))}
          </select>
          <p className="key">Под сдачу и для себя подбирают разное.</p>
        </div>
        <div className="field s1">
          <label className="key" htmlFor="deadline">Срок</label>
          <input id="deadline" name="deadline" type="date" defaultValue={draft?.deadline ?? ''} />
        </div>
        {mode === 'edit' ? (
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
        ) : null}
      </div>

      <div className="field">
        <label className="key" htmlFor="requirements_text">Требования</label>
        <textarea id="requirements_text" name="requirements_text" rows={3}
                  defaultValue={draft?.requirements_text ?? ''}
                  placeholder="Не первый и не последний этаж, своя парковка" />
      </div>

      {mode === 'edit' ? (
        <div className="field">
          <label className="key" htmlFor="closed_reason">Причина закрытия или отвала</label>
          <input id="closed_reason" name="closed_reason" type="text"
                 defaultValue={draft?.closed_reason ?? ''} />
        </div>
      ) : null}

      <div className="actions">
        <button type="submit" disabled={pending}>
          {pending ? 'Сохраняем…' : mode === 'create' ? 'Создать потребность' : 'Сохранить'}
        </button>
        <Link className="btn ghostlink"
              href={draft?.id ? `/cabinet/requirements/${draft.id}` : '/cabinet/requirements'}>
          отмена
        </Link>
      </div>

      {state.error ? <p className="error">{state.error}</p> : null}
    </form>
  );
}
