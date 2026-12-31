'use client';

import { useActionState, useRef, useState, useTransition } from 'react';
import { MessageSquareText, Pin } from 'lucide-react';
import { linkParts } from '@/lib/linkify';
import {
  addActivity,
  toggleActivity,
  deleteActivity,
  reassign,
  saveNote,
  setNotePinned,
  type ActivityResult,
  type NoteChange,
  type NoteResult,
} from './activity-actions';

export type Colleague = { id: string; full_name: string };

/* Словарь видов — из обычного модуля, не отсюда: этот файл помечен
   'use client', и серверная страница задач, читая KIND_RU прямо из него,
   получала не словарь, а ссылку на клиентский модуль. На незакрытом
   звонке KIND_RU['call'] отдавал Function.prototype.call, и страница
   падала с 500. Здесь он только переэкспортируется для своих же нужд. */
export { KIND_RU } from '@/lib/activity-kinds';
import { KIND_RU, isTask } from '@/lib/activity-kinds';
import type { Find } from '@/lib/track-finds';
import { Finds } from './Finds';

export type ActivityRow = {
  id: string;
  kind: string;
  body: string | null;
  due_at: string | null;
  done: boolean;
  done_at: string | null;
  is_shared: boolean;
  created_at: string;
  agent_id?: string;
  agent_name: string | null;
  mine: boolean;
  overdue: boolean;
  entity_title?: string | null;
  entity_type?: string;
  entity_id?: string;
  files?: Array<{ id: string; note: string | null; mine: boolean }>;
  mentions?: Array<{ id: string; name: string; delivered: boolean }>;
  finds?: Find[];
  pinned_at?: string | null;
  edited_at?: string | null;
};

import { activityWhen as when } from '@/lib/activity-format';
import { CallItem } from './CallItem';
import type { CallRow } from '@/lib/db/calls';
import { useGlide } from './glide';

/**
 * Кнопки «выполнено» и «удалить».
 *
 * Отдельно от разметки строки: на карточке сущности они стоят под текстом
 * записи, а в таблице задач — в своей колонке. Логика при этом одна.
 *
 * Править и отмечать можно только своё: политика чужую строку не находит,
 * поэтому у чужой записи кнопок нет вовсе. Исключение — allowed: админу
 * слой доступа чужое разрешает, и в общем списке задач он раздаёт дела.
 *
 * «Выполнено» и «передать» — только у дел. Заметку выполнить нельзя, а
 * передать её значило бы приписать коллеге чужие слова.
 */
export function ActivityActions(
  { a, colleagues = [], allowed = false }:
  { a: ActivityRow; colleagues?: Colleague[]; allowed?: boolean },
) {
  const [, toggle, toggling] = useActionState<ActivityResult, FormData>(
    async (_p, fd) => toggleActivity(fd),
    { error: null },
  );
  const [delState, del, deleting] = useActionState<ActivityResult, FormData>(
    async (_p, fd) => deleteActivity(fd),
    { error: null },
  );
  const [handState, handOver, handing] = useActionState<ActivityResult, FormData>(
    async (_p, fd) => reassign(fd),
    { error: null },
  );

  if (!a.mine && !allowed) return null;

  // Передавать осмысленно только незакрытое и только когда есть кому:
  // у одинокого агента этот выпадающий список был бы пустым обещанием.
  const canHandOver = isTask(a.kind) && !a.done && colleagues.length > 0;

  return (
    <div className="actions">
      {isTask(a.kind) ? (
        <form action={toggle} style={{ display: 'inline' }} data-going={toggling || undefined}>
          <input type="hidden" name="id" value={a.id} />
          <input type="hidden" name="done" value={a.done ? 'false' : 'true'} />
          <button type="submit" disabled={toggling} className="ghost">
            {a.done ? 'вернуть в работу' : 'выполнено'}
          </button>
        </form>
      ) : null}
      <form
        action={del}
        style={{ display: 'inline' }}
        onSubmit={(e) => {
          if (!window.confirm('Удалить запись? Она исчезнет без возможности вернуть.')) {
            e.preventDefault();
          }
        }}
      >
        <input type="hidden" name="id" value={a.id} />
        <button type="submit" disabled={deleting} className="ghost">удалить</button>
      </form>
      {canHandOver ? (
        <form action={handOver} className="hand-over">
          <input type="hidden" name="id" value={a.id} />
          {/* Передача — одно действие, а не «выбрать и подтвердить»: выбор
              без кнопки сработал бы от случайного промаха по списку. */}
          <select name="to_agent_id" required defaultValue=""
                  aria-label="Передать коллеге">
            <option value="" disabled>передать…</option>
            {colleagues.map((c) => (
              <option key={c.id} value={c.id}>{c.full_name}</option>
            ))}
          </select>
          <button type="submit" disabled={handing} className="ghost">передать</button>
        </form>
      ) : null}
      {delState.error ? <span className="error inline-error">{delState.error}</span> : null}
      {handState.error ? <span className="error inline-error">{handState.error}</span> : null}
    </div>
  );
}

