import Link from 'next/link';
import { requireAgent } from '@/lib/db/session';
import { cabinetRate, pickCandidates } from '@/lib/db/cabinet';
import { parseQuery } from '@/lib/ai/parse-query';
import { classify, type QuerySpec } from '@/lib/match/query';
import { pickChips } from '@/lib/ask/chips';

export const metadata = { title: 'Подбор' };
export const dynamic = 'force-dynamic';

const money = (v: number | null, c = 'USD') =>
  v == null ? '—' : `${new Intl.NumberFormat('ru-RU').format(Math.round(v))} ${c}`;

const KIND_RU: Record<string, string> = {
  flat: 'квартира', room: 'комната', house: 'дом', townhouse: 'таунхаус',
  land: 'участок', commercial: 'коммерческое', garage: 'гараж',
};

/**
 * Эхо разобранного запроса: как Бакыт понял фразу агента.
 *
 * Это не украшение, а главный приём разговорного поиска. Агент сразу
 * видит, где его поняли не так — «я написал Джал, а понято Асанбай», — и
 * правит одним словом, вместо того чтобы гадать, почему выдача пустая.
 */
function echo(spec: QuerySpec): string {
  const parts: string[] = [];
  if (spec.kind) parts.push(KIND_RU[spec.kind] ?? spec.kind);
  if (spec.deal) parts.push(spec.deal === 'rent' ? 'аренда' : 'продажа');
  if (spec.rooms.length) parts.push(`${spec.rooms.join(' или ')}-комн.`);
  if (spec.zone) parts.push(spec.zone);
  const cur = spec.currency ?? (spec.deal === 'rent' ? 'KGS' : 'USD');
  if (spec.budgetMin && spec.budgetMax) {
    parts.push(`${spec.budgetMin.toLocaleString('ru-RU')}–${spec.budgetMax.toLocaleString('ru-RU')} ${cur}`);
  } else if (spec.budgetMax) {
    parts.push(`до ${spec.budgetMax.toLocaleString('ru-RU')} ${cur}`);
  } else if (spec.budgetMin) {
    parts.push(`от ${spec.budgetMin.toLocaleString('ru-RU')} ${cur}`);
  }
  return parts.join(' · ');
}

export default async function PickPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAgent();

  const sp = await searchParams;
  const phrase = typeof sp.q === 'string' ? sp.q : '';

  const parsed = phrase.trim() ? await parseQuery(phrase) : null;

  return (
    <>
      <h1>Подбор под заявку</h1>
      <p className="tbl-note">
        Опишите запрос клиента словами — Бакыт разберёт его в фильтры и
        поищет по опубликованным объектам агентства. Ищет по общему пулу:
        можно привести клиенту чужой объект и получить долю.
      </p>

      <form className="filters" method="get">
        <label className="fld" style={{ flex: 1, minWidth: 280 }}>
          <span>Запрос клиента</span>
          <input
            name="q"
            type="search"
            defaultValue={phrase}
            placeholder="двушка до 60 тысяч в Асанбае, можно с ремонтом"
          />
        </label>
        <button type="submit">Подобрать</button>
      </form>

      {parsed?.error ? (
        <div className="card"><p className="warn">{parsed.error}</p></div>
      ) : null}

      {parsed?.spec ? <Results phrase={phrase} spec={parsed.spec} /> : null}
    </>
  );
}

async function Results({ phrase, spec }: { phrase: string; spec: QuerySpec }) {
  const [candidates, rate] = await Promise.all([
    pickCandidates(spec.deal, spec.kind),
    cabinetRate(),
  ]);

  const { exact, maybe, excluded } = classify(spec, candidates, rate);

  return (
    <>
      <div className="card">
        <p className="tbl-note">Вы написали: «{phrase}»</p>
        <p>
          Поняли так: <strong>{echo(spec) || 'без условий'}</strong>
        </p>
        <p className="tbl-note">
          Если понято не так — переформулируйте запрос. Фильтры берутся
          отсюда, а объекты из опубликованного каталога, не выдуманы.
        </p>
      </div>

      <p className="tbl-note">
        Точно подходят: {exact.length}
        {maybe.length ? ` · могут подойти: ${maybe.length}` : ''}
        {excluded ? ` · не подошли: ${excluded}` : ''}.
      </p>

      {/* Чипы стоят ДО пустого ответа, а не после: ноль в выдаче — место,
          где агент уходит со страницы, и следующий шаг должен попасться
          ему раньше, чем мысль «тут ничего нет». */}
      <Chips chips={pickChips(spec, phrase)} />

      {exact.length === 0 && maybe.length === 0 ? (
        <div className="card">
          <p><strong>Под эти условия в каталоге ничего нет.</strong></p>
          <p className="tbl-note">
            Это честный ответ, а не поломка. Попробуйте шире: убрать район
            или поднять бюджет. Выдумывать объекты, которых нет, подбор не
            станет.
          </p>
        </div>
      ) : null}

      {exact.map((j) => <Card key={j.object.id} item={j.object} />)}

      {maybe.length ? (
        <>
          <h2>Могут подойти</h2>
          <p className="tbl-note">
            Подходят по всем условиям, кроме одного, которое у объекта не
            заполнено — не противоречит запросу, а просто неизвестно.
          </p>
          {maybe.map((j) => (
            <Card key={j.object.id} item={j.object} missing={j.missing} />
          ))}
        </>
      ) : null}
    </>
  );
}

function Card({
  item, missing,
}: {
  item: Awaited<ReturnType<typeof pickCandidates>>[number];
  missing?: string | null;
}) {
  return (
    <div className="card">
      <p>
        <strong>{money(item.price, item.currency)}</strong>
        {item.rooms ? ` · ${item.rooms}-комн.` : ''}
        {item.area ? ` · ${item.area} м²` : ''}
        {item.floor ? ` · ${item.floor} этаж` : ''}
        {' · '}{KIND_RU[item.kind] ?? item.kind}
      </p>
      <p className="tbl-note">
        {item.address}{item.zone ? ` · ${item.zone}` : ''}
      </p>
      {missing ? (
        <p className="tbl-note">Не хватает данных: {missing}</p>
      ) : null}
      <p className="tbl-note">
        {/* Доля партнёра — то, ради чего агент и смотрит чужой объект:
            она решает, стоит ли вести клиента именно сюда. */}
        Комиссия {money(item.commission_total, item.currency)}
        {item.partner_amount !== null
          ? ` · приведёте клиента — ваша доля ${money(item.partner_amount, item.currency)}`
          : ''}
        {item.responsible_name ? ` · ведёт ${item.responsible_name}` : ''}
        {item.responsible_org_name ? ` (${item.responsible_org_name})` : ''}
      </p>
      <p>
        <Link className="crm-link" href={`/cabinet/objects/${item.id}`}>
          Открыть объект
        </Link>
      </p>
    </div>
  );
}

/**
 * Чипы-подсказки: тот же поиск, одно условие ослаблено.
 *
 * Текст чипа собран из уже разобранного запроса (lib/ask/chips.ts) и
 * проходит тот же разбор заново. Значит, понятый не так чип виден в эхе
 * — как и любой запрос, набранный руками.
 */
function Chips({ chips }: { chips: { label: string; q: string }[] }) {
  if (chips.length === 0) return null;
  return (
    <p className="chips">
      {chips.map((c) => (
        <Link key={c.q} className="chip" href={`/cabinet/pick?q=${encodeURIComponent(c.q)}`}>
          {c.label}
        </Link>
      ))}
    </p>
  );
}
