'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

export type Stage = {
  key: string;
  title: string;
  /** Ставится ли этап руками сейчас. Считает страница: у объекта с
   *  действующим договором ручные — договорные, без договора — ранние. */
  movable: boolean;
  /** Спросить перед переводом. Для шагов, которые значат больше, чем
   *  колонку на доске: подтверждение договора — это «документ у меня на
   *  руках», и случайный щелчок по нему выпускает объект на витрину. */
  confirm?: string;
  /** Чем объяснить, что этап сейчас не ставится щелчком. */
  hint?: string;
};

/**
 * ПОЛОСА ЭТАПОВ — сразу под заголовком карточки.
 *
 * Где объект или заявка в воронке, раньше было видно только на доске: в
 * самой карточке этап не показывался вовсе, и чтобы сдвинуть его, надо
 * было уходить на доску и искать карточку там. Теперь этап — первое, что
 * видно после названия, и переключается щелчком.
 *
 * Правила те же, что у доски, и проверяет их сервер, а не эта полоса:
 * руками ставятся только этапы до договора (у объекта) и до сделки (у
 * заявки). Остальные показаны, но не нажимаются — их ставит документ, и
 * подсказка говорит об этом прямо, а не молча отказывает.
 *
 * Если текущий этап сам не «ручной» (договор уже есть, заявка в сделке),
 * двигать нельзя ни в какую сторону: иначе щелчок по «Обзвону» отменял
 * бы подписанный договор.
 */
export function StageBar({
  stages,
  current,
  offLabel,
  id,
  field,
  action,
  canMove,
}: {
  stages: Stage[];
  current: string;
  /** Подпись, когда текущее состояние вне полосы: «потерян», «закрыта». */
  offLabel?: string | null;
  id: string;
  field: 'stage' | 'status';
  action: (fd: FormData) => Promise<{ error: string | null }>;
  canMove: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const at = stages.findIndex((s) => s.key === current);
  const currentMovable = at >= 0 && stages[at].movable;

  const go = (key: string, ask?: string) => {
    if (ask && !window.confirm(ask)) return;
    setError(null);
    const fd = new FormData();
    fd.set('id', id);
    fd.set(field, key);
    start(async () => {
      const r = await action(fd);
      if (r.error) setError(r.error);
      else router.refresh();
    });
  };

  return (
    <div className="stage-wrap">
      {offLabel ? <p className="warn" style={{ margin: '0 0 6px' }}>{offLabel}</p> : null}
      <ol className="stage-bar" aria-label="Этап" data-busy={pending ? 'true' : undefined}>
        {stages.map((s, i) => {
          const state = at < 0 ? 'todo' : i < at ? 'done' : i === at ? 'current' : 'todo';
          const clickable = canMove && currentMovable && s.movable && s.key !== current;
          return (
            <li key={s.key} data-state={state}>
              {clickable ? (
                <button type="button" disabled={pending} onClick={() => go(s.key, s.confirm)}
                  title={`Перевести в «${s.title}»`}>
                  {s.title}
                </button>
              ) : (
                <span
                  aria-current={state === 'current' ? 'step' : undefined}
                  title={!s.movable && s.key !== current
                    ? (s.hint ?? 'Этот этап ставит документ, а не щелчок')
                    : undefined}
                >
                  {s.title}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {error ? <p className="warn">{error}</p> : null}
    </div>
  );
}