/** Состояние записи одной строкой: тип, срок, общая ли, чья. */
export function ActivityMeta({ a }: { a: ActivityRow }) {
  return (
    <>
      {a.done ? <span className="key">выполнено {when(a.done_at)}</span> : null}
      {a.overdue ? <span className="warn">просрочено</span> : null}
      {a.due_at && !a.done ? <span className="key">срок {when(a.due_at)}</span> : null}
      {/* «Общая» стояла почти под каждой записью и ничего не выделяла:
          помечаем исключение, а не правило. */}
      {a.is_shared ? null : (
        <span className="key" title="Видите вы и админ">личная</span>
      )}
    </>
  );
}

export { activityWhen } from '@/lib/activity-format';

/** Текст записи. Адреса нажимаются и открываются рядом, карточка остаётся. */
function Body({ text }: { text: string }) {
  return (
    // Длинное полужирным читать тяжело: выделяем короткое, а простыню
    // оставляем обычным начертанием.
    <p className="act-body" data-long={text.length > 280 || undefined}>
      {linkParts(text).map((p, i) => (p.href
        ? <a key={i} href={p.href} target="_blank" rel="noopener noreferrer">{p.text}</a>
        : p.text))}
    </p>
  );
}

/** Текст заметки в поле. Введённое остаётся, если сохранить не вышло. */
function NoteEditor({ a, onDone, onCancel }: {
  a: ActivityRow; onDone: (n: NoteChange) => void; onCancel: () => void;
}) {
  const [text, setText] = useState(a.body ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <form className="act-edit" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await saveNote(a.id, text);
        if (r.note) onDone(r.note); else setError(r.error);
      });
    }}>
      <textarea value={text} onChange={(e) => setText(e.target.value)} autoFocus
                rows={Math.min(10, Math.max(2, Math.ceil(text.length / 60)))}
                aria-label="Текст заметки" aria-invalid={error ? true : undefined} />
      {error ? <p className="error" role="alert">{error}</p> : null}
      <div className="act-edit-row">
        <button type="submit" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
        <button type="button" className="ghost" onClick={onCancel}>Отмена</button>
      </div>
    </form>
  );
}

