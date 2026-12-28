'use client';

import Link from 'next/link';
import { startTransition, useActionState, useEffect, useRef, useState, useTransition } from 'react';
import type { FormResult } from './form-actions';
import type { Panorama } from '@/lib/db/panoramas';
import { draftDescription } from './form-actions';
import { FeedNeed } from './FeedNeed';
import { NUMBER, spaced } from '../form-kit';
import { PartnerRate } from './PartnerRate';
import { PhotoUpload } from './PhotoUpload';
import { PanoramaUpload } from './PanoramaUpload';
import { MapPick } from './MapPick';
import { Suggest } from '../../Suggest';
import { COMMERCIAL_KINDS } from '@/lib/request-labels';
import { citiesOf, zonesOf } from '@/lib/geo';
import {
  BUILDING_TYPE, PARKING_TYPE, REGION, ROOM_LOCATION, SERIE,
} from '@/lib/mhouse';
import { OBJECT_TYPES } from '@/lib/space-types';

export type ObjectDraft = {
  id?: string;
  source?: string | null;
  kind: string;
  subkind?: string | null;
  term_days_min?: number | null;
  term_days_max?: number | null;
  deal_type: string;
  address: string;
  city: string;
  zone: string | null;
  rooms: number | null;
  area: number | null;
  floor: number | null;
  floors_total: number | null;
  price: number | null;
  currency: string;
  description: string | null;
  photos: (string | { url?: string })[] | null;
  /** Подписи к снимкам: адрес снимка → текст. */
  photo_captions?: Record<string, string> | null;
  /** Панорамы для виртуального тура. */
  panoramas?: Panorama[];
  /* Поля для выгрузки на площадки. Пусто — объект в фид не уйдёт.
     Обязательны в типе нарочно: ориентир в карточку не читали, проверка
     типов молчала, и каждое сохранение стирало его в базе. */
  latitude: number | null;
  longitude: number | null;
  region: string | null;
  district: string | null;
  micro_district: string | null;
  house_number: string | null;
  landmark: string | null;
  building_type: string | null;
  serie: string | null;
  land_area: number | null;
  rental_term: string | null;
  commercial_type: string | null;
  room_location: string | null;
  parking_type: string | null;
  build_year: number | null;
};

/** Выпадающий список значений площадки: своё значение она не примет. */
function Pick({
  name, label, values, value, hint,
}: {
  name: string;
  label: string;
  values: readonly string[];
  value?: string | null;
  hint?: string;
}) {
  return (
    <div className="field">
      <label className="key" htmlFor={name}>{label}</label>
      <select id={name} name={name} defaultValue={value ?? ''}>
        <option value="">не указано</option>
        {values.map((v) => <option key={v} value={v}>{v}</option>)}
      </select>
      {hint ? <p className="key">{hint}</p> : null}
    </div>
  );
}

/**
 * Точный вид нежилого — наш словарь, а не справочник площадки.
 *
 * Раньше здесь спрашивался «вид коммерции» словами m-house: тринадцать
 * строк вроде «цеха, заводы, фабрики, мастерские». Кабинета и рабочего
 * места в коворкинге в том списке нет, а это настоящий товар — агент
 * заводил их «офисами» и терял обоих клиентов: ищущий кабинет видел
 * офис, ищущий коворкинг не видел ничего.
 *
 * Теперь спрашиваем своё, а значение для площадки выводим из ответа
 * (mhouseCommercial). Один вопрос вместо двух, и словарь один.
 */
// Виды коммерции живут в общем словаре: тот же список выбирает клиент
// в потребности, и разошедшиеся наборы развели бы «ищет склад» с
// «объект склад» (lib/request-labels.ts, COMMERCIAL_KINDS).
const SUBKINDS = COMMERCIAL_KINDS;

/**
 * Срок аренды: вопрос к агенту и диапазон дней за ним.
 *
 * Раньше здесь спрашивался срок словами справочника площадки:
 * «посуточно», «помесячно», «на долгий срок». Отбирать по ним нельзя —
 * это чужой словарь, — а посуточная аренда стала отдельным разделом
 * витрины: так сдают квартиры, хостелы и рабочие места в коворкинге.
 *
 * Поэтому спрашиваем своё, в днях, и из дней выводим слово для площадки.
 * Диапазоном, а не одним числом: «от трёх дней до месяца» — настоящее
 * условие хозяина, а «посуточно» — только его пересказ.
 */
