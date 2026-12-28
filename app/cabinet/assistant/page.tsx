import { whenDate } from '@/lib/when';
import Link from 'next/link';
import { requireAgent } from '@/lib/db/session';
import { estimate, marketCities, marketUpdatedAt, type ValueSpec } from '@/lib/db/market';
import { awayFromMarket, type Comparable } from '@/lib/market/valuation';
import { freshness } from '@/lib/market/freshness';
import { BISHKEK, placePick } from '@/lib/market/bishkek-places';
import { newSince, type Condition, type Novelty } from '@/lib/market/house-attrs';
import HistoryAside from '../HistoryAside';
import { recordAsk } from '@/lib/db/assistant-history';
import { formatMinor } from '@/lib/db/money';

export const metadata = { title: 'Оценка' };

/**
 * Оценка объекта по сопоставимым.
 *
 * ЧТО ЗДЕСЬ ГЛАВНОЕ. Не число, а то, на чём оно построено. Агент идёт с
 * этой страницы к собственнику, и там ему скажут «а почему так мало?» —
 * ответом должен быть список похожих объявлений, а не «система
 * посчитала». Поэтому вилка и аналоги показываются вместе, всегда, и
 * список нельзя свернуть.
 *
 * Условия живут в строке запроса, как у каталога: расчётом можно
 * поделиться ссылкой, и он воспроизводится — а не существует только на
 * экране того, кто нажал.
 *
 * ОТКАЗ — ТОЖЕ ОТВЕТ. «Мало похожих» печатается словами, с числом
 * найденных. Выдать вилку по трём объявлениям было бы хуже, чем не
 * выдать ничего: по ней пошли бы разговаривать с собственником.
 */

const KINDS: Array<[ValueSpec['kind'], string]> = [
  ['flat', 'квартира'],
  ['room', 'комната'],
  ['house', 'дом'],
  ['land', 'участок'],
  ['commercial', 'коммерческое помещение'],
];

const CONDITION: Record<Condition, string> = {
  repair: 'с ремонтом', shell: 'под самоотделку (ПСО)',
};
const NOVELTY: Record<Novelty, string> = { new: 'новый дом', old: 'вторичка' };

const WIDENING_NOTE: Record<string, string> = {
  'точно': 'тот же район, та же комнатность, близкая площадь',
  'соседние': 'место и соседние с ним, та же комнатность, близкая площадь',
  'без района': 'район пришлось снять — в нём похожих не набралось',
  'комнаты ±1': 'комнатность расширена на соседнюю',
  'без комнат': 'комнатность снята — считано по площади',
  'широко': 'взят весь город: по точным условиям похожих нет',
};

