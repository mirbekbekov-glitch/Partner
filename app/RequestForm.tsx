'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { submitRequest, type RequestError } from './request-actions';
import { useToast } from './Toaster';
import { t, type Lang } from '@/lib/i18n';
import { SPACE_TYPES, TERM_PRESETS } from '@/lib/space-types';
import { publicMoney } from '@/lib/catalog-params';
import { ZonePick } from './ZonePick';
import { TELEGRAM_GROUP } from '@/lib/agency';

/** Сторона заявки: человек ищет жильё или отдаёт своё. */
export type RequestSide = 'find' | 'own';

/**
 * Форма заявки — одна на обе стороны рынка.
 *
 * Обязателен только телефон. Остальное — подсказки агенту: чем меньше
 * обязательных полей, тем больше заявок доходит, а недостающее агент
 * спросит в первом же разговоре.
 *
 * Сторон две, потому что их две и в жизни: человек либо ищет жильё, либо
 * отдаёт своё. До сих пор на сайте была только первая, и собственнику
 * нажать было нечего — он звонил или уходил. Отдельной страницей их
 * разводить незачем: поля почти те же, меняются три подписи и адрес,
 * а две страницы пришлось бы держать в согласии руками.
 *
 * Переключатель — radio, а не две ссылки: выбор виден целиком, и человек,
 * нажавший не туда, возвращается не кнопкой «назад», а тем же движением.
 * Без JavaScript остаётся та сторона, с которой страница открылась.
 *
 * Согласие на показ телефона — отдельная галочка, а не мелкий текст под
 * кнопкой. Без неё агент увидит только параметры: решение принимает
 * человек, и он должен видеть, что именно решает.
 */
