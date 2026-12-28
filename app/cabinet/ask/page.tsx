import Link from 'next/link';
import { requireAgent } from '@/lib/db/session';
import { parseAsk } from '@/lib/ai/ask';
import { answerAsk } from '@/lib/db/ask';
import { askChips } from '@/lib/ask/chips';
import HistoryAside from '../HistoryAside';
import { recordAsk } from '@/lib/db/assistant-history';
import type { AskSpec } from '@/lib/ask/intent';

export const metadata = { title: 'Вопрос по базе' };
export const dynamic = 'force-dynamic';

const money = (v: number | null, c = 'USD') =>
  v == null ? '—' : `${new Intl.NumberFormat('ru-RU').format(Math.round(v))} ${c}`;

const TOPIC_RU: Record<AskSpec['topic'], string> = {
  summary: 'сводка по кабинету',
  objects: 'объекты',
  requirements: 'заявки клиентов',
  deals: 'сделки',
  months: 'итоги по месяцам',
  activity: 'последние события',
};

const DEAL_RU = { rent: 'аренда', sale: 'продажа' } as const;
const STATE_RU: Record<string, string> = {
  draft: 'черновики', published: 'опубликованные', withdrawn: 'снятые',
};

/**
 * Эхо разобранного вопроса — тот же приём, что в подборе.
 *
 * Агент видит, как его поняли, ДО того как поверит числу. Понято не так
 * — видно сразу, и правится одним словом. Без эха неверно понятый
 * вопрос вернул бы правильное число не на то, о чём спрашивали, а это
 * хуже ошибки: такое число уносят клиенту.
 */
function echo(spec: AskSpec): string {
  const parts = [TOPIC_RU[spec.topic]];
  if (spec.deal) parts.push(DEAL_RU[spec.deal]);
  if (spec.state) parts.push(STATE_RU[spec.state] ?? spec.state);
  if (spec.zone) parts.push(spec.zone);
  if (spec.text) parts.push(`адрес: ${spec.text}`);
  if (spec.feedGapsOnly) parts.push('не уходят на house.kg');
  return parts.join(' · ');
}

const EXAMPLES = [
  'что у меня есть',
  'какие объекты не уйдут на house.kg',
  'сколько открытых заявок на аренду',
  'сколько сделок в работе',
  'мои черновики в Асанбае',
];

export default async function AskPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAgent();

  const sp = await searchParams;
  const phrase = typeof sp.q === 'string' ? sp.q : '';
  const parsed = phrase.trim() ? await parseAsk(phrase) : null;

  if (parsed?.spec) {
    try {
      await recordAsk({
        surface: 'ask',
        phrase,
        href: `/cabinet/ask?q=${encodeURIComponent(phrase)}`,
      });
    } catch (e) {
      console.error('recordAsk ask:', e);
    }
  }

  return (
    <div className="with-hist">
      <div>
      <h1>Вопрос по базе</h1>
      <p className="tbl-note">
        Спросите словами — Бакыт поймёт, о чём вопрос, и посчитает ответ
        теми же запросами, которыми живут страницы кабинета. Числа берутся
        из базы, а не придумываются: что видно вам, то и посчитано.
      </p>

      <form className="filters" method="get">
        <label className="fld" style={{ flex: 1, minWidth: 280 }}>
          <span>Вопрос</span>
          <input
            name="q"
            type="search"
            defaultValue={phrase}
            placeholder="какие объекты не уйдут на house.kg"
          />
        </label>
        <button type="submit">Спросить</button>
      </form>

      {!parsed ? (
        <div className="card">
          <p className="tbl-note">Например:</p>
          <ul>
            {EXAMPLES.map((e) => (
              <li key={e}>
                <Link className="crm-link" href={`/cabinet/ask?q=${encodeURIComponent(e)}`}>
                  {e}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {parsed?.error ? (
        <div className="card"><p className="warn">{parsed.error}</p></div>
      ) : null}

      {parsed?.spec ? <Answer phrase={phrase} spec={parsed.spec} /> : null}
      </div>

      <HistoryAside surface="ask" title="Прошлые вопросы" />
    </div>
  );
}

async function Answer({ phrase, spec }: { phrase: string; spec: AskSpec }) {
  const a = await answerAsk(spec);

  return (
    <>
      <div className="card">
        <p className="tbl-note">Вы спросили: «{phrase}»</p>
        <p>Поняли так: <strong>{echo(spec)}</strong></p>
        <p className="tbl-note">
          Понято не так — переформулируйте: тема берётся отсюда, а числа
          считает база по этой теме.
        </p>
      </div>

      <div className="card">
        <p><strong>{a.summary}</strong></p>
        {a.facts.length ? (
          <table className="tbl">
            <tbody>
              {a.facts.map((f) => (
                <tr key={f.label}>
                  <td>{f.label}</td>
                  <td><strong>{f.value}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {a.note ? <p className="tbl-note">{a.note}</p> : null}
        {a.link ? (
          <p><Link className="crm-link" href={a.link.href}>{a.link.label}</Link></p>
        ) : null}
      </div>

      <Chips chips={askChips(spec, phrase)} />

      {a.objects.map((o) => (
        <div className="card" key={o.id}>
          <p>
            <strong>{money(o.price, o.currency)}</strong>
            {o.rooms ? ` · ${o.rooms}-комн.` : ''}
            {o.area ? ` · ${o.area} м²` : ''}
            {' · '}{o.deal_type === 'rent' ? 'аренда' : 'продажа'}
          </p>
          <p className="tbl-note">{o.address}{o.zone ? ` · ${o.zone}` : ''}</p>
          {o.on_house ? (
            <p className="tbl-note">Уже на house.kg: привезено оттуда, назад не уходит.</p>
          ) : o.feed_gaps.length ? (
            <p className="tbl-note">
              <span className="warn">Не уйдёт на house.kg</span>
              {`: не хватает ${o.feed_gaps.join(', ')}.`}
            </p>
          ) : null}
          <p>
            <Link className="crm-link" href={`/cabinet/objects/${o.id}`}>
              Открыть объект
            </Link>
          </p>
        </div>
      ))}
    </>
  );
}

/**
 * Чипы-подсказки под ответом.
 *
 * Каждый — обычная ссылка с вопросом в адресе: тот же разбор, тот же
 * подсчёт, никакой отдельной логики. Поэтому чип не может ответить
 * иначе, чем тот же вопрос, набранный руками.
 */
function Chips({ chips }: { chips: { label: string; q: string }[] }) {
  if (chips.length === 0) return null;
  return (
    <p className="chips">
      {chips.map((c) => (
        <Link key={c.q} className="chip" href={`/cabinet/ask?q=${encodeURIComponent(c.q)}`}>
          {c.label}
        </Link>
      ))}
    </p>
  );
}
