'use client';

import { useState } from 'react';
import { rights as askRights } from './actions';
import type { Right } from '@/lib/threads/run';

/**
 * Права токена: три запроса к площадке, по одному на каждое.
 *
 * Права выдаются один раз — при выдаче токена, — и выбрать их надо все
 * сразу. Забытое право молчит до того дня, когда в него упрётся работа:
 * поиск отвечает «нет права», а про остальные два мы не знаем ничего,
 * пока не попробуем. Этот список пробует все три разом и ничего не пишет.
 */
export function Rights() {
  const [list, setList] = useState<Right[] | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    setList(await askRights());
    setBusy(false);
  }

  return (
    <div className="stack">
      <div>
        <button type="button" onClick={run} disabled={busy}>
          {busy ? 'Спрашиваем площадку…' : 'Проверить права токена'}
        </button>
      </div>

      {list?.map((r) => (
        <p key={r.name} className="row" style={{ display: 'block' }}>
          <span className="key">{r.ok ? '✓' : '✗'} {r.name}</span>
          <span className={r.ok ? undefined : 'error'}>{r.detail}</span>
          <span className="key">{r.why}</span>
        </p>
      ))}

      {list && list.some((r) => !r.ok) ? (
        <p className="key">
          Права выдаются при выдаче токена, и добавить их задним числом
          нельзя: нужно выдать токен заново, отметив все четыре —
          threads_basic, threads_content_publish, threads_manage_replies и
          threads_keyword_search, — и вписать его здесь же, в «Доступ».
          Поиск по ЧУЖИМ постам вдобавок требует одобрения приложения у
          Meta: без него поиск с правом ищет только ваши собственные посты.
        </p>
      ) : null}
    </div>
  );
}
