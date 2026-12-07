'use client';

import { useActionState } from 'react';
import { objectAction, type FormResult } from './form-actions';

/**
 * Договор объекта: заключение, условия и подтверждение.
 *
 * Раньше здесь жила только комиссия (CommissionForm), а вид договора,
 * срок, ссылка на документ и галочка «договор подтверждён документом»
 * стояли в форме СОЗДАНИЯ объекта и больше нигде. Следствие было такое:
 * договор, заключённый кнопкой с карточки, навсегда оставался
 * неподтверждённым, а перезаключение ставило ту же галочку в ноль. Всё,
 * что заведено импортом или кнопкой, до «договора подтверждён» дойти не
 * могло в принципе.
 *
 * Поэтому форма одна и живёт там, где на договор смотрят, — в блоке
 * «Договор» на карточке. Без договора она его заключает, с договором —
 * правит его условия.
 *
 * Подтверждение вынесено ОТДЕЛЬНОЙ кнопкой наружу, а не спрятано
 * галочкой внутри свёрнутой формы: это самое частое действие над
 * договором и единственное, которое выпускает объект на витрину как
 * проверенный. Галочка в форме остаётся — ею подтверждение снимают, если
 * нажали по ошибке.
 */

type Props = {
  objectId: string;
  dealType: 'rent' | 'sale';
  /** Действующий договор, если он есть. Пусто — форма заключает новый. */
  mandate: {
    id: string;
    kind: string;
    valid_to: string | null;
    document_url: string | null;
    contract_confirmed: boolean;
    /** Нынешний процент комиссии. Пусто — работает базовое правило. */
    commission_percent: number | null;
    partner_rate: number | null;
  } | null;
};

/** Проценты в поле ввода пишутся запятой: так их пишут и в договоре. */
const dec = (n: number | null | undefined) =>
  (n === null || n === undefined ? '' : String(n).replace('.', ','));

export function MandateForm({ objectId, dealType, mandate }: Props) {
  const [state, action, pending] = useActionState<FormResult, FormData>(
    async (_prev, fd) => objectAction(fd),
    { error: null },
  );
  const [okState, okAction, confirming] = useActionState<FormResult, FormData>(
    async (_prev, fd) => objectAction(fd),
    { error: null },
  );

  const rent = dealType === 'rent';

  return (
    <>
      {/* Подтверждение — своей формой, РЯДОМ со свёрнутой, а не внутри
          неё: вложенный <form> невалиден, и проверка форм его ловит. */}
      {mandate && !mandate.contract_confirmed ? (
        <form
          action={okAction}
          className="inline"
          style={{ marginTop: 6 }}
          onSubmit={(e) => {
            if (!window.confirm(
              'Подтвердить договор? Это значит, что подписанный договор '
              + 'с собственником есть на руках.',
            )) e.preventDefault();
          }}
        >
          <input type="hidden" name="id" value={objectId} />
          <input type="hidden" name="what" value="contract_terms" />
          <input type="hidden" name="mandate_id" value={mandate.id} />
          <input type="hidden" name="contract_confirmed" value="on" />
          <button type="submit" disabled={confirming}>
            {confirming ? 'Подтверждаем…' : 'Подтвердить договор'}
          </button>
        </form>
      ) : null}
      {okState.error ? <p className="warn">{okState.error}</p> : null}

      <details className="more terms">
        <summary>{mandate ? 'Изменить условия договора' : 'Заключить договор'}</summary>
        <form action={action} className="terms-form">
          <input type="hidden" name="id" value={objectId} />
          <input type="hidden" name="deal_type" value={dealType} />
          <input
            type="hidden"
            name="what"
            value={mandate ? 'contract_terms' : 'create_mandate'}
          />
          {mandate ? <input type="hidden" name="mandate_id" value={mandate.id} /> : null}

          <div className="field s1">
            <label className="key" htmlFor="mandate_kind">Вид договора</label>
            <select id="mandate_kind" name="mandate_kind"
                    defaultValue={mandate?.kind ?? 'non_exclusive'}>
              <option value="non_exclusive">неэксклюзив</option>
              <option value="exclusive">эксклюзив</option>
            </select>
          </div>

          <div className="field s1">
            <label className="key" htmlFor="mandate_valid_to">Срок до</label>
            <input id="mandate_valid_to" name="mandate_valid_to" type="date"
                   defaultValue={mandate?.valid_to ?? ''} />
            <p className="key">Пусто — договор без срока.</p>
          </div>

          <div className="field s1">
            <label className="key" htmlFor="commission_percent">
              Комиссия, %{rent ? ' от месяца' : ' от цены'}
            </label>
            <input id="commission_percent" name="commission_percent" type="text"
                   inputMode="decimal" defaultValue={dec(mandate?.commission_percent)}
                   placeholder={rent ? '50' : '2'} />
          </div>

          <div className="field s1">
            <label className="key" htmlFor="partner_rate">
              Партнёру, %{rent ? ' от месяца' : ' от цены'}
            </label>
            <input id="partner_rate" name="partner_rate" type="text"
                   inputMode="decimal" defaultValue={dec(mandate?.partner_rate)}
                   placeholder={rent ? '20' : '1'} />
          </div>

          <div className="field s4">
            <label className="key" htmlFor="document_url">Ссылка на документ</label>
            <input id="document_url" name="document_url" type="url"
                   defaultValue={mandate?.document_url ?? ''} />
          </div>

          <label className="check">
            <input type="checkbox" name="contract_confirmed"
                   defaultChecked={mandate?.contract_confirmed ?? false} />
            {' '}договор подтверждён документом
          </label>

          <button type="submit" disabled={pending}>
            {pending ? 'Сохраняем…' : mandate ? 'Сохранить' : 'Заключить договор'}
          </button>

          <p className="key">
            {rent
              ? 'Партнёру обычно 10–30 % месячной платы.'
              : 'Партнёру обычно 0,5–2 % от цены.'}
            {' '}Пусто — базовое правило и половина комиссии. Ноль значит ноль.
          </p>
          {state.error ? <p className="warn">{state.error}</p> : null}
        </form>
      </details>
    </>
  );
}