const TERMS: [string, string, number, number | null][] = [
  ['daily',   'посуточно (от 1 дня)',        1,   30],
  ['short',   'на месяц-другой (1–3 мес.)',  30,  90],
  ['months6', 'на полгода (3–6 мес.)',       90,  180],
  ['year',    'на год и дольше',             365, null],
];

/* Целое и измеренное: этаж бывает минус первым, а площадь приезжает с
   любым числом знаков — запретить её значило бы не дать сохранить. */
const WHOLE = { pattern: '-?[\\d\\s]+', title: 'Только целое число' };
const MEASURE = { pattern: '[\\d\\s]+([.,]\\d+)?', title: 'Только число, например 56,5' };

const KINDS: [string, string][] = [
  ['flat', 'квартира'],
  ['room', 'комната'],
  ['house', 'дом'],
  ['townhouse', 'таунхаус'],
  ['land', 'участок'],
  ['commercial', 'коммерческая'],
  ['garage', 'гараж'],
];

/**
 * Какой пресет показать на правке.
 *
 * Дни главные, пресет — подпись к ним. Объект, у которого дни не совпали
 * ни с одним пресетом (их могли проставить иначе), показывается как «не
 * указан» — и это честнее, чем выбрать похожий и молча переписать срок
 * при первом сохранении.
 */
function termCode(min: number | null, max: number | null): string {
  const found = TERMS.find(([, , lo, hi]) => lo === min && hi === max);
  return found ? found[0] : '';
}

