'use client';

import { useActionState } from 'react';
import { reactOnOffer, type OfferReactResult } from '../../../offer-actions';
import { t, type Lang } from '@/lib/i18n';

/**
 * Две кнопки под объектом в КП: подходит или нет.
 *
 * Ответ сохраняется сразу, без «отправить»: клиент листает подборку и
 * отмечает по ходу, а не заполняет форму. Нажатие по уже выбранному
 * ответу снимает его — передумать можно, и для этого не нужно звонить
 * агенту.
 */
export function Reactions({
  lang, token, itemId, reaction,
}: {
  lang: Lang;
  token: string;
  itemId: string;
  reaction: 'liked' | 'rejected' | null;
}) {
  const d = t(lang);
  const [state, action, pending] = useActionState<OfferReactResult, FormData>(
    async (_prev, fd) => reactOnOffer(fd), { error: null },
  );

  const button = (value: 'liked' | 'rejected', label: string) => {
    const on = reaction === value;
    return (
      <form action={action} style={{ display: 'inline' }}>
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="item" value={itemId} />
        {/* Повторное нажатие снимает ответ: пустое значение слой доступа
            понимает как «ответа нет». */}
        <input type="hidden" name="reaction" value={on ? '' : value} />
        <button type="submit" disabled={pending}
                className={`kp-react kp-${value}${on ? ' is-on' : ''}`}
                aria-pressed={on}>
          {label}
        </button>
      </form>
    );
  };

  return (
    <div className="kp-acts">
      {button('liked', d.kpLiked)}
      {button('rejected', d.kpRejected)}
      {state.error ? <span className="warn">{state.error}</span> : null}
    </div>
  );
}