function Row({ a, colleagues, onNote }: {
  a: ActivityRow; colleagues?: Colleague[];
  /** Заметку закрепили или исправили: лента обновляет её у себя. */
  onNote?: (id: string, n: NoteChange) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinning, start] = useTransition();
  const note = a.kind === 'note' && onNote !== undefined;

  const pin = () => start(async () => {
    const r: NoteResult = await setNotePinned(a.id, !a.pinned_at);
    setPinError(r.error);
    if (r.note) onNote?.(a.id, r.note);
  });

  return (
    <div className="act" data-kind={a.kind} data-glide={a.id} data-pinned={a.pinned_at ? true : undefined}>
      {/* КОГДА И КТО — у каждой записи, и у своей тоже.
          Подпись стояла только под чужими: своя запись висела без даты
          и без имени, и через неделю нельзя было сказать, когда её
          сделали. В ленте, где рядом лежат звонки с точным временем,
          это особенно заметно — событие без времени выпадает из
          порядка, ради которого ленту и читают. */}
      <div className="act-head">
        {a.kind === 'note' ? (
          <span className="act-ico" aria-hidden="true">
            {a.pinned_at ? <Pin size={16} /> : <MessageSquareText size={16} />}
          </span>
        ) : null}
        <span className="tag" data-kind={a.kind}>
          {a.pinned_at ? 'закреплено' : KIND_RU[a.kind] ?? a.kind}
        </span>
        <span className="act-when">{when(a.created_at)}</span>
        <span className="act-who">{a.agent_name ?? (a.mine ? 'вы' : '—')}</span>
        <ActivityMeta a={a} />
        {a.edited_at ? (
          <span className="key" title={`Исправлена ${when(a.edited_at)}`}>изменено</span>
        ) : null}
      </div>

      {/* У дневной задачи робота строки текста повторяют список находок. */}
      {editing ? (
        <NoteEditor a={a} onCancel={() => setEditing(false)}
                    onDone={(n) => { setEditing(false); onNote?.(a.id, n); }} />
      ) : a.body ? (
        <Body text={a.finds?.length ? a.body.split('\n')[0] : a.body} />
      ) : a.files?.length ? null : (
        // Пустая запись без пояснения читалась как поломка.
        <p className="act-none">без текста</p>
      )}
      {/* На карточке объекта чужие объекты задачи — справка: полный список
          открывают в «Работе», здесь он под щелчком. */}
      {a.finds?.length ? (
        <details className="act-finds"><summary>Показать объекты и клиентов</summary><Finds finds={a.finds} /></details>
      ) : null}

      {/* Кому ушло. Строка нужна не ради порядка, а ради честности: у
          коллеги без привязанного бота отметка останется только здесь,
          и отправитель должен об этом узнать сразу, а не ждать ответа,
          которого не будет. */}
      {a.mentions && a.mentions.length > 0 ? (
        <p className="key act-mentions">
          Отмечены: {a.mentions.map((m) => m.name).join(', ')}
          {a.mentions.some((m) => !m.delivered)
            ? ' · кому-то не ушло в Telegram' : ''}
        </p>
      ) : null}

      {/* Вложения записи. Миниатюрами, а не именами файлов: это снимки
          переписок и фотографии, и узнают их глазами. Наружу они не
          уходят никогда — отдаются маршрутом с проверкой прав. */}
      {a.files && a.files.length > 0 ? (
        <div className="act-files">
          {a.files.map((f) => (
            <a key={f.id} href={`/proofs/${f.id}`} target="_blank" rel="noreferrer"
               title={f.note ?? 'Вложение'}>
              <img src={`/proofs/${f.id}`} alt={f.note ?? 'Вложение записи'} />
            </a>
          ))}
        </div>
      ) : null}

      {editing ? null : note ? (
        <div className="note-acts">
          <button type="button" className="ghost" onClick={pin} disabled={pinning}>
            {a.pinned_at ? 'открепить' : 'закрепить'}
          </button>
          {a.mine ? (
            <button type="button" className="ghost" onClick={() => setEditing(true)}>изменить</button>
          ) : null}
          <ActivityActions a={a} colleagues={colleagues} />
        </div>
      ) : <ActivityActions a={a} colleagues={colleagues} />}
      {pinError ? <p className="error" role="alert">{pinError}</p> : null}
    </div>
  );
}

type Event = { at: string; act: ActivityRow | null; call: CallRow | null };

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август',
  'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

/** «Декабрь 2026» по Бишкеку. Своим словарём: сервер и браузер склоняют по-разному. */
function monthOf(at: string): string {
  const d = new Date(Date.parse(at) + 6 * 3600_000);
  return Number.isNaN(d.getTime()) ? '' : `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/**
 * Лента по месяцам, с прокруткой внутри себя.
 *
 * Карточки крупные, а разговоров у иного собственника полсотни: без своей
 * прокрутки договор и публикация уехали бы на несколько экранов вниз.
 */
function Feed({ events, colleagues, onNote }: {
  events: Event[]; colleagues: Colleague[];
  onNote: (id: string, n: NoteChange) => void;
}) {
  const months: Array<{ name: string; items: Event[] }> = [];
  for (const e of events) {
    const name = monthOf(e.at);
    const m = months[months.length - 1];
    if (m && m.name === name) m.items.push(e); else months.push({ name, items: [e] });
  }
  return (
    <div className="feed-scroll" tabIndex={0} role="region" aria-label="Лента событий">
      <div className="feed">
        {months.map((m, i) => (
          <section key={`${m.name}-${i}`} aria-label={m.name}>
            <h3 className="feed-month">{m.name}</h3>
            {m.items.map((e) => (e.act
              ? <Row key={e.act.id} a={e.act} colleagues={colleagues} onNote={onNote} />
              : (
                <div key={`call-${e.call!.id}`} className="act call" data-kind="call">
                  <CallItem r={e.call!} />
                </div>
              )))}
          </section>
        ))}
      </div>
    </div>
  );
}

/** «2026-12-30T10:00» — завтра в этот час, как ждёт поле срока. */
function tomorrowAt(hour: number): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(hour)}:00`;
}

