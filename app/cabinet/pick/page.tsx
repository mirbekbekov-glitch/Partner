import Link from 'next/link';
import { NO_SHARE } from '@/lib/object-status';
import { requireAgent } from '@/lib/db/session';
import { cabinetRate, pickCandidates } from '@/lib/db/cabinet';
import { parseQuery } from '@/lib/ai/parse-query';
import { classify, type QuerySpec } from '@/lib/match/query';
import { pickChips } from '@/lib/ask/chips';
import HistoryAside from '../HistoryAside';
import { recordAsk } from '@/lib/db/assistant-history';
import {
  applyMode, modeDef, modeKinds, modeOf, wrongMode,
  MODE_LIST, type Mode,
} from '@/lib/match/mode';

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
  // Режим по умолчанию — покупка: с неё начинается работа большинства
  // заявок, и это честнее, чем «все виды сразу», где коммерция и
  // квартиры лежат в одной выдаче.
  const mode: Mode = modeOf(sp.mode) ?? 'buy';
  const def = modeDef(mode);

  const parsed = phrase.trim() ? await parseQuery(phrase) : null;
  const spec = parsed?.spec ? applyMode(parsed.spec, mode) : null;

  // В историю попадает только разобранный вопрос: непонятая фраза — не
  // вопрос, к которому стоит возвращаться. Ошибка записи не роняет
  // ответ: агент пришёл за подбором, а не за историей.
  if (spec) {
    try {
      await recordAsk({
        surface: 'pick',
        phrase,
        extra: def.label,
        href: `/cabinet/pick?mode=${mode}&q=${encodeURIComponent(phrase)}`,
      });
    } catch (e) {
      console.error('recordAsk pick:', e);
    }
  }

  return (
    <div className="with-hist">
      <div>
      <h1>Подбор под заявку</h1>
      <p className="tbl-note">
        Опишите запрос клиента словами — Бакыт разберёт его в фильтры и
        поищет по опубликованным объектам агентства. Ищет по общему пулу:
        можно привести клиенту чужой объект и получить долю.
      </p>

      {/* Режим — настройка поиска, а не персонаж: он подставляет сделку
          и валюту, которых нет во фразе, и ограничивает виды. Ссылками,
          а не переключателем: режим остаётся в адресе, и подбор можно
          переслать коллеге целиком. */}
      <p className="chips">
        {MODE_LIST.map((m) => (
          <Link
            key={m.id}
            className={m.id === mode ? 'chip chip-on' : 'chip'}
            href={`/cabinet/pick?mode=${m.id}${phrase ? `&q=${encodeURIComponent(phrase)}` : ''}`}
            aria-current={m.id === mode ? 'page' : undefined}
          >
            {m.label}
          </Link>
        ))}
      </p>
      <p className="tbl-note">
        {def.hint}. Сделка и валюта подставляются сами — но если напишете
        их во фразе, останется написанное.
      </p>

      <form className="filters" method="get">
        <input type="hidden" name="mode" value={mode} />
        <label className="fld" style={{ flex: 1, minWidth: 280 }}>
          <span>Запрос клиента</span>
          <input
            name="q"
            type="search"
            defaultValue={phrase}
            placeholder={def.example}
          />
        </label>
        <button type="submit">Подобрать</button>
      </form>

      {parsed?.error ? (
        <div className="card"><p className="warn">{parsed.error}</p></div>
      ) : null}

      {spec ? <Results phrase={phrase} spec={spec} mode={mode} /> : null}
      </div>

      <HistoryAside surface="pick" title="Прошлые подборы" />
    </div>
  );
}

async function Results({
  phrase, spec, mode,
}: {
  phrase: string; spec: QuerySpec; mode: Mode;
}) {
  // Вид противоречит режиму — не подменяем ни запрос, ни режим, а
  // говорим прямо. Тихая подмена дала бы разумную на вид выдачу, и
  // агент заметил бы её уже у клиента.
  const better = wrongMode(spec, mode);
  if (better) {
    return (
      <div className="card">
        <p className="tbl-note">Вы написали: «{phrase}»</p>
        <p>
          <strong>Это запрос не для режима «{modeDef(mode).label}».</strong>{' '}
          {KIND_RU[spec.kind ?? ''] ?? spec.kind} ищут в режиме{' '}
          «{modeDef(better).label}».
        </p>
        <p>
          <Link
            className="crm-link"
            href={`/cabinet/pick?mode=${better}&q=${encodeURIComponent(phrase)}`}
          >
            Искать в «{modeDef(better).label}»
          </Link>
        </p>
        <p className="tbl-note">
          Запрос переносится как есть — переписывать его не нужно.
        </p>
      </div>
    );
  }

  const [candidates, rate] = await Promise.all([
    pickCandidates(spec.deal, modeKinds(spec, mode)),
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
      <Chips chips={pickChips(spec, phrase)} mode={mode} />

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
        {item.partner_amount === 0 ? ` · ${NO_SHARE}` : item.partner_amount !== null
          ? ` · приведёте клиента — ваша доля ${money(item.partner_amount, item.currency)}`
          // Договора нет — и условию взяться неоткуда: молчим.
          : item.commission_total !== null ? ' · доля партнёру не указана' : ''}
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
function Chips({ chips, mode }: { chips: { label: string; q: string }[]; mode: Mode }) {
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
