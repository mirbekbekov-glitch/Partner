'use client';

import { useState } from 'react';
import { MAX_REPLY } from '@/lib/threads/reply';
import { requeueOne, resolveOne, saveReply, sendOne, skipOne } from './actions';

/**
 * Один пост в очереди: что человек написал и что мы собираемся ответить.
 *
 * Пока ответ в очереди, его текст можно переписать здесь же. Заготовка
 * знает про пост только вид сделки и вид объекта, а под постом читают
 * ответ целиком — поэтому последнее слово за человеком.
 *
 * Текст поста показывается ЦЕЛИКОМ, а не первой строкой: решение
 * «отвечать или нет» принимается по тексту, и обрезанный текст превращает
 * проверку в угадывание. Заготовленный ответ — тот самый, который уйдёт:
 * он взят из базы, а не собран заново для показа.
 */
export function PostRow({ post, done }: {
  post: {
    id: string;
    permalink: string | null;
    author: string | null;
    body: string;
    lang: string;
    deal: string;
    kind: string | null;
    score: number;
    reply_text: string | null;
    state: string;
    reason: string | null;
    replied_at: string | null;
  };
  done?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState(post.reply_text ?? '');
  const [saved, setSaved] = useState(false);

  // Непохожесть на сохранённое, а не отдельный признак «правил»: иначе
  // правка, возвращённая обратно руками, так и считалась бы правкой.
  const dirty = text.trim() !== (post.reply_text ?? '').trim();

  async function save() {
    setBusy(true); setError(null);
    const r = await saveReply(post.id, text);
    setError(r.error);
    setSaved(r.error === null);
    setBusy(false);
  }

  async function act(what: 'send' | 'skip' | 'requeue') {
    // Несохранённая правка не уходит молча: под пост отправится текст из
    // базы, и человек должен узнать об этом до отправки, а не после.
    if (what === 'send' && dirty) {
      setError('Сначала сохраните текст — отправляется тот, что сохранён.');
      return;
    }
    if (what === 'send' && !confirm('Отправить этот ответ? Отменить отправку нельзя.')) return;
    setBusy(true); setError(null);

    const r = what === 'send'
      ? await sendOne(post.id)
      : what === 'skip' ? await skipOne(post.id) : await requeueOne(post.id);

    const problem = 'error' in r ? r.error : (r.ok ? null : r.text);
    setError(problem);
    setBusy(false);
  }

  async function resolve(appeared: boolean) {
    if (!confirm(appeared
      ? 'Вы открыли пост и увидели под ним наш ответ?'
      : 'Вы открыли пост и ответа под ним НЕТ? Пост вернётся в очередь.')) return;

    setBusy(true); setError(null);
    setError((await resolveOne(post.id, appeared)).error);
    setBusy(false);
  }

  return (
    <div className="card stack">
      <p className="row">
        <span className="key">
          {post.author ? `@${post.author}` : 'автор неизвестен'} · {DEAL[post.deal] ?? post.deal}
          {post.kind ? ` · ${KIND[post.kind] ?? post.kind}` : ''} · {post.lang === 'ky' ? 'кыргызский' : 'русский'}
          {done ? '' : ` · вес ${post.score}`}
        </span>
        {post.permalink
          ? <a href={post.permalink} target="_blank" rel="noreferrer">Открыть пост</a>
          : null}
      </p>

      <p style={{ whiteSpace: 'pre-wrap' }}>{post.body}</p>

      {/* Подпись отдельной строкой: рядом с ответом она слипалась с его
          первым словом, а ответ бывает в несколько строк. */}
      {post.reply_text && post.state !== 'queued' ? (
        <>
          <p className="key">Наш ответ</p>
          <p style={{ whiteSpace: 'pre-wrap' }}>{post.reply_text}</p>
        </>
      ) : null}

      {post.state === 'queued' ? (
        <div className="stack">
          <label className="key" htmlFor={`reply-${post.id}`}>Наш ответ</label>
          <textarea
            id={`reply-${post.id}`}
            value={text}
            rows={5}
            maxLength={MAX_REPLY}
            disabled={busy}
            onChange={(e) => { setText(e.target.value); setSaved(false); }}
          />
          <p className="key">
            {text.trim().length} из {MAX_REPLY} символов
            {dirty ? ' · не сохранено' : saved ? ' · сохранено' : ''}
          </p>
          {dirty ? (
            <div className="row" style={{ gap: '.5rem' }}>
              <button type="button" onClick={save} disabled={busy || !text.trim()}>
                Сохранить текст
              </button>
              <button
                type="button"
                onClick={() => { setText(post.reply_text ?? ''); setError(null); }}
                disabled={busy}
              >
                Вернуть прежний
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {post.reason ? <p className="error">{post.reason}</p> : null}
      {post.replied_at ? <p className="key">Отправлено {post.replied_at.slice(0, 16).replace('T', ' ')}</p> : null}

      {post.state === 'queued' ? (
        <div className="row" style={{ gap: '.5rem' }}>
          <button type="button" onClick={() => act('send')} disabled={busy}>
            {busy ? 'Отправляем…' : 'Ответить'}
          </button>
          <button type="button" onClick={() => act('skip')} disabled={busy}>
            Пропустить
          </button>
        </div>
      ) : null}

      {/*
        Неясный случай: площадка приняла заготовку, а подтверждения не
        дала. Ответ мог появиться под постом, а мог и нет, и повторять
        нельзя — поэтому здесь не «вернуть в очередь», а вопрос человеку,
        который откроет пост и посмотрит.
      */}
      {post.state === 'unclear' ? (
        <div className="stack">
          <p className="error">
            Неизвестно, появился ли наш ответ под этим постом. Откройте
            пост и посмотрите — повторная отправка вслепую поставила бы
            второй ответ.
          </p>
          <div className="row" style={{ gap: '.5rem' }}>
            <button type="button" onClick={() => resolve(true)} disabled={busy}>
              Ответ стоит
            </button>
            <button type="button" onClick={() => resolve(false)} disabled={busy}>
              Ответа нет — вернуть в очередь
            </button>
          </div>
        </div>
      ) : null}

      {post.state === 'failed' || post.state === 'skipped' ? (
        <div>
          <button type="button" onClick={() => act('requeue')} disabled={busy}>
            Вернуть в очередь
          </button>
        </div>
      ) : null}

      {error ? <p className="error">{error}</p> : null}
    </div>
  );
}

const DEAL: Record<string, string> = {
  sale: 'продаёт', buy: 'покупает', rent_out: 'сдаёт', rent_want: 'снимает', unknown: 'неясно',
};

const KIND: Record<string, string> = {
  flat: 'квартира', room: 'комната', house: 'дом', land: 'участок', commercial: 'коммерческое',
};