/** Следующий шаг одним нажатием: он заполняет форму, а записывает человек. */
const STEPS: Array<{ title: string; kind: string; body: string; hour: number; only?: string }> = [
  { title: 'Перезвонить', kind: 'task', body: 'Перезвонить', hour: 10 },
  { title: 'Назначить показ', kind: 'showing', body: 'Показ', hour: 15 },
  { title: 'Отправить варианты', kind: 'task', body: 'Отправить варианты', hour: 10, only: 'requirement' },
];

/**
 * Блок активностей на карточке сущности.
 *
 * ЗВОНКИ — необязательной примесью, а не вторым списком рядом. Карточка
 * объекта показывала «Активности» и под ними «Звонки», и, чтобы понять
 * порядок событий, читающий склеивал две ленты глазами по времени.
 * Переданы звонки — лента одна, обратным ходом времени; не переданы —
 * всё как было, и карточки заявки и контакта этого не заметили.
 *
 * Записи и звонки остаются РАЗНЫМИ сущностями и в базе, и на экране:
 * запись заводит агент, звонок происходит сам. Объединён показ, а не
 * данные.
 */
export function Activities({
  entityType,
  entityId,
  rows,
  colleagues = [],
  calls,
  moreCalls = false,
  callsNote,
}: {
  entityType: string;
  entityId: string;
  rows: ActivityRow[];
  colleagues?: Colleague[];
  /** Звонки по номерам этой сущности. Переданы — лента становится общей. */
  calls?: CallRow[];
  /** Почему звонков не видно. Без этой строки пустота читалась бы как «их не было». */
  callsNote?: string;
  /** Разговоров больше, чем прислано: счётчик — не полное их число. */
  moreCalls?: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);

  // Записанное показывается НЕМЕДЛЕННО, из ответа действия, и не ждёт
  // перерисовки страницы.
  //
  // Сначала запись не появлялась вовсе, пока человек не перезагрузит
  // страницу. Потом я попросил перерисовку явно — и она заняла секунд
  // десять: на карточке объекта считается сравнение с рынком по сотням
  // объявлений, и всё это время кнопка стоит на «Записываем…». Для
  // пишущего и то и другое выглядит одинаково — как потерянная запись,
  // которую надо написать второй раз.
  const [fresh, setFresh] = useState<ActivityRow[]>([]);

  const [state, formAction, pending] = useActionState<ActivityResult, FormData>(
    async (_p, fd) => {
      const result = await addActivity(fd);
      if (!result.error && result.added) {
        setFresh((list) => [{
          ...result.added!,
          done: false,
          done_at: null,
          mine: true,
          overdue: false,
        }, ...list]);
        // Форма чистится здесь же: оставшийся текст и выбранный файл
        // тоже читаются как «не отправилось».
        formRef.current?.reset();
        setPicked(0);
        // Текст и отметки живут в состоянии, и reset() их не трогает:
        // без этого следующая запись ушла бы с теми же отметками, и
        // коллега получил бы второй раз то, на что уже ответил.
        setBody('');
        setMentioned([]);
        setPicking(false);
        setWide(false);
        setKind('note');
        setDue('');
      }
      return result;
    },
    { error: null },
  );
  const [kind, setKind] = useState('note');
  const [due, setDue] = useState('');
  // Форма свёрнута до поля, пока в неё не встали: целиком она занимала
  // пол-экрана и отодвигала ленту, ради которой карточку открывают.
  const [wide, setWide] = useState(false);
  const [body, setBody] = useState('');
  const [mentioned, setMentioned] = useState<Colleague[]>([]);
  const [picking, setPicking] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  // Сколько файлов выбрано — подписью на кнопке: спрятанное поле иначе
  // не даёт понять, прикрепилось ли что-нибудь.
  const [picked, setPicked] = useState(0);

  /* ЧТО ПОКАЗЫВАТЬ В ЛЕНТЕ.
   *
   * После переноса истории из Битрикса у восьми объектов из тридцати
   * восьми с разговорами набралось по полсотни звонков, у одного — сто
   * двадцать четыре. В общей ленте заметка трёхмесячной давности
   * оказывалась под ними всеми: объединение, которое должно было
   * помочь, похоронило бы то немногое, что агент написал руками.
   *
   * Поэтому ленту можно сузить. По умолчанию «всё» — порядок событий и
   * есть то, ради чего ленту объединяли; «записи» достаёт написанное
   * людьми, «звонки» — разговоры. Ничего не прячется навсегда, это
   * взгляд, а не фильтр данных. */
  const [show, setShow] = useState<'all' | 'acts' | 'calls'>('all');

  // Свежие записи идут первыми и не дублируются с теми, что приехали со
  // страницы после её следующей загрузки.
  const seen = new Set(rows.map((r) => r.id));
  // Закреплённое и исправленное — тоже из ответа, поверх пришедшего.
  const [notes, setNotes] = useState<Record<string, NoteChange>>({});
  const onNote = (id: string, n: NoteChange) => setNotes((m) => ({ ...m, [id]: n }));
  const everything = [...fresh.filter((r) => !seen.has(r.id)), ...rows]
    .map((r) => (notes[r.id] ? { ...r, ...notes[r.id] } : r));

  // Закреплённое стоит над лентой и в ней не повторяется.
  const pinned = everything.filter((r) => r.pinned_at)
    .sort((x, y) => (x.pinned_at! < y.pinned_at! ? 1 : -1));
  // Дела впереди ленты: что предстоит, важнее того, что было, а в ленте
  // задача на завтра терялась под звонками прошлого месяца.
  const ahead = calls ? everything.filter((r) => isTask(r.kind) && !r.done && !r.pinned_at)
    .sort((x, y) => ((x.due_at ?? '') < (y.due_at ?? '') ? -1 : 1)) : [];
  const mine = everything.filter((r) => !r.pinned_at && !ahead.includes(r));
  const snap = useGlide('.ahead', ahead.map((r) => r.id).join());

  // Лента одна на карточку объекта и заявки, а номера в них разных людей.
  const whose = entityType === 'object' ? 'этого объекта' : 'этого клиента';

  const open = mine.filter((r) => !r.done);
  const done = mine.filter((r) => r.done);

  // Общая лента: записи и звонки вперемешку, новое сверху. Выполненные
  // задачи здесь же — они часть того, что происходило, а не отдельный
  // раздел внизу страницы, куда не доходят.
  const merged = calls
    ? [
      ...(show === 'calls' ? [] : mine)
        .map((a) => ({ at: a.created_at, act: a, call: null as CallRow | null })),
      ...(show === 'acts' ? [] : calls)
        .map((c) => ({ at: c.started_at, act: null as ActivityRow | null, call: c })),
    ].sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0))
    : null;

  return (
    <>
      <h2>
        {merged ? `Хронология (${merged.length + pinned.length + ahead.length})` : `Активности (${open.length + pinned.length})`}
      </h2>

      {/* Над формой, а не под ней: «внесли задаток» должно быть видно
          сразу, как открыли карточку. */}
      {pinned.length > 0 ? (
        <section className="pins" aria-label="Закреплено">
          {pinned.map((a) => <Row key={a.id} a={a} onNote={onNote} />)}
        </section>
      ) : null}

      {calls ? (
        <section className="ahead" aria-label="Что нужно сделать" onSubmit={snap}>
          <h3>Что нужно сделать</h3>
          {ahead.map((a) => <Row key={a.id} a={a} colleagues={colleagues} />)}
          <div className="ahead-steps">
            {ahead.length === 0 ? <p>Следующий шаг не поставлен. Что дальше?</p> : null}
            {STEPS.filter((x) => !x.only || x.only === entityType).map((x) => (
              <button key={x.title} type="button" className="ghost" onClick={() => {
                setKind(x.kind);
                setDue(tomorrowAt(x.hour));
                // Набранное не затираем: шаг выбирают и посреди заметки.
                setBody((t) => (t.trim() ? t : x.body));
                setWide(true);
                bodyRef.current?.focus();
              }}>{x.title}</button>
            ))}
          </div>
        </section>
      ) : null}

      <form ref={formRef} action={formAction} className="stack card act-form"
            data-wide={wide || undefined} onFocus={() => setWide(true)} onSubmit={snap}>
        <input type="hidden" name="entity_type" value={entityType} />
        <input type="hidden" name="entity_id" value={entityId} />

        <div className="inline">
          <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}
                  aria-label="Тип активности">
            {Object.entries(KIND_RU).map(([v, t]) => (
              <option key={v} value={v}>{t}</option>
            ))}
          </select>
          {/* Срок осмысленен для задач и назначенных показов. */}
          {kind === 'task' || kind === 'showing' ? (
            <input name="due_at" type="datetime-local" aria-label="Срок"
                   value={due} onChange={(e) => setDue(e.target.value)} />
          ) : null}
          {/* Поставить на коллегу можно задачу и показ. Заметку и звонок —
              нет: это запись о том, что сделал ТЫ, и приписать её другому
              значило бы сочинять за него историю. */}
          {(kind === 'task' || kind === 'showing') && colleagues.length > 0 ? (
            <select name="agent_id" defaultValue="" aria-label="На кого">
              <option value="">на себя</option>
              {colleagues.map((c) => (
                <option key={c.id} value={c.id}>{c.full_name}</option>
              ))}
            </select>
          ) : null}
        </div>

        {/* ОТМЕТКА КОЛЛЕГИ. Открывается с «@» прямо в тексте — так уже
            писали руками, когда никакой отметки не было, и привычку
            стоит не ломать, а довести до дела. Кнопка рядом для тех,
            кто про «@» не знает: приём, о котором нельзя догадаться,
            существует только для того, кто о нём слышал. */}
        <textarea ref={bodyRef} name="body" rows={2} value={body}
                  onChange={(e) => {
                    setBody(e.target.value);
                    const at = e.target.value.slice(0, e.target.selectionStart ?? 0);
                    if (at.endsWith('@')) setPicking(true);
                  }}
                  aria-label="Текст записи"
                  placeholder={wide ? 'что произошло или что нужно сделать' : 'Написать заметку или задачу…'} />

        {mentioned.map((m) => (
          <input key={m.id} type="hidden" name="mentions" value={m.id} />
        ))}

        {colleagues.length > 0 ? (
          <div className="mention-box">
            <button type="button" className="linklike"
                    onClick={() => setPicking((v) => !v)}>
              @ отметить коллегу
            </button>

            {mentioned.length > 0 ? (
              <span className="mention-chips">
                {mentioned.map((m) => (
                  <button key={m.id} type="button" className="chip"
                          title="Убрать отметку"
                          onClick={() => setMentioned((p) => p.filter((x) => x.id !== m.id))}>
                    {m.full_name} ×
                  </button>
                ))}
              </span>
            ) : null}

            {picking ? (
              <div className="pickhits">
                {colleagues
                  .filter((c) => !mentioned.some((m) => m.id === c.id))
                  .map((c) => (
                    <button key={c.id} type="button"
                            onClick={() => {
                              setMentioned((p) => [...p, c]);
                              setPicking(false);
                              // Имя дописывается в текст: запись должна
                              // читаться и через год, когда отметки
                              // станут строчкой в журнале.
                              setBody((t) => (t.endsWith('@') ? t : `${t}${t && !t.endsWith(' ') ? ' ' : ''}@`)
                                + `${c.full_name}, `);
                              bodyRef.current?.focus();
                            }}>
                      {c.full_name}
                    </button>
                  ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {mentioned.length > 0 ? (
          <p className="key">
            Уйдёт в Telegram: {mentioned.map((m) => m.full_name).join(', ')}.
            У кого бот не привязан — увидит отметку в карточке.
          </p>
        ) : null}

        {/* Файл выбирается вместе с записью и уезжает тем же
            отправлением: снимок переписки и строка о ней — это одно
            событие, и разносить их по двум шагам значит получать записи
            без снимков и снимки без объяснения.

            Поле спрятано внутрь подписи: голая кнопка браузера рисуется
            его собственным видом и выглядела среди наших полей чужой. */}
        <label className="file-pick">
          <input type="file" name="files" multiple accept="image/*"
                 aria-label="Файлы и снимки"
                 onChange={(e) => setPicked(e.target.files?.length ?? 0)} />
          {picked > 0 ? `Выбрано файлов: ${picked}` : 'Прикрепить снимок или файл'}
        </label>

        <label className="check">
          <input type="checkbox" name="is_private" /> только для себя
        </label>
        {/* Правило про телефоны — видно всегда: это инвариант 4, и
            нарушить его можно одной строкой. Объяснение, кто и почему
            прочтёт запись, — под щелчком: пятью строками над лентой оно
            отодвигало саму ленту, ради которой сюда приходят. */}
        <p className="key act-rule">
          <strong>Не пишите в общую запись телефон клиента или собственника.</strong>
        </p>
        <details className="act-why">
          <summary>Кто увидит запись?</summary>
          <p className="key">
            По умолчанию запись и её файлы видят агенты вашего агентства — те,
            чьё агентство подтверждено админом, — и сам админ. Отметьте «только
            для себя», и её не увидит никто, кроме вас и админа. Агенту чужого
            агентства запись не видна в любом случае.
          </p>
        </details>

        <div className="actions">
          <button type="submit" disabled={pending}>
            {pending ? 'Записываем…' : 'Записать'}
          </button>
          <button type="button" className="ghost" onClick={() => setWide(false)}>Свернуть</button>
        </div>
        {state.error ? <p className="error">{state.error}</p> : null}
      </form>

      {callsNote ? <p className="key">{callsNote}</p> : null}

      {calls && !callsNote ? (
        <div className="feed-pick" role="group" aria-label="Что показывать">
          {([
            ['all', `всё (${mine.length + calls.length})`],
            ['acts', `заметки и задачи (${mine.length})`],
            ['calls', `звонки (${calls.length})`],
          ] as const).map(([v, title]) => (
            <button key={v} type="button" aria-pressed={show === v}
                    onClick={() => setShow(v)}>
              {title}
            </button>
          ))}
        </div>
      ) : null}

      {/* Честность счётчика. Карточка берёт последние полсотни
          разговоров — у иного собственника их сто двадцать четыре, и
          тянуть все на карточку незачем. Но «звонки (50)» без этой
          строки читалось бы как «всего их пятьдесят». */}
      {moreCalls ? (
        <p className="key" style={{ marginTop: -6, marginBottom: 12 }}>
          Показаны последние {calls?.length} разговоров — их больше.
        </p>
      ) : null}

      {merged ? (
        merged.length === 0 ? (pinned.length > 0 && show !== 'calls' ? null :
          <p className="empty">
            {show === 'acts' || callsNote ? 'Записей пока нет — их заводят здесь, формой выше.'
              : show === 'calls' ? `Звонков по номерам ${whose} нет.`
                : `Пока ничего не происходило: ни записей, ни звонков по номерам ${whose}. `
                  + 'Запись заводят здесь, звонки появляются сами.'}
          </p>
        ) : (
          /* Лента с направляющей: события нанизаны на одну линию, у
             каждого своя засечка. Порядок виден краем глаза, не читая
             дат, — а именно за порядком сюда и приходят. */
          <Feed events={merged} colleagues={colleagues} onNote={onNote} />
        )
      ) : (
        <>
          {open.length === 0 && done.length === 0 && pinned.length === 0 ? (
            <p className="empty">Записей пока нет.</p>
          ) : null}

          {open.map((a) => <Row key={a.id} a={a} colleagues={colleagues} onNote={onNote} />)}

          {done.length > 0 ? (
            <>
              <h2>Выполнено ({done.length})</h2>
              {done.map((a) => <Row key={a.id} a={a} />)}
            </>
          ) : null}
        </>
      )}
    </>
  );
}

export { Row as ActivityRowView };