export function ObjectForm({
  action,
  draft,
  mode,
  agentPhone,
  owner,
}: {
  action: (fd: FormData) => Promise<FormResult>;
  draft?: ObjectDraft;
  mode: 'create' | 'edit';
  /** Свой номер из профиля: подставляется и сохраняется обратно в профиль. */
  agentPhone: string | null;
  /** Собственник, уже известный к моменту открытия формы: из разбора звонка. */
  owner?: { name: string; phone: string | null } | null;
}) {
  const [state, formAction, pending] = useActionState<FormResult, FormData>(
    async (_prev, fd) => {
      try {
        return await action(fd);
      } catch (e) {
        // Пропал интернет у самого агента: запрос не ушёл или не вернулся.
        // Без перехвата страница падает целиком вместе с заполненным.
        // Всё прочее (в том числе переход после сохранения) — дальше.
        const text = e instanceof Error ? e.message : '';
        if (!/failed to fetch|networkerror|load failed/i.test(text)) throw e;
        return {
          error: 'Нет связи с сайтом, сохранение не подтверждено. Не закрывайте страницу: '
            + 'всё заполненное на месте. Проверьте интернет и нажмите кнопку ещё раз.',
        };
      }
    },
    { error: null },
  );

  // Описание — управляемое поле: черновик приходит с сервера и должен
  // оказаться в том же поле, которое агент тут же правит руками.
  const [description, setDescription] = useState(draft?.description ?? '');
  // Город и район живут в состоянии, потому что связаны: подсказки
  // района берутся от набранного города.
  const [city, setCity] = useState(draft?.city ?? 'Бишкек');
  const [zone, setZone] = useState(draft?.zone ?? '');
  // Вид и сделка живут в состоянии: набор полей площадки у квартиры,
  // участка и паркинга разный, и показывать все сразу значит просить
  // агента заполнять то, чего у его объекта нет.
  const [kind, setKind] = useState(draft?.kind ?? 'flat');
  const [dealType, setDealType] = useState(draft?.deal_type ?? 'sale');
  const [draftError, setDraftError] = useState<string | null>(null);
  const [drafting, startDrafting] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  /** Номер этой формы: один на все нажатия, чтобы повтор не завёл дубль. */
  const submission = useRef<string | null>(null);

  // Форма длинная: сообщение, которого не видно, равно его отсутствию.
  // Следим за всем ответом, а не за текстом: второй такой же отказ
  // подряд тоже должен подвести к себе.
  useEffect(() => {
    if (state.error) errorRef.current?.scrollIntoView({ block: 'center' });
  }, [state]);

  const [price, setPrice] = useState(draft?.price == null ? '' : spaced(String(draft.price)));

  // Берём значения из самой формы, а не из состояния: поля, которые агент
  // только что заполнил, ещё нигде, кроме формы, не записаны, а черновик
  // без площади и этажа выйдет пустословным.
  const draftIt = () => {
    const form = formRef.current;
    if (!form) return;
    setDraftError(null);
    const fd = new FormData(form);
    startDrafting(async () => {
      const r = await draftDescription(fd);
      if (r.text) setDescription(r.text);
      setDraftError(r.error);
    });
  };

  // Снимки в базе лежат списком строк. Старые записи могли хранить объекты
  // с полем url — читаем оба вида, чтобы правка такой карточки не теряла
  // фотографии.
  const photoList = (draft?.photos ?? [])
    .map((p) => (typeof p === 'string' ? p : p?.url ?? ''))
    .filter(Boolean);

    /* СВЯЗЬ своим разделом: телефон спрашивается здесь, а не в
        профиле, куда агент заходит раз в жизнь. Объявление без связи
        бессмысленно — покупатель прочитал карточку и не может ничего
        спросить. Сохраняется он в профиль: номер у агента один, и
        копия в каждой карточке дала бы десять разных номеров одного
        человека.
     Место — в той стопке, что короче: у нового объекта слева, в правке,
     где собственника нет, справа. */
  const contact = (
    <section className="form-sec">
      <h3>Связь</h3>
      <div className="field">
        {/* Звёздочка не пишется рукой: её ставит сама форма любому
            обязательному полю (.field:has(input:required)). Написанная
            ещё и здесь, она удваивалась — «Ваш телефон * *». */}
        <label className="key" htmlFor="agent_phone">Ваш телефон</label>
        <input id="agent_phone" name="agent_phone" type="tel" required
               defaultValue={agentPhone ?? ''} placeholder="+996 700 00 00 00"
               autoComplete="tel" />
        <p className="key">
          По нему позвонит покупатель. WhatsApp и Telegram включаются в профиле.
        </p>
      </div>
    </section>
  );

  return (
    /* Отправляем сами: после ответа React сбрасывает форму к начальным
       значениям, и отказ сервера стирал всё, что агент успел набрать. */
    <form ref={formRef} action={formAction} className="req-form" onSubmit={(e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      if (mode === 'create') {
        submission.current ??= crypto.randomUUID();
        fd.set('submission', submission.current);
      }
      startTransition(() => formAction(fd));
    }}>
      {draft?.id ? <input type="hidden" name="id" value={draft.id} /> : null}

      <div className="form-wide">

      {/* Две стопки, а не сетка рядами: короткий раздел рядом с длинным
          оставлял под собой дыру. Широкое — карта, текст, снимки — ниже. */}
      <div className="req-col">
      <section className="form-sec">
        <h3>Что и почём</h3>

        <div className="field">
          <span className="key" id="deal_type_label">Сделка</span>
          <div className="choices" role="radiogroup" aria-labelledby="deal_type_label">
            {[['sale', 'продажа'], ['rent', 'аренда']].map(([v, t]) => (
              <label key={v} className="choice">
                <input type="radio" name="deal_type" value={v}
                       checked={dealType === v} onChange={() => setDealType(v)} />
                <span>{t}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="field">
          <span className="key" id="kind_label">Тип</span>
          <div className="choices" role="radiogroup" aria-labelledby="kind_label">
            {KINDS.map(([v, t]) => (
              <label key={v} className="choice">
                <input type="radio" name="kind" value={v}
                       checked={kind === v} onChange={() => setKind(v)} />
                <span>{t}</span>
              </label>
            ))}
          </div>
        </div>

      {/* ВИД КОММЕРЦИИ СТОИТ СРАЗУ ПОД ТИПОМ, а не в блоке «Для
          площадок» двумя экранами ниже, где он лежал раньше. Это не
          характеристика объекта вроде серии дома — это ответ на тот же
          вопрос, что и «Тип», только точнее: выбрали «коммерческая» —
          скажите, какая именно. Внизу его искали по десять минут, потому
          что карточка пишет «не хватает вид коммерции», а поле пряталось
          за картой. */}
      {kind === 'commercial' ? (
        <div className="field">
          <label className="key" htmlFor="subkind">Вид коммерции</label>
          <select id="subkind" name="subkind" defaultValue={draft?.subkind ?? ''}>
            <option value="">не указано</option>
            {SUBKINDS.map(([v, title]) => (
              <option key={v} value={v}>{title}</option>
            ))}
          </select>
          <p className="key">Этим словом объект подписан в каталоге.</p>
        </div>
      ) : null}

        {/* Цена и валюта одним полем: валюта относится к этому числу и
            ни к чему больше, и отдельной подписью занимала полряда. */}
        <fieldset className="field">
          <legend className="key">{dealType === 'rent' ? 'Цена за месяц' : 'Цена'}</legend>
          <div className="range">
            <input id="price" name="price" type="text" inputMode="decimal" required
                   {...NUMBER} aria-label="Цена" value={price}
                   onChange={(e) => setPrice(e.target.value)}
                   onBlur={() => setPrice(spaced(price))} />
            <select name="currency" aria-label="Валюта"
                    defaultValue={draft?.currency ?? 'USD'}>
              <option value="USD">$</option>
              <option value="KGS">сом</option>
            </select>
          </div>
        </fieldset>
      </section>

      <section className="form-sec">
        <h3>Характеристики</h3>

        <div className="grid2">
        <div className="field s1">
          <label className="key" htmlFor="rooms">Комнат</label>
          <input id="rooms" name="rooms" type="text" {...WHOLE} inputMode="numeric"
                 defaultValue={draft?.rooms ?? ''} />
        </div>
        <div className="field s1">
          <label className="key" htmlFor="area">Площадь, м²</label>
          <input id="area" name="area" type="text" {...MEASURE} inputMode="decimal"
                 defaultValue={draft?.area ?? ''} />
        </div>
        <div className="field s1">
          <label className="key" htmlFor="floor">Этаж</label>
          <input id="floor" name="floor" type="text" {...WHOLE} inputMode="numeric"
                 defaultValue={draft?.floor ?? ''} />
        </div>
        <div className="field s1">
          <label className="key" htmlFor="floors_total">Этажей в доме</label>
          <input id="floors_total" name="floors_total" type="text" {...WHOLE} inputMode="numeric"
                 defaultValue={draft?.floors_total ?? ''} />
        </div>
      </div>

      </section>
      {mode === 'create' ? contact : null}
      </div>

      <div className="req-col">
      <section className="form-sec">
        <h3>Где</h3>
        <p className="key sec-hint">
          Адрес и номер дома остаются внутри агентства. Наружу уходит ориентир.
        </p>

        <div className="field">
          <label className="key" htmlFor="address">Адрес</label>
          <input id="address" name="address" type="text" required
                 defaultValue={draft?.address ?? ''} placeholder="Чүй 120, кв. 5" />
        </div>

      <div className="grid2">
        <div className="field">
          <label className="key" htmlFor="city">Город</label>
          {/* Значение подставлено, а не оставлено пустым: почти все объекты
              бишкекские, и заставлять агента печатать это каждый раз —
              лишняя работа ради редкого случая. Но поле на виду: объект
              из Оша иначе молча уехал бы в выгрузку как бишкекский. */}
          <Suggest id="city" name="city" value={city} onChange={setCity}
                   options={citiesOf(null)} placeholder="Бишкек" />
        </div>
        <div className="field">
          <label className="key" htmlFor="zone">Район</label>
          {/* Подсказки идут от набранного города: районы Бишкека в
              карточке каракольского объекта — чужая география. Писать
              своё можно: словарь отстаёт от жизни, и новый жилмассив не
              должен ждать, пока кто-то допишет файл. Но одно нажатие
              приводит написание к общему, и объект находится в поиске
              по району. */}
          <Suggest id="zone" name="zone" value={zone} onChange={setZone}
                   options={zonesOf(city.trim())} placeholder="Центр"
                   hint="Такого района нет в списке — сохраним как есть" />
        </div>
      </div>

      {/* ОРИЕНТИР СРАЗУ ПОД АДРЕСОМ: заполняется в том же разговоре с
          собственником и отвечает на тот же вопрос «где». */}
      <div className="field">
        <label className="key" htmlFor="landmark">Ориентир — пересечение улиц</label>
        <input id="landmark" name="landmark" type="text"
               defaultValue={draft?.landmark ?? ''}
               placeholder="Карла Маркса / Джантошева" />
        <p className="key">
          Его видят вместо адреса. Пусто — наружу уйдёт только район.
        </p>
      </div>

      <div className="field">
        <label className="key" htmlFor="house_number">Номер дома</label>
        <input id="house_number" name="house_number" type="text"
               defaultValue={draft?.house_number ?? ''} placeholder="21/7" />
      </div>
      </section>

      {mode === 'create' ? (
          <section className="form-sec">
          <h3>Собственник</h3>
          <p className="key sec-hint">
            Телефон видите вы, участники сделки и администратор.
          </p>
          <div className="grid2">
            <div className="field">
              <label className="key" htmlFor="owner_name">Имя</label>
              <input id="owner_name" name="owner_name" type="text" placeholder="Орозов Нурлан"
                     defaultValue={owner?.name ?? ''} />
            </div>
            <div className="field">
              <label className="key" htmlFor="owner_phone">Телефон</label>
              <input id="owner_phone" name="owner_phone" type="tel" placeholder="+996 700 00 00 00"
                     defaultValue={owner?.phone ?? ''} />
            </div>
          </div>

          </section>
      ) : contact}
      </div>

      {/* ── Поля для площадок ──────────────────────────────────
          Площадка не публикует объявление, если нет хотя бы одного
          обязательного поля. Поэтому они собраны отдельным разделом и
          подписаны: агент видит, чего не хватает, ещё в кабинете, а не
          узнаёт из отчёта площадки через сутки.

          Раздел на всю ширину: внутри карта, а полоска карты в треть
          экрана не показывает ничего — на ней не разглядеть, куда
          поставлена точка. */}
      <section className="form-sec span-all">
        <h3>Для площадок</h3>
        <p className="key sec-hint">
          Нужно площадкам: без этих полей они объявление не примут.
        </p>

        <MapPick lat={draft?.latitude ?? null} lng={draft?.longitude ?? null} />

        <div className="grid2">
        <Pick name="region" label="Регион" values={REGION} value={draft?.region}
              hint="Для Бишкека можно не указывать." />

      {/* Районов у объекта один: тот, что выше, — «Асанбай», «6
          микрорайон». Его спрашивают один раз и по-человечески.

          Площадка знает ещё два поля: микрорайон и административный
          район (Ленинский, Октябрьский). Микрорайоном она называет то
          же самое, что мы называем районом, — в выгрузку уходит наш.
          Административный район у неё необязателен, а агенту он не
          говорит ничего: квартиру ищут в Асанбае, а не в Свердловском
          районе. Спрашивать ради поля, которое можно не заполнять, —
          лишняя работа в каждой карточке.

          Оба поля в базе остались: у объектов, где их успели заполнить
          руками, значения сохраняются и уходят в выгрузку. Правка формы
          их не стирает — в сохранение уходит весь набор полей площадки
          целиком, и отсутствие поля в форме означало бы пустое
          значение. */}
      <input type="hidden" name="district" value={draft?.district ?? ''} />
      <input type="hidden" name="micro_district" value={draft?.micro_district ?? ''} />

        {kind === 'flat' ? (
          <>
            <Pick name="building_type" label="Тип дома" values={BUILDING_TYPE}
                  value={draft?.building_type} />
            <Pick name="serie" label="Серия" values={SERIE} value={draft?.serie} />
          </>
        ) : null}

        {kind === 'house' || kind === 'townhouse' || kind === 'land' ? (
          <div className="field">
            <label className="key" htmlFor="land_area">Участок, соток</label>
            <input id="land_area" name="land_area" type="text" {...MEASURE} inputMode="decimal"
                   defaultValue={draft?.land_area ?? ''} />
          </div>
        ) : null}

        {kind === 'room' ? (
          <Pick name="room_location" label="Где комната" values={ROOM_LOCATION}
                value={draft?.room_location} />
        ) : null}

        {kind === 'garage' ? (
          <Pick name="parking_type" label="Паркинг или гараж" values={PARKING_TYPE}
                value={draft?.parking_type} />
        ) : null}

        {dealType === 'rent' ? (
          <div className="field">
            <label className="key" htmlFor="term">Срок аренды</label>
            <select id="term" name="term"
                    defaultValue={termCode(draft?.term_days_min ?? null,
                                           draft?.term_days_max ?? null)}>
              <option value="">не указан</option>
              {TERMS.map(([code, title]) => (
                <option key={code} value={code}>{title}</option>
              ))}
            </select>
            <p className="key">
              Короткий срок попадёт в раздел «Посуточно».
            </p>
          </div>
        ) : null}

        <div className="field s1">
          <label className="key" htmlFor="build_year">Год постройки</label>
          <input id="build_year" name="build_year" type="text" {...WHOLE} inputMode="numeric"
                 defaultValue={draft?.build_year ?? ''} placeholder="2023" />
        </div>
        </div>
      </section>

      {/* Описание на всю ширину: это сплошной текст, и в треть экрана он
          встаёт колодцем в восемь строк. */}
      <section className="form-sec span-all">
        <h3>Описание</h3>
        <div className="field">
          <textarea id="description" name="description" rows={5} aria-label="Описание"
                    value={description} onChange={(e) => setDescription(e.target.value)} />
          <div className="actions">
            <button type="button" className="ghost" onClick={draftIt} disabled={drafting}>
              {drafting ? 'Пишу…' : 'Черновик по данным карточки'}
            </button>
          </div>
          <p className="key">
            Пишет только по заполненным полям и заметкам здесь. Прочитайте и поправьте.
          </p>
          {draftError ? <p className="error">{draftError}</p> : null}
        </div>
      </section>

      {/* Снимки на всю ширину: их выкладывают сеткой и перетаскивают
          между собой, и в узкой колонке сетка становится столбиком. */}
      <section className="form-sec span-all" id="photos_sec" tabIndex={-1}>
        <h3>Снимки</h3>
        <PhotoUpload objectId={draft?.id ?? null} initial={photoList}
                     initialCaptions={draft?.photo_captions ?? undefined} />

        {/* Панорамы отдельно от снимков: это разные вещи. Снимок смотрят
            целиком, панораму крутят, и показывать её в ленте обложкой
            нельзя — она выглядит растянутой полосой. */}
        <PanoramaUpload objectId={draft?.id ?? null} initial={draft?.panoramas ?? []} />
      </section>

      {mode === 'create' ? (
        <>

          {/* Договор на всю ширину: шесть полей и доля партнёра, в
              половине ряда они встают в один столбик. */}
          <section className="form-sec span-all">
          <h3>Договор</h3>
          <p className="key sec-hint">
            Можно заполнить позже: публиковать это не мешает.
          </p>
          <div className="grid2">
            <div className="field">
              <label className="key" htmlFor="mandate_kind">Вид договора</label>
              <select id="mandate_kind" name="mandate_kind" defaultValue="">
                <option value="">без договора</option>
                <option value="exclusive">эксклюзив</option>
                <option value="non_exclusive">неэксклюзив</option>
              </select>
            </div>
            <div className="field s1">
              <label className="key" htmlFor="mandate_valid_to">Срок до</label>
              <input id="mandate_valid_to" name="mandate_valid_to" type="date" />
            </div>
            <div className="field s1">
              <label className="key" htmlFor="mandate_start_price">Стартовая цена</label>
              <input id="mandate_start_price" name="mandate_start_price" type="text"
                     inputMode="decimal" placeholder="как цена объекта" />
            </div>
            {/* Два числа, которые агент называет словами: сколько берёт с
                объекта и сколько отдаёт тому, кто приведёт покупателя.
                Второе — то, ради чего площадка и нужна: пока условие
                нельзя было назвать здесь, о нём договаривались в
                переписке, и площадка о нём не знала. */}
            <div className="field s1">
              <label className="key" htmlFor="commission_percent">
                Комиссия, %{dealType === 'rent' ? ' от месяца' : ' от цены'}
              </label>
              <input id="commission_percent" name="commission_percent" type="text"
                     inputMode="decimal"
                     placeholder={dealType === 'rent' ? '50' : '2'} />
              <p className="key">
                Пусто — {dealType === 'rent'
                  ? 'половина месячной платы'
                  : '2 % от цены'}.
              </p>
            </div>
            <PartnerRate dealType={dealType === 'rent' ? 'rent' : 'sale'} />
            <div className="field s4">
              <label className="key" htmlFor="document_url">Ссылка на документ</label>
              <input id="document_url" name="document_url" type="url" />
            </div>
          </div>
          <div className="choices" style={{ marginTop: 12 }}>
            <label className="choice">
              <input type="checkbox" name="contract_confirmed" />
              <span>договор подтверждён документом</span>
            </label>
          </div>
          </section>
        </>
      ) : null}

      </div>

      {/* Полоса вне сетки: внутри ячейки липкость держит её у своего
          края, и кнопка встаёт посреди формы поверх соседнего раздела. */}
      <div className="form-bar">
        <button type="submit" disabled={pending}>
          {pending ? 'Сохраняем…' : mode === 'create' ? 'Создать объект' : 'Сохранить'}
        </button>
        <Link className="btn ghostlink" href={draft?.id ? `/cabinet/objects/${draft.id}` : '/cabinet/objects'}>
          отмена
        </Link>
        {state.error ? (
          <p className="error save-failed" role="alert" ref={errorRef}>{state.error}</p>
        ) : null}
        {/* Привезённое с house.kg назад не выгружается: звать дозаполнять
            его для площадки незачем (правило — fromHouse). */}
        {draft?.source === 'house.kg' ? null : (
          <FeedNeed draft={draft} watch={`${kind} ${dealType} ${description ? 1 : 0}`} />
        )}
      </div>
    </form>
  );
}