export function RequestForm({
  lang, cities, districtsByCity, side: initial = 'find', source = null,
}: {
  lang: Lang;
  /** Города по областям: область — это группа в списке, не отдельное поле. */
  cities: Array<{ region: string; cities: string[] }>;
  /** Районы каждого города. У города без районов поле не появляется. */
  districtsByCity: Record<string, string[]>;
  /** С какой стороны страница открылась: ссылка в шапке ведёт на «own». */
  side?: RequestSide;
  /** Откуда пришёл человек: метка из адреса, например `th-k3x9qa`. */
  source?: string | null;
}) {
  const d = t(lang);
  const [side, setSide] = useState<RequestSide>(initial);
  const [space, setSpace] = useState('');
  // Бишкек по умолчанию: площадка работает по нему, и выбор района виден
  // сразу, без лишнего шага у подавляющего большинства заявок.
  const [city, setCity] = useState('Бишкек');
  const [district, setDistrict] = useState('');

  // Поля формы — в состоянии, а не в DOM.
  //
  // React 19 сбрасывает <form action={…}> ПОСЛЕ действия, чем бы оно ни
  // кончилось. На отказе по бюджету это стирало всё: телефон, имя,
  // пожелания, комнаты, тип жилья, галочку WhatsApp. Кнопка «подставить
  // сумму» ставила её в пустую форму, и человеку надо было вводить
  // заново — то есть проверка бюджета не начинала разговор о цене, а
  // теряла заявку.
  //
  // Без JavaScript это по-прежнему обычные поля: value уходит в разметку
  // начальным значением, и браузер даёт их править.
  const [v, setV] = useState({
    rooms: '', floor_pref: '', budget: '', currency: 'USD', address: '',
    wishes: '', name: '', phone: '', whatsapp: false, consent: true,
  });
  const set = <K extends keyof typeof v>(k: K, value: (typeof v)[K]) =>
    setV((prev) => ({ ...prev, [k]: value }));
  const [term, setTerm] = useState<{ min: string; max: string }>({ min: '', max: '' });
  const [rent, setRent] = useState(false);
  // Что отдаёт собственник. Как и «снять/купить», в состоянии: на
  // defaultChecked сброс формы вернул бы «продать», и заявка на сдачу
  // ушла бы продажей.
  const [offer, setOffer] = useState<'sale' | 'rent'>('sale');

  // Комнаты и срок спрашиваются не всегда: у склада комнат не считают, а
  // у покупки нет срока. Прятать лишнее важнее, чем показать всё: длинная
  // форма с неуместными полями читается как невнимательная.
  const housingChosen = space === '' || SPACE_TYPES.some(
    (t) => t.code === space && t.group === 'housing',
  );
  const own = side === 'own';

  // Подселение — не третья сделка, а пара «аренда + комната», ровно как
  // вкладка в каталоге. Своего поля у него нет и быть не должно: вид
  // жилья для этого уже есть, и второй признак того же рядом однажды
  // разошёлся бы с первым.
  //
  // Состояние ВЫВОДИТСЯ, а не хранится. Поэтому смена типа на «Квартира»
  // сама снимает отметку с подселения, и противоречия «подселение, но
  // квартира» не бывает в принципе.
  const shared = space === 'room' && (own ? offer === 'rent' : rent);

  // Уход с подселения снимает и тип — иначе «снять» после него осталось
  // бы заявкой на комнату. То же решение, что у вкладок каталога.
  const unshare = () => { if (space === 'room') setSpace(''); };
  const zones = districtsByCity[city] ?? [];
  // useActionState, а не обработчик onSubmit: так форма уходит на сервер
  // POST-ом и без JavaScript. С ним — без перезагрузки страницы.
  const [result, action, pending] = useActionState(submitRequest, null);

  // Тост поверх плашки — та же причина, что и в LeadForm: форма длинная,
  // плашка встаёт на её место, а тост виден всегда и одинаково. Без
  // JavaScript остаётся плашка.
  const { showToast } = useToast();
  const sent = result?.ok ?? false;
  useEffect(() => {
    if (sent) showToast(d.reqSent, 'success');
  }, [sent, showToast, d.reqSent]);

  // Отказ по бюджету СТОИТ НИЖЕ кнопки, то есть на телефоне за краем
  // экрана: человек жмёт «отправить», ничего видимого не происходит, и
  // он жмёт ещё раз. Поэтому к отказу прокручивает, а не надеется, что
  // заметят. Фокус — туда же: иначе чтение с экрана останется на кнопке
  // и о причине не скажет.
  //
  // Зависимость от result, а не от его разобранного кода: каждая отправка
  // даёт новый объект, и повторный отказ с тем же кодом снова прокрутит.
  const lowBudget = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (result && !result.ok && result.code === 'LOW_BUDGET') {
      lowBudget.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      lowBudget.current?.focus({ preventScroll: true });
    }
  }, [result]);

  // Счётчик отправок — чтобы пересобрать списки и галочки после сброса.
  //
  // Сброс формы в React 19 чистит DOM, а управляемому полю React пишет в
  // DOM только когда ЗНАЧЕНИЕ изменилось между отрисовками. У полей,
  // которых человек не трогал, оно то же — и React оставляет вычищенный
  // DOM. Текстовым полям он состояние возвращает, спискам и галочкам нет:
  // проверено на боевом, после отказа квартира, комнаты и WhatsApp
  // обнулялись, а телефон и пожелания оставались.
  //
  // Новый key пересобирает узел, и значение проставляется заново. Только
  // этим полям: остальные и так целы, а лишняя пересборка стоила бы
  // потерянного курсора.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { if (result) setAttempt((n) => n + 1); }, [result]);

  if (result?.ok) {
    return (
      <div className="sent-plate">
        <strong>{d.reqSent}</strong>
        <p>{own ? d.reqOwnSentNote : d.reqSentNote}</p>
        {/* Зов в группу стоит ЗДЕСЬ, а не только в подвале: человек
            только что оставил заявку и ждёт — это единственная минута,
            когда подписка ему очевидно полезна, а не навязана.

            Своя строка, а не та же, что в подвале: там над ней стоит
            заголовок «Телеграм-группа», и «туда» есть на что указать. Без
            заголовка та же фраза читалась бы продолжением предыдущей — о
            том, куда звонит агент. */}
        <div className="tg-join">
          <p>{d.tgGroupInvite}</p>
          <a href={TELEGRAM_GROUP.url} target="_blank" rel="noopener noreferrer">
            {d.tgGroupJoin}
          </a>
        </div>
      </div>
    );
  }

  const error = result && !result.ok ? result.code : null;

  return (
    <form className="reqform" action={action}>
      {/* Откуда пришёл человек. Скрытое поле, а не чтение адреса на
          сервере: форма отправляется и без JavaScript, и метка должна
          доехать в обоих случаях. Значение уже проверено страницей. */}
      {source ? <input type="hidden" name="source" value={source} /> : null}

      <div className="honeypot" aria-hidden="true">
        <label htmlFor="rq-website">{d.honeypotLabel}</label>
        <input id="rq-website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      {/* Сторона. Поле не уходит на сервер: сторону там определяет
          offer_deal — одно поле вместо двух, которые пришлось бы держать
          в согласии. */}
      <fieldset className="seg seg-side">
        <legend>{d.reqSideLegend}</legend>
        <label>
          <input type="radio" name="side" value="find" checked={!own}
                 onChange={() => setSide('find')} />
          {d.reqSideFind}
        </label>
        <label>
          <input type="radio" name="side" value="own" checked={own}
                 onChange={() => setSide('own')} />
          {d.reqSideOwn}
        </label>
      </fieldset>

      {/* Направление сделки. У ищущего это «купить или снять», у
          собственника — «продать или сдать», и уходят они в разные поля:
          заявка на поиск и заявка с объектом — разная работа агента. */}
      {own ? (
        <fieldset className="seg" key="own">
          <legend>{d.reqOwnDeal}</legend>
          <label>
            <input type="radio" name="offer_deal" value="sale"
                   checked={offer === 'sale' && !shared}
                   onChange={() => { setOffer('sale'); unshare(); }} />
            {d.reqSell}
          </label>
          <label>
            <input type="radio" name="offer_deal" value="rent"
                   checked={offer === 'rent' && !shared}
                   onChange={() => { setOffer('rent'); unshare(); }} />
            {d.reqLet}
          </label>
          <label>
            <input type="radio" name="offer_deal" value="rent" checked={shared}
                   onChange={() => { setOffer('rent'); setSpace('room'); }} />
            {d.tabShared}
          </label>
        </fieldset>
      ) : (
        <fieldset className="seg" key="find">
          <legend>{d.reqDeal}</legend>
          <label>
            <input type="radio" name="deal" value="buy" checked={!rent && !shared}
                   onChange={() => { setRent(false); unshare(); }} />{d.reqBuy}
          </label>
          <label>
            <input type="radio" name="deal" value="rent" checked={rent && !shared}
                   onChange={() => { setRent(true); unshare(); }} />{d.reqRent}
          </label>
          <label>
            <input type="radio" name="deal" value="rent" checked={shared}
                   onChange={() => { setRent(true); setSpace('room'); }} />
            {d.tabShared}
          </label>
        </fieldset>
      )}

      <div className="reqgrid">
        <div className="cell">
          {/* Сгруппированный список, а не плоский. Человек сначала
              понимает, что ему нужно — жильё, коммерция или место за
              столом, — и только потом уточняет. Плоский список из
              тринадцати пунктов заставляет прочесть все тринадцать.

              И это же первое, что видит заявитель: по составу списка
              сразу понятно, что площадка знает про кабинеты, склады и
              коворкинг, а не только про квартиры. */}
          <label htmlFor="rq-type">{d.reqType}</label>
          <select id="rq-type" name="space_type" key={`t${attempt}`} value={space}
                  onChange={(e) => setSpace(e.target.value)}>
            <option value="">{d.anyKind}</option>
            {(['housing', 'commercial', 'workplace'] as const).map((group) => (
              <optgroup key={group} label={d.spaceGroups[group]}>
                {SPACE_TYPES.filter((t) => t.group === group).map((t) => (
                  <option key={t.code} value={t.code}>{d.spaceTypes[t.code]}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        {/* Комнаты спрашиваются только у жилья: у склада и рабочего
            места их не считают. */}
        <div className="cell" hidden={!housingChosen}>
          <label htmlFor="rq-rooms">{d.reqRooms}</label>
          <select id="rq-rooms" name="rooms" key={`r${attempt}`} value={v.rooms}
                  onChange={(e) => set('rooms', e.target.value)}>
            <option value="">{d.anyRooms}</option>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
        {/* Этаж — ПОЖЕЛАНИЕ, а не номер: человек ищет жильё, а не называет
            адрес. «Не первый и не последний» — ровно то, что он скажет
            агенту по телефону, и спросить это дешевле, чем выяснять потом.

            Спрашивается только у жилья и только у ищущего: у склада
            этажи не выбирают, а собственник называет этаж своего объекта
            в объявлении, а не в заявке. */}
        <div className="cell" hidden={!housingChosen || own}>
          <label htmlFor="rq-floor">{d.reqFloor}</label>
          <select id="rq-floor" name="floor_pref" key={`f${attempt}`}
                  value={v.floor_pref}
                  onChange={(e) => set('floor_pref', e.target.value)}>
            <option value="">{d.floorAny}</option>
            <option value="not_first">{d.floorNotFirst}</option>
            <option value="not_last">{d.floorNotLast}</option>
            <option value="not_first_last">{d.floorNotFirstLast}</option>
          </select>
        </div>
        {/* Срок аренды. Только у аренды: у покупки срока нет.
            «Сниму квартиру» значит разное — посуточно на выходные, на три
            месяца под командировку, на год с семьёй. Это три разных
            объекта и три разные цены, и спросить дешевле, чем выяснять
            звонком.

            Пресеты заполняют те же два поля в днях, а не живут отдельно:
            два источника правды разошлись бы при первой же правке. */}
        {!own && rent ? (
          <div className="cell cell-wide">
            <label htmlFor="rq-term-min">{d.reqTerm}</label>
            <div className="term-presets">
              {TERM_PRESETS.map((p) => (
                <button
                  key={p.code}
                  type="button"
                  className="chip"
                  onClick={() => setTerm({
                    min: String(p.min),
                    max: p.max === null ? '' : String(p.max),
                  })}
                >
                  {d.termPresets[p.code]}
                </button>
              ))}
            </div>
            <div className="term-range">
              <span className="key">{d.reqTermFrom}</span>
              <input id="rq-term-min" name="term_days_min" type="number"
                     min={1} max={3650} inputMode="numeric"
                     value={term.min}
                     onChange={(e) => setTerm((v) => ({ ...v, min: e.target.value }))} />
              <span className="key">{d.reqTermTo}</span>
              <input name="term_days_max" type="number" min={1} max={3650}
                     inputMode="numeric"
                     value={term.max}
                     onChange={(e) => setTerm((v) => ({ ...v, max: e.target.value }))} />
              <span className="key">{d.reqTermDays}</span>
            </div>
            <p className="key">{d.reqTermHint}</p>
          </div>
        ) : null}

        {/* Город списком с группировкой по областям, а не двумя полями
            «область» и «город»: областей семь, городов три десятка, и
            отдельное поле области стоило бы лишнего шага там, где почти
            всегда Бишкек. Тот же приём, что у типа жилья выше. */}
        <div className="cell">
          <label htmlFor="rq-city">{d.reqCity}</label>
          <select id="rq-city" name="city" value={city}
                  onChange={(e) => { setCity(e.target.value); setDistrict(''); }}>
            {cities.map((g) => (
              <optgroup key={g.region} label={g.region}>
                {g.cities.map((c) => <option key={c} value={c}>{c}</option>)}
              </optgroup>
            ))}
          </select>
        </div>

        {/* Выбор из справочника, а не свободный текст: на прежнем сайте
            свободное поле дало 271 написание на 280 заявок, и отфильтровать
            по такому полю нельзя. Тот же список и тот же способ выбора, что
            в каталоге, — район из заявки совпадает с районом объявления.

            Свой вариант остаётся: он набирается в поиске списка и уходит в
            district_other, не засоряя справочник. Человек в новом доме, до
            которого справочник не дошёл, не теряется.

            У города без районов поля нет вовсе: пустой список — обещание
            выбора, которого не существует. Район такого города человек
            напишет в пожеланиях. */}
        {zones.length > 0 ? (
          <ZonePick
            name="district"
            label={d.reqDistrict}
            value={district}
            options={zones.map((z) => ({ zone: z, n: 0 }))}
            onPick={setDistrict}
            anyLabel={d.reqDistrictAny}
            searchHint={d.zoneSearch}
            emptyHint={d.zoneNone}
            customLabel={d.reqDistrictOwn}
          />
        ) : null}
        <div className="cell">
          {/* Бюджет у ищущего — потолок, у собственника — цена, которую он
              хочет. Поле одно: это сумма, вокруг которой пойдёт разговор. */}
          <label htmlFor="rq-budget">{own ? d.reqPrice : d.reqBudget}</label>
          <div className="pair">
            <input id="rq-budget" name="budget" type="number" min={0} step={1000}
                   inputMode="numeric" placeholder={d.priceHint}
                   value={v.budget}
                   onChange={(e) => set('budget', e.target.value)} />
            <select name="budget_currency" key={`m${attempt}`} value={v.currency}
                    onChange={(e) => set('currency', e.target.value)}
                    aria-label={own ? d.reqPrice : d.reqBudget}>
              <option value="USD">$</option>
              <option value="KGS">сом</option>
            </select>
          </div>
        </div>
      </div>

      {/* Адрес есть только у того, кто объект отдаёт: ищут район, а не
          дом. Поле необязательное — агент уточнит по телефону, а требовать
          адрес до первого разговора значит терять половину звонков. */}
      {own ? (
        <div className="cell">
          <label htmlFor="rq-address">{d.reqAddress}</label>
          <input id="rq-address" name="address" type="text" maxLength={200}
                 autoComplete="off" placeholder={d.reqAddressHint}
                 value={v.address}
                 onChange={(e) => set('address', e.target.value)} />
        </div>
      ) : null}

      <div className="cell">
        <label htmlFor="rq-wishes">{own ? d.reqOwnWishes : d.reqWishes}</label>
        <textarea id="rq-wishes" name="wishes" rows={3} maxLength={2000}
                  placeholder={own ? d.reqOwnWishesHint : d.reqWishesHint}
                  value={v.wishes}
                  onChange={(e) => set('wishes', e.target.value)} />
      </div>

      <div className="reqgrid">
        <div className="cell">
          <label htmlFor="rq-name">{d.yourName}</label>
          <input id="rq-name" name="name" type="text" maxLength={120}
                 autoComplete="name" placeholder={d.namePlaceholder}
                 value={v.name}
                 onChange={(e) => set('name', e.target.value)} />
        </div>
        <div className="cell">
          <label htmlFor="rq-phone">{d.phone} *</label>
          <input id="rq-phone" name="phone" type="tel" required
                 autoComplete="tel" placeholder={d.phonePlaceholder}
                 value={v.phone}
                 onChange={(e) => set('phone', e.target.value)} />
        </div>
      </div>

      <label className="consent">
        <input type="checkbox" name="whatsapp" key={`w${attempt}`} checked={v.whatsapp}
               onChange={(e) => set('whatsapp', e.target.checked)} />
        <span>{d.reqWhatsapp}</span>
      </label>

      <label className="consent">
        <input type="checkbox" name="consent" key={`c${attempt}`} checked={v.consent}
               onChange={(e) => set('consent', e.target.checked)} />
        <span>
          {d.reqConsent}
          <small>{d.reqConsentHint}</small>
        </span>
      </label>

      <button className="go" type="submit" disabled={pending}>
        {pending ? d.reqSending : d.reqSend}
      </button>

      {/* Бюджет ниже рынка — не «проверьте поля», а разговор по существу:
          сколько стоит искомое, на скольки объявлениях это видно, и
          кнопка, которая подставит порог. Человек не должен считать сам и
          не должен гадать, насколько он промахнулся. */}
      {error === 'LOW_BUDGET' && result?.floor ? (
        <div className="low-budget" ref={lowBudget} tabIndex={-1}
             role="alert" aria-live="assertive">
          {/* Заголовок называет ИСХОД, а не только рынок: прежде блок
              объяснял цены, но не говорил, что заявка не ушла, — человек
              жал «отправить» и не понимал, случилось ли что-нибудь. */}
          <strong>{d.reqLowBudgetHead(
            publicMoney(lang, result.floor.amount, result.floor.currency),
          )}</strong>
          <p>{d.reqLowBudget(
            publicMoney(lang, result.floor.amount, result.floor.currency),
            result.floor.basedOn,
          )}</p>
          <button
            type="button"
            className="fix-budget"
            onClick={() => {
              if (!result.floor) return;
              // Через состояние, а не записью в DOM: поле управляемое, и
              // запись мимо состояния React затёр бы на первом же вводе.
              set('budget', String(result.floor.amount));
              set('currency', result.floor.currency);
              const field = document.getElementById('rq-budget');
              field?.focus();
              field?.scrollIntoView({ block: 'center', behavior: 'smooth' });
            }}
          >
            {d.reqUseFloor}
          </button>
        </div>
      ) : error ? (
        <p className="error">{errorText(d, error)}</p>
      ) : null}
    </form>
  );
}

function errorText(d: ReturnType<typeof t>, code: RequestError): string {
  if (code === 'BAD_PHONE') return d.reqErrPhone;
  if (code === 'BAD_INPUT') return d.reqErrInput;
  if (code === 'TOO_MANY') return d.reqErrMany;
  return d.reqErrGeneric;
}
