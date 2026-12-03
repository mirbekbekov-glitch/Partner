'use client';

import { useState } from 'react';
import { publishNow, scanNow, toggleAutopost } from './actions';

/**
 * Три рычага: поиск, отправка очереди и самостоятельная работа.
 *
 * Поиск и отправка — разные кнопки, а не одна «запустить». Поиск
 * безвреден: он читает чужие посты и наполняет очередь. Отправка пишет
 * людям и неотменяема. Объединить их одной кнопкой значило бы спрятать
 * второе за первым.
 *
 * У переключателя самостоятельной работы спрашивается подтверждение —
 * единственное на странице. Включение означает, что площадка начнёт
 * отвечать людям без человека, и нажать такое случайно нельзя.
 */
export function Controls({ autopost, queued }: { autopost: boolean; queued: number }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);

  async function search() {
    setBusy('scan'); setSaid(null);
    setSaid(await scanNow());
    setBusy(null);
  }

  async function send() {
    if (!confirm(`Отправить ответы под постами из очереди (до 15 за раз)? Отменить отправку нельзя.`)) return;
    setBusy('send'); setSaid(null);
    setSaid(await publishNow());
    setBusy(null);
  }

  async function flip() {
    const on = !autopost;
    if (on && !confirm(
      'Включить самостоятельную отправку? Площадка будет сама отвечать под новыми постами '
      + 'раз в сутки, до 100 ответов в день. Отменить уже отправленные ответы нельзя.',
    )) return;

    setBusy('flip'); setSaid(null);
    const r = await toggleAutopost(on);
    setSaid(r.error ? { ok: false, text: r.error } : {
      ok: true,
      text: on ? 'Самостоятельная отправка включена.' : 'Самостоятельная отправка выключена.',
    });
    setBusy(null);
  }

  return (
    <div className="stack">
      <div className="row" style={{ gap: '.5rem', flexWrap: 'wrap' }}>
        <button type="button" onClick={search} disabled={busy !== null}>
          {busy === 'scan' ? 'Ищем…' : 'Искать посты сейчас'}
        </button>
        <button type="button" onClick={send} disabled={busy !== null || queued === 0}>
          {busy === 'send' ? 'Отправляем…' : `Отправить из очереди (${queued})`}
        </button>
        <button type="button" onClick={flip} disabled={busy !== null}>
          {busy === 'flip'
            ? 'Меняем…'
            : autopost ? 'Выключить самостоятельную отправку' : 'Включить самостоятельную отправку'}
        </button>
      </div>

      {said ? <p className={said.ok ? 'key' : 'error'}>{said.text}</p> : null}
    </div>
  );
}
