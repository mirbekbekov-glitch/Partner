'use client';

import { useActionState } from 'react';
import { decidePrice, type DecideResult } from '../../../price-actions';
import { t, type Lang } from '@/lib/i18n';

/**
 * Две кнопки под предложением: согласен или нет.
 *
 * Без формы с полями и без «отправить»: собственнику задан один вопрос,
 * и ответ на него — одно нажатие. Всё, что сложнее, он отложит «на
 * потом» и позвонит агенту, а значит согласие опять останется словами.
 */
export function Decide({ lang, token }: { lang: Lang; token: string }) {
  const d = t(lang);
  const [state, action, pending] = useActionState<DecideResult, FormData>(
    async (_prev, fd) => decidePrice(fd), { error: null },
  );

  const button = (decision: 'approved' | 'declined', label: string, cls: string) => (
    <form action={action} style={{ display: 'inline' }}>
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="decision" value={decision} />
      <button type="submit" disabled={pending} className={cls}>{label}</button>
    </form>
  );

  return (
    <div className="cena-acts">
      {button('approved', d.cenaYes, 'cena-yes')}
      {button('declined', d.cenaNo, 'cena-no')}
      {pending ? <span className="key">{d.cenaWait}</span> : null}
      {state.error ? <span className="warn">{d.cenaFail}</span> : null}
    </div>
  );
}
