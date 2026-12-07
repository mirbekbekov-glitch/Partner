'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import type { ProofView } from '@/lib/db/proofs';

/**
 * Переписки, где клиент или собственник согласился работать с нами.
 *
 * Снимок — это доказательство, а не иллюстрация: поэтому у каждого есть
 * подпись «о чём он» и видно, кто и когда загрузил. Без подписи через
 * месяц никто не вспомнит, согласие это на эксклюзив, на комиссию или на
 * показ.
 *
 * Удаляет только админ — решение владельца: доказательство не должен
 * стирать тот, кому оно невыгодно. У остальных кнопки нет вовсе, а не
 * «есть, но ругается»: кнопка, которая всегда отказывает, — это обещание,
 * которого интерфейс не держит.
 */
export function Proofs({
  entityType, entityId, proofs, isAdmin,
}: {
  entityType: 'object' | 'requirement';
  entityId: string;
  proofs: ProofView[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.set('entity_type', entityType);
      body.set('entity_id', entityId);
      body.set('note', note);
      body.set('file', file);

      const res = await fetch('/api/proofs', { method: 'POST', body });
      if (!res.ok) {
        const data = await res.json().catch(() => null) as { error?: string } | null;
        setError(data?.error ?? 'Не вышло загрузить.');
        return;
      }
      setNote('');
      if (fileRef.current) fileRef.current.value = '';
      router.refresh();
    } catch {
      setError('Не вышло загрузить. Проверьте связь и попробуйте ещё раз.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!window.confirm('Удалить переписку? Восстановить её будет нечем.')) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/proofs?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null) as { error?: string } | null;
        setError(data?.error ?? 'Не вышло удалить.');
        return;
      }
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h2>Переписки и согласия</h2>
      <p className="key">
        Снимки, где клиент или собственник согласился работать с нами. Видят
        только агенты агентства и админ — наружу они не уходят никогда.
      </p>

      {proofs.length > 0 ? (
        <ul className="proof-list">
          {proofs.map((p) => (
            <li key={p.id} className="proof-item">
              <a href={`/proofs/${p.id}`} target="_blank" rel="noreferrer"
                 className="proof-thumb">
                {/* Снимок отдаётся тем же маршрутом, что и открывается по
                    щелчку: отдельной миниатюры у переписок нет — их
                    единицы, и читать их всё равно придётся целиком. */}
                <img src={`/proofs/${p.id}`} alt={p.note ?? 'Снимок переписки'} />
              </a>
              <div className="proof-body">
                <p className="proof-note">{p.note || 'Без подписи'}</p>
                <p className="key">
                  {p.uploaded_by_name ?? 'агент'} ·{' '}
                  {new Date(p.created_at).toLocaleDateString('ru-RU')}
                </p>
                {isAdmin ? (
                  <button type="button" className="ghost" disabled={busy}
                          onClick={() => remove(p.id)}>
                    Удалить
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="proof-add">
        <label className="key" htmlFor={`proof-note-${entityId}`}>О чём переписка</label>
        <input id={`proof-note-${entityId}`} type="text" value={note}
               onChange={(e) => setNote(e.target.value)}
               placeholder="согласие собственника на эксклюзив" />

        <input ref={fileRef} type="file" accept="image/*" disabled={busy}
               onChange={(e) => {
                 const file = e.target.files?.[0];
                 if (file) void upload(file);
               }} />
        {busy ? <p className="key">Загружаем…</p> : null}
        {error ? <p className="warn">{error}</p> : null}
      </div>
    </div>
  );
}