function num(value: string | undefined): number | null {
  if (!value) return null;
  const n = Number(value.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Площадь по-русски: запятая, а не точка. «54.84» глаз спотыкается. */
function m2(value: number): string {
  return value.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
}

/** «Поднято 4 дня назад» — факт с карточки, без выдуманной оценки свежести. */
/**
 * Признаки свежести у аналога.
 *
 * Не одно «поднято N дн. назад», как было, а все названные признаки:
 * агент идёт с этой таблицей к собственнику, и «висит 118 дн., цена
 * снижалась на 6%» — это довод, который он повторит вслух.
 */
function Freshness({ c }: { c: Comparable }) {
  const marks = freshness(
    {
      postedAt: c.postedAt, firstSeenAt: c.firstSeenAt, bumpedAt: c.bumpedAt,
      dropPercent: c.dropPercent, risePercent: c.risePercent,
    },
    Date.now(),
  );
  return (
    <>
      {marks.map((m, i) => (
        <span key={m.text}>
          {i > 0 ? ' · ' : ''}
          <span className={m.tone === 'good' ? 'ok' : m.tone === 'warn' ? 'warn' : undefined}>
            {m.text}
          </span>
        </span>
      ))}
    </>
  );
}

const SELLER_RU: Record<string, string> = {
  owner: 'собственник',
  agency: 'агентство',
  unknown: 'продавец не определён',
};

export default async function AssistantPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAgent();

  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : undefined);

  const cities = await marketCities();
  const updatedAt = await marketUpdatedAt();

  const deal = str('deal') === 'rent' ? 'rent' : 'sale';
  const kind = (KINDS.find(([k]) => k === str('kind'))?.[0] ?? 'flat') as ValueSpec['kind'];
  const city = str('city') || cities[0] || 'Бишкек';
  const zone = str('zone')?.trim() || null;
  const place = city === 'Бишкек' ? placePick(str('place')) : null;
  const rooms = num(str('rooms'));
  const area = num(str('area'));
  // У участка нет ни этажа, ни ремонта: оставшиеся в адресе от прошлой
  // оценки, они молча отсекли бы весь список.
  const built = kind !== 'land';
  const storeys = built && kind !== 'house';
  const floor = storeys ? num(str('floor')) : null;
  const cond = str('cond');
  const condition: Condition | null = built && (cond === 'repair' || cond === 'shell') ? cond : null;
  const age = str('age');
  const novelty: Novelty | null = built && (age === 'new' || age === 'old') ? age : null;
  const currency = str('cur') === 'KGS' ? 'KGS' : 'USD';
  const period = deal === 'rent' ? (str('period') === 'day' ? 'day' : 'month') : null;

  const result = area === null ? null : await estimate({
    deal, kind, city, zone, rooms, area, currency, period, floor, condition, novelty, place,
  });

  // Что из названного учтено, а что пришлось снять. Молча посчитать без
  // ремонта то, что спросили с ремонтом, — обмануть собственника.
  const relaxed = result?.valuation?.basis.relaxed ?? [];
  const asked = [
    floor ? { key: 'этаж', text: floor === 1 ? 'первый этаж' : `этаж ${Math.max(2, floor - 2)}–${floor + 2}` } : null,
    condition ? { key: 'состояние', text: CONDITION[condition] } : null,
    novelty ? { key: 'возраст дома', text: NOVELTY[novelty] } : null,
  ].filter((x) => x !== null);
  const kept = asked.filter((x) => !relaxed.includes(x.key)).map((x) => x.text);
  const widening = result?.valuation?.basis.widening ?? 'точно';
  // Район не называли — и «тот же район» было бы неправдой.
  const wideningNote = widening === 'соседние' && place
    ? `${place.name} и соседние места (${place.near.slice(0, 6).map((p) => p.name).join(', ')}${
      place.near.length > 6 ? ` и ещё ${place.near.length - 6}` : ''}), та же комнатность, близкая площадь`
    : widening === 'точно' && !zone
    ? `${place?.name ?? 'весь город'}, ${rooms ? 'та же комнатность, ' : ''}близкая площадь`
    : WIDENING_NOTE[widening];
  const conditionsNote = [
    kept.length ? `Учтено: ${kept.join(', ')}. ` : '',
    relaxed.length ? `Не учтено: ${relaxed.join(', ')} — с таким условием похожих не набралось. ` : '',
  ].join('');
  // Поля появились позже самих объявлений, и обход заполняет их за круг.
  const thin = result?.described && result.pool > 0 && (
    (relaxed.includes('состояние') && result.described.condition < result.pool / 2)
    || (place && !['точно', 'соседние'].includes(widening) && result.described.place < result.pool / 2)
    || (relaxed.includes('возраст дома') && result.described.novelty < result.pool / 2)
  );

  // В историю попадает только посчитанная оценка. Условия оценки
  // задаются не фразой, а полями, поэтому «вопросом» здесь становится
  // их сводка — ровно то, что агент прочитает в списке сбоку и узнает.
  if (result?.valuation) {
    const search = new URLSearchParams(
      Object.entries(sp)
        .filter((e): e is [string, string] => typeof e[1] === 'string'),
    );
    try {
      await recordAsk({
        surface: 'value',
        phrase: [
          `${area} м²`,
          rooms ? `${rooms}-комн.` : null,
          KINDS.find(([k]) => k === kind)?.[1] ?? kind,
          floor ? `${floor} этаж` : null,
          condition ? CONDITION[condition] : null,
          novelty ? NOVELTY[novelty] : null,
          deal === 'rent' ? 'аренда' : 'продажа',
          place?.name,
          zone,
        ].filter(Boolean).join(', '),
        extra: city,
        href: `/cabinet/assistant?${search.toString()}`,
      });
    } catch (e) {
      console.error('recordAsk value:', e);
    }
  }

  return (
    <div className="with-hist">
      <div>
      <h1>Оценка по сопоставимым</h1>

      <p className="tbl-note">
        Считается по объявлениям house.kg, собранным в наш индекс.{' '}
        {updatedAt
          ? `Индекс обновлялся ${whenDate(updatedAt)}.`
          : 'Индекс пока пуст: обход ещё не отрабатывал.'}
      </p>

      <form className="filters" method="get">
        <label className="fld">
          <span>Сделка</span>
          <select name="deal" defaultValue={deal}>
            <option value="sale">продажа</option>
            <option value="rent">аренда</option>
          </select>
        </label>
        <label className="fld">
          <span>Тип</span>
          <select name="kind" defaultValue={kind}>
            {KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </label>
        <label className="fld">
          <span>Город</span>
          <select name="city" defaultValue={city}>
            {(cities.length ? cities : ['Бишкек']).map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>
        {city === 'Бишкек' ? (
          <label className="fld">
            <span>Район</span>
            <select name="place" defaultValue={place ? str('place') : ''}>
              <option value="">весь город</option>
              {BISHKEK.map((d) => (
                <optgroup key={d.id} label={d.name}>
                  <option value={`d${d.id}`}>{d.name}, весь</option>
                  {d.places.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
        ) : null}
        <label className="fld">
          <span>Улица</span>
          <input name="zone" type="search" defaultValue={zone ?? ''} />
        </label>
        <label className="fld">
          <span>Комнат</span>
          <input name="rooms" type="number" min="1" max="20" defaultValue={rooms ?? ''} />
        </label>
        <label className="fld">
          <span>Площадь, м²</span>
          <input name="area" type="number" min="1" step="0.1" defaultValue={area ?? ''} />
        </label>
        <label className="fld">
          <span>Этаж</span>
          <input name="floor" type="number" min="1" max="60" defaultValue={floor ?? ''} />
        </label>
        <label className="fld">
          <span>Состояние</span>
          <select name="cond" defaultValue={condition ?? ''}>
            <option value="">неважно</option>
            <option value="repair">{CONDITION.repair}</option>
            <option value="shell">{CONDITION.shell}</option>
          </select>
        </label>
        <label className="fld">
          <span>Дом</span>
          <select name="age" defaultValue={novelty ?? ''}>
            <option value="">неважно</option>
            <option value="new">новый, с {newSince()} года</option>
            <option value="old">вторичка</option>
          </select>
        </label>
        <label className="fld">
          <span>Валюта</span>
          <select name="cur" defaultValue={currency}>
            <option value="USD">доллары</option>
            <option value="KGS">сомы</option>
          </select>
        </label>
        {deal === 'rent' ? (
          <label className="fld">
            <span>Срок</span>
            <select name="period" defaultValue={period ?? 'month'}>
              <option value="month">в месяц</option>
              <option value="day">в сутки</option>
            </select>
          </label>
        ) : null}
        <button type="submit">Оценить</button>
      </form>

      {area === null ? (
        <p className="tbl-note">
          Площадь обязательна: цена считается за метр, а потом умножается на
          площадь. Без неё считать нечего.
        </p>
      ) : null}

      {result && result.valuation === null ? (
        <div className="card">
          <p>
            <strong>Оценки нет.</strong>{' '}
            {result.reason === 'индекс пуст'
              ? 'В индексе нет объявлений этого типа в этом городе за последние полгода.'
              : result.reason === 'нет площади'
                ? 'Не указана площадь.'
                : `Похожих объявлений нашлось ${result.pool}, а считать можно от пяти.`}
          </p>
          <p className="tbl-note">
            Это отказ, а не ошибка. Вилка по двум-трём объявлениям — число,
            которое нельзя показать собственнику: на нём не на что опереться.
          </p>
        </div>
      ) : null}

      {result?.valuation ? (
        <>
          <div className="card">
            <p className="board-money">
              {formatMinor(result.valuation.lowMinor, currency)} —{' '}
              {formatMinor(result.valuation.highMinor, currency)}
            </p>
            <p>
              Середина рынка — <strong>{formatMinor(result.valuation.midMinor, currency)}</strong>,
              это {formatMinor(result.valuation.perMetreMinor, currency)} за м².
            </p>
            <p className="tbl-note">
              Вилка — не «плюс-минус сколько-то процентов»: внутри неё лежит
              ровно половина похожих объявлений, от четверти самых дешёвых до
              четверти самых дорогих.
            </p>
            <p className="tbl-note">
              Построено на {result.valuation.basis.count} объявлениях:{' '}
              {wideningNote}. {conditionsNote}Площадь в
              выборке от {result.valuation.basis.areaFrom} до{' '}
              {result.valuation.basis.areaTo} м².
              {result.rate && currency === 'USD'
                ? ` Цены в сомах приведены по ${Math.round(result.rate)} сом за доллар — курс посчитан по самим объявлениям.`
                : null}
            </p>
            {thin ? (
              <p className="tbl-note">
                Район, состояние и год дома известны пока у {result.described!.place} объявлений
                из {result.pool}: индекс ещё дочитывает их с площадки.
              </p>
            ) : null}
          </div>

          <h2>Объявления, на которых построен вывод</h2>
          {result.valuation.used.length < result.valuation.basis.count ? (
            <p className="tbl-note">
              Показаны {result.valuation.used.length} самых похожих
              из {result.valuation.basis.count}.
            </p>
          ) : null}
          <div className="tbl-wrap">
          <table className="tbl value-table">
            <thead>
              <tr>
                <th>Цена</th>
                <th>За м²</th>
                <th>Объект</th>
                <th>Адрес</th>
                <th>Продавец</th>
                <th>Свежесть</th>
                <th>Источник</th>
              </tr>
            </thead>
            <tbody>
              {result.valuation.used
                .slice()
                .sort((a, b) => a.priceMinor / a.area - b.priceMinor / b.area)
                .map((c) => {
                  // Сравнение идёт ценой за метр с ценой за метр: так оно
                  // не зависит от площади оцениваемого объекта и остаётся
                  // верным, даже если тот сильно крупнее аналогов.
                  const away = awayFromMarket(
                    Math.round(c.priceMinor / c.area),
                    { ...result.valuation!, midMinor: result.valuation!.perMetreMinor },
                  );
                  return (
                    <tr key={c.id}>
                      <td>{formatMinor(c.priceMinor, currency)}</td>
                      {/* До целой единицы: цена за метр с копейками обещает
                          точность, которой нет ни у одного объявления. */}
                      <td>
                        {formatMinor(
                          Math.round(c.priceMinor / c.area / 100) * 100, currency,
                        )}
                        <span className="tbl-sub">
                          {away === 0 ? 'в рынке' : `${away > 0 ? '+' : '−'}${Math.abs(away)}% к рынку`}
                        </span>
                      </td>
                      <td>
                        {m2(c.area)} м²{c.rooms ? `, ${c.rooms}-комн.` : ''}
                        {c.floor ? `, ${c.floor} этаж` : ''}
                        <span className="tbl-sub">
                        {[
                          c.condition ? CONDITION[c.condition] : null,
                          c.year ? `${c.year} г.` : c.novelty ? NOVELTY[c.novelty] : null,
                        ].filter(Boolean).join(', ') || 'состояние не указано'}
                        </span>
                      </td>
                      <td>{c.address ?? '—'}</td>
                      <td>{SELLER_RU[c.sellerKind]}</td>
                      <td><Freshness c={c} /></td>
                      <td>
                        <Link className="crm-link-out" href={c.url} target="_blank"
                          rel="noopener noreferrer nofollow">
                          house.kg
                        </Link>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
          </div>
        </>
      ) : null}
      </div>

      <HistoryAside surface="value" title="Прошлые оценки" />
    </div>
  );
}
