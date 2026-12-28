'use client';

import { useState } from 'react';
import { MAX_REPLY } from '@/lib/threads/reply';
import { extractFields, fieldsLine } from '@/lib/threads/extract';
import { markByHand, requeueOne, resolveOne, saveReply, sendOne, skipOne } from './actions';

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
    by_hand?: number;
    tag?: string | null;
  };
  done?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState(post.reply_text ?? '');
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  const fields = extractFields(post.body, post.deal);
  const line = fieldsLine(fields);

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

  // Ответ руками: человек открывает пост, вставляет текст и отправляет
  // сам. Текст кладём в буфер обмена, чтобы не пришлось выделять мышью
  // многострочный ответ со ссылками.
  async function copyReply() {
    try {
      await navigator.clipboard.writeText(text || post.reply_text || '');
      setCopied(true);
    } catch {
      setError('Браузер не дал скопировать — выделите текст и скопируйте сами.');
    }
  }

  async function answered() {
    if (!confirm('Вы отправили этот ответ под постом сами?')) return;
    setBusy(true); setError(null);
    setError((await markByHand(post.id)).error);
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
        {/* Метка поста: по ней в ленте заявок видно, с какого поста
            пришёл человек. Без неё метка в заявке была бы кодом без
            хозяина. */}
        {post.tag ? <span className="key">метка th-{post.tag}</span> : null}
        {post.permalink
          ? <a href={post.permalink} target="_blank" rel="noreferrer">Открыть пост</a>
          : null}
      </p>

      {/* Поля объявления — разбор из текста, при показе. Строка над
          текстом: по ней агент решает, читать ли пост целиком. Телефоны
          ссылками, чтобы с телефона звонить нажатием. */}
      {line ? <p><strong>{line}</strong></p> : null}
      {fields.phones.length ? (
        <p className="row" style={{ gap: '.75rem' }}>
          {fields.phones.map((ph) => (
            <a key={ph} href={`tel:${ph}`}>{ph.replace(/^\+996(\d{3})(\d{3})(\d{3})$/, '0$1 $2 $3')}</a>
          ))}
        </p>
      ) : null}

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

      {/* Причина красным — только когда это и вправду беда. У
          отправленного поста в этой же строке стоит «отвечено руками»:
          красным она читалась бы как сбой, хотя это нормальный исход. */}
      {post.reason ? (
        <p className={post.state === 'replied' ? 'key' : 'error'}>{post.reason}</p>
      ) : null}
      {/* «Отправлено» у ответа, который ставил человек, звучало бы как
          заслуга площадки. Пишем то, что было на самом деле. */}
      {post.replied_at ? (
        <p className="key">
          {post.by_hand ? 'Ответ поставлен руками' : 'Отправлено'}{' '}
          {post.replied_at.slice(0, 16).replace('T', ' ')}
        </p>
      ) : null}

      {/*
        Пост, добавленный ссылкой, площадка через API отвечать не даёт:
        её id такого поста мы не знаем. Поэтому здесь не «Ответить», а то,
        что действительно работает: открыть, скопировать, отправить
        самому — и сказать нам, что ответ поставлен.
      */}
      {post.state === 'queued' && post.by_hand ? (
        <div className="stack">
          <p className="key">
            Ответ под этим постом ставится руками: площадка не дала его id,
            а без него отправить ответ через API нельзя.
          </p>
          <div className="row" style={{ gap: '.5rem' }}>
            <button type="button" onClick={copyReply} disabled={busy}>
              {copied ? 'Скопировано' : 'Скопировать ответ'}
            </button>
            <button type="button" onClick={answered} disabled={busy}>
              Я ответил — отметить
            </button>
            <button type="button" onClick={() => act('skip')} disabled={busy}>
              Пропустить
            </button>
          </div>
        </div>
      ) : null}

      {post.state === 'queued' && !post.by_hand ? (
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
