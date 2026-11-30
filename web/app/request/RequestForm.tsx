"use client";

import { useActionState } from "react";
import type { RequestStrings } from "@/lib/i18n";
import { submitRequest, type RequestError } from "./actions";

/** Порядок типов жилья один на все языки; названия берутся из словаря. */
const KINDS = ["flat", "room", "house", "townhouse", "land", "commercial", "garage"];

/**
 * Форма «что вы ищете».
 *
 * Обязателен только телефон. Остальное — подсказки агенту: чем меньше
 * обязательных полей, тем больше заявок доходит, а недостающее агент
 * спросит в первом же разговоре.
 *
 * useActionState, а не обработчик onSubmit: так форма уходит на сервер
 * методом POST и без JavaScript. Это не теория — на старом сайте форма без
 * скриптов отправлялась обычным GET, и телефон человека оказывался в адресной
 * строке, в истории браузера и в журналах сервера.
 *
 * Строки приходят пропсом, а не импортом словаря: это клиентский компонент,
 * и импорт утянул бы в бандл все четыре языка на каждого посетителя.
 */
export function RequestForm({
  zones,
  s,
}: {
  zones: string[];
  s: RequestStrings;
}) {
  const [result, action, pending] = useActionState(submitRequest, null);

  const ERRORS: Record<RequestError, string> = {
    phone: s.reqErrPhone,
    many: s.reqErrMany,
    generic: s.reqErrGeneric,
  };

  if (result?.ok) {
    return (
      <div className="sent-plate">
        <strong>{s.reqSent}</strong>
        <p>{s.reqSentNote}</p>
      </div>
    );
  }

  return (
    <form className="reqform" action={action}>
      {/* Приманка для ботов: скрыта стилями, недоступна с клавиатуры и
          спрятана от экранного диктора. Человек её не видит и не заполнит. */}
      <div className="honeypot" aria-hidden="true">
        <label htmlFor="rq-website">{s.honeypotLabel}</label>
        <input id="rq-website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      <fieldset className="seg">
        <legend>{s.reqDeal}</legend>
        <label><input type="radio" name="deal" value="sale" defaultChecked />{s.reqBuy}</label>
        <label><input type="radio" name="deal" value="rent" />{s.reqRent}</label>
      </fieldset>

      <div className="reqgrid">
        <div className="cell">
          <label htmlFor="rq-type">{s.reqType}</label>
          <select id="rq-type" name="housing_type" defaultValue="">
            <option value="">{s.anyKind}</option>
            {KINDS.map((k) => (
              <option key={k} value={k}>{s.kinds[k] ?? k}</option>
            ))}
          </select>
        </div>

        <div className="cell">
          <label htmlFor="rq-rooms">{s.reqRooms}</label>
          <select id="rq-rooms" name="rooms" defaultValue="">
            <option value="">{s.anyRooms}</option>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>

        <div className="cell">
          <label htmlFor="rq-zone">{s.reqDistrict}</label>
          {/* Список-подсказка, а не выбор из справочника: район в базе —
              свободный текст, и навязывать закрытый список значит потерять
              заявки на районы, которых в нём не оказалось. */}
          <input id="rq-zone" name="zone" list="zones" autoComplete="off"
                 placeholder={s.reqDistrictAny} />
          <datalist id="zones">
            {zones.map((z) => <option key={z} value={z} />)}
          </datalist>
        </div>

        <div className="cell">
          <label htmlFor="rq-budget">{s.reqBudget}</label>
          <div className="money-pair">
            <input id="rq-budget" name="budget" type="number" min={0} step={1000}
                   inputMode="numeric" placeholder="120 000" />
            <select name="budget_currency" defaultValue="USD" aria-label={s.reqBudget}>
              <option value="USD">$</option>
              <option value="KGS">{s.currencySom}</option>
            </select>
          </div>
        </div>
      </div>

      <div className="cell">
        <label htmlFor="rq-wishes">{s.reqWishes}</label>
        <textarea id="rq-wishes" name="wishes" rows={3} maxLength={2000}
                  placeholder={s.reqWishesHint} />
      </div>

      <div className="reqgrid">
        <div className="cell">
          <label htmlFor="rq-name">{s.yourName}</label>
          <input id="rq-name" name="name" type="text" maxLength={120}
                 autoComplete="name" placeholder={s.namePlaceholder} />
        </div>
        <div className="cell">
          <label htmlFor="rq-phone">{s.phone} *</label>
          <input id="rq-phone" name="phone" type="tel" required
                 autoComplete="tel" placeholder={s.phonePlaceholder} />
        </div>
      </div>

      <label className="consent">
        <input type="checkbox" name="consent" defaultChecked />
        <span>
          {s.reqConsent}
          <small>{s.reqConsentHint}</small>
        </span>
      </label>

      <button className="go" type="submit" disabled={pending}>
        {pending ? s.reqSending : s.reqSend}
      </button>

      {result && !result.ok && result.error ? (
        <p className="error">{ERRORS[result.error]}</p>
      ) : null}
    </form>
  );
}
