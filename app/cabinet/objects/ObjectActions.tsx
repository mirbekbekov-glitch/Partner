'use client';

import { useActionState } from 'react';
import { objectAction, type FormResult } from './form-actions';

type Props = {
  objectId: string;
  dealType: 'rent' | 'sale';
  publicationState: string;
  activeMandateId: string | null;
  canEdit: boolean;
};

function Act({
  objectId,
  what,
  label,
  extra,
  confirmText,
}: {
  objectId: string;
  what: string;
  label: string;
  extra?: Record<string, string>;
  confirmText?: string;
}) {
  const [state, formAction, pending] = useActionState<FormResult, FormData>(
    async (_prev, fd) => objectAction(fd),
    { error: null },
  );

  return (
    <>
      <form
        action={formAction}
        style={{ display: 'inline' }}
        onSubmit={(e) => {
          if (confirmText && !window.confirm(confirmText)) e.preventDefault();
        }}
      >
        <input type="hidden" name="id" value={objectId} />
        <input type="hidden" name="what" value={what} />
        {Object.entries(extra ?? {}).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <button type="submit" disabled={pending} className="ghost">
          {pending ? '…' : label}
        </button>
      </form>
      {state.error ? <span className="error inline-error">{state.error}</span> : null}
    </>
  );
}

/**
 * Снятие продажи с рынка — с исходом.
 *
 * У продажи снятие это не пауза, а итог: продали мы, продал сам
 * собственник, или он передумал. Исход выбирается перед снятием и уходит
 * причиной в то же действие withdraw. Отдельная форма, а не три кнопки в
 * ряд: три «Снять…» рядом читались бы как три разных действия, а оно
 * одно — меняется только исход.
 */
function WithdrawSale({ objectId }: { objectId: string }) {
  const [state, formAction, pending] = useActionState<FormResult, FormData>(
    async (_prev, fd) => objectAction(fd),
    { error: null },
  );

  return (
    <>
      <form
        action={formAction}
        className="withdraw-sale"
        onSubmit={(e) => {
          if (!window.confirm('Снять объект с рынка? Он исчезнет из каталога и каналов.')) {
            e.preventDefault();
          }
        }}
      >
        <input type="hidden" name="id" value={objectId} />
        <input type="hidden" name="what" value="withdraw" />
        <select name="reason" defaultValue="sold_by_us" aria-label="Исход">
          <option value="sold_by_us">Продано нами</option>
          <option value="sold_by_owner">Продано собственником</option>
          <option value="taken_off">Снято собственником</option>
        </select>
        <button type="submit" disabled={pending} className="ghost">
          {pending ? '…' : 'Снять с рынка'}
        </button>
      </form>
      {state.error ? <span className="error inline-error">{state.error}</span> : null}
    </>
  );
}

export function ObjectActions({
  objectId, dealType, publicationState, activeMandateId, canEdit,
}: Props) {
  if (!canEdit) {
    return (
      <p className="key">
        Редактировать может тот, кто завёл объект, listing-агент активного мандата
        и администратор.
      </p>
    );
  }

  return (
    <div className="actions">
      {/* Без активного мандата публиковать нечего — кнопку не показываем,
          иначе она только собирала бы отказы (инвариант 1). */}
      {activeMandateId && publicationState !== 'published' ? (
        <Act objectId={objectId} what="publish" label="Опубликовать" />
      ) : null}

      {/* Снятие с рынка. У аренды это пауза: объект вернётся, когда снова
          освободится, — одна кнопка. У продажи это исход, и его выбирают:
          продали мы, продал собственник, или снято. Причина уходит в базу
          и видна в списке, чтобы снятую аренду и проданную квартиру не
          путали. */}
      {publicationState === 'published' && dealType === 'rent' ? (
        <Act
          objectId={objectId}
          what="withdraw"
          label="Снять как неактуальное"
          extra={{ reason: 'paused' }}
          confirmText="Снять аренду как неактуальную? Объект уйдёт из каталога и каналов, но вернуть его можно будет кнопкой «Опубликовать»."
        />
      ) : null}

      {publicationState === 'published' && dealType === 'sale' ? (
        <WithdrawSale objectId={objectId} />
      ) : null}

      <Act objectId={objectId} what="confirm_actual" label="Подтвердить актуальность" />

      {activeMandateId ? (
        <Act
          objectId={objectId}
          what="terminate_mandate"
          label="Расторгнуть мандат"
          extra={{ mandate_id: activeMandateId }}
          confirmText="Расторгнуть договор? Объект будет снят с публикации и со всех каналов, потому что без активного мандата он в каталоге быть не может."
        />
      ) : (
        <>
          <Act
            objectId={objectId}
            what="create_mandate"
            label="Заключить неэксклюзив"
            extra={{ mandate_kind: 'non_exclusive' }}
          />
          <Act
            objectId={objectId}
            what="create_mandate"
            label="Заключить эксклюзив"
            extra={{ mandate_kind: 'exclusive' }}
          />
        </>
      )}
    </div>
  );
}
