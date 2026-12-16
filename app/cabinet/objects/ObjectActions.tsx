'use client';

import { useActionState } from 'react';
import { objectAction, type FormResult } from './form-actions';

type Props = {
  objectId: string;
  dealType: 'rent' | 'sale';
  publicationState: string;
  activeMandateId: string | null;
  canEdit: boolean;
  /** Кому объект принадлежит — для того, кому правка закрыта. */
  holders: string[];
  /** Чего не хватает площадкам. Спрашиваем об этом перед публикацией. */
  feedGaps: string[];
};

function Act({
  objectId,
  what,
  label,
  extra,
  confirmText,
  tone,
}: {
  objectId: string;
  what: string;
  label: string;
  extra?: Record<string, string>;
  confirmText?: string;
  /* Цвет по смыслу действия, а не по месту в ряду: «подтвердить» в
     карточке и «договор подписан» на доске — одно и то же событие, и
     выглядеть они обязаны одинаково. */
  tone?: 'ok' | 'warn' | 'info' | 'calm';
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
        <button type="submit" disabled={pending} className="ghost" data-tone={tone}>
          {pending ? '…' : label}
        </button>
      </form>
      {state.error ? <span className="error inline-error">{state.error}</span> : null}
      {/* Предупреждение, а не отказ: объявление опубликовано, но на
          house.kg не уйдёт, пока не заполнены поля площадки. Стоит рядом
          с кнопкой, потому что смотрят на кнопку, а не на строку
          «Выгрузка» выше. */}
      {state.notice ? <span className="warn inline-error">{state.notice}</span> : null}
    </>
  );
}

/**
 * Завершить объект — с исходом сделки.
 *
 * Завершение это итог: сделку закрыли мы, сам собственник или
 * агент-партнёр (соброкеридж). У продажи это «продано», у аренды —
 * «сдано», но действие одно, поэтому и подписи исходов меняются типом
 * объекта, а не отдельными кнопками. Объект уходит в архив — не
 * удаляется, его можно восстановить.
 *
 * Отдельная форма с выбором, а не три кнопки в ряд: три «Завершить…»
 * рядом читались бы как три разных действия, а оно одно — меняется
 * только исход. Формальную комиссию по-прежнему фиксирует закрытие
 * сделки в CRM; здесь — объект-уровневый итог: объявление закрыто, и кем.
 */
function FinishObject({ objectId, dealType }: {
  objectId: string;
  dealType: 'rent' | 'sale';
}) {
  const [state, formAction, pending] = useActionState<FormResult, FormData>(
    async (_prev, fd) => objectAction(fd),
    { error: null },
  );
  const verb = dealType === 'sale' ? 'Продано' : 'Сдано';

  return (
    <>
      <form
        action={formAction}
        className="finish-object"
        onSubmit={(e) => {
          if (!window.confirm('Завершить объект? Он уйдёт в архив — из каталога и каналов, но не удалится и его можно будет восстановить.')) {
            e.preventDefault();
          }
        }}
      >
        <input type="hidden" name="id" value={objectId} />
        <input type="hidden" name="what" value="withdraw" />
        <select name="reason" defaultValue="closed_by_us" aria-label="Исход">
          <option value="closed_by_us">{verb} нами</option>
          <option value="closed_by_owner">{verb} собственником</option>
          <option value="closed_by_partner">{verb} партнёром (соброкеридж)</option>
        </select>
        {/* Завершение — не успех и не провал само по себе: исход выбран
            в списке слева. Поэтому стальной, а не зелёный. */}
        <button type="submit" disabled={pending} className="ghost" data-tone="calm">
          {pending ? '…' : 'Завершить'}
        </button>
      </form>
      {state.error ? <span className="error inline-error">{state.error}</span> : null}
    </>
  );
}

export function ObjectActions({
  objectId, dealType, publicationState, activeMandateId, canEdit, holders, feedGaps,
}: Props) {
  if (!canEdit) {
    /* СНАЧАЛА — К КОМУ ИДТИ, потом правило. Стояло одно правило: «может
       тот, кто завёл объект, listing-агент договора и администратор».
       Оно верное и бесполезное — агент дочитывал и оставался там же, где
       был, не зная, кто из них держит ЭТОТ объект. Чаще всего это
       объект, который завёл не он: перенёс ночной импорт или вёл
       коллега. Имя закрывает вопрос в одну строку. */
    const who = holders.length === 0
      ? null
      : holders.length === 1
        ? `Объект ведёт ${holders[0]}.`
        : `Объект ведут ${holders.slice(0, -1).join(', ')} и ${holders[holders.length - 1]}.`;

    return (
      <p className="key">
        {who ? `${who} ` : ''}
        Менять его может тот, кто завёл объект, listing-агент активного
        договора и администратор{who ? ' — попросите кого-то из них' : ''}.
      </p>
    );
  }

  return (
    <div className="actions">
      {/* Публикуется и без договора: договор перестал быть условием, а
          объект без него помечен на карточке и в списке.

          Нехватку полей для площадок спрашиваем ДО публикации, а не
          показываем после. Разница в том, кто кого ищет: после
          публикации агент узнаёт о нехватке, только если вернётся на
          карточку, — а до публикации он уже здесь и правит сразу.
          Отказа нет: на своём сайте объект покажется и так. */}
      {/* «Договорились устно» — для собственника, который согласен
          работать, но подписывать не станет. Раньше такой объект стоял на
          «Осмотре и оценке», то есть выглядел незавершённым, и коллеги на
          него не смотрели. Кнопка заводит неэксклюзив по базовому правилу
          без бумаги: условия потом уточняются формой ниже.

          Показывается, только пока договора нет: когда он есть, менять
          условия нужно формой, а не кнопкой без полей. */}
      {!activeMandateId ? (
        <Act
          objectId={objectId}
          what="create_mandate"
          label="Договорились устно"
          tone="warn"
          extra={{ deal_type: dealType, mandate_kind: 'non_exclusive' }}
          confirmText={'Записать устную договорённость? Комиссия встанет по '
            + 'базовому правилу, партнёру — половина. Уточнить можно ниже.'}
        />
      ) : null}

      {publicationState !== 'published' ? (
        <Act
          objectId={objectId}
          what="publish"
          label="Опубликовать"
          tone="info"
          confirmText={feedGaps.length > 0
            ? `На сайте объект покажется, а на площадки не уйдёт:`
              + ` не хватает ${feedGaps.join(', ')}.`
              + ` Опубликовать всё равно?`
            : undefined}
        />
      ) : null}

      {/* Из архива — возврат в работу. Ведёт в черновик, а не сразу на
          витрину: объект ушёл с рынка, и прежде чем показывать его снова,
          кто-то должен подтвердить, что он опять продаётся. Из черновика
          публикуют одной кнопкой. */}
      {publicationState === 'withdrawn' ? (
        <Act
          objectId={objectId}
          what="restore"
          label="Восстановить из архива"
          tone="info"
          confirmText="Вернуть объект из архива в черновики? Дальше его можно будет опубликовать."
        />
      ) : null}

      {/* Завершение объекта — с исходом сделки. Доступно на всём, что ещё
          не в архиве: и на черновике тоже. Сделку закрывают и по объекту,
          который до витрины не дошёл (продан до публикации, или заведён
          импортом и уже не нужен), — требовать публикации значило бы
          прятать кнопку ровно там, где она и нужна. Объект уходит в архив,
          не удаляется; исход (нами / собственником / партнёром) уходит
          причиной в базу и виден в списке. */}
      {publicationState !== 'withdrawn' ? (
        <FinishObject objectId={objectId} dealType={dealType} />
      ) : null}

      {/* Пауза — для аренды, которая временно занята и вернётся: это не
          исход сделки, а «пока недоступно». Объект так же уходит в архив,
          но причиной «пауза», и восстанавливается тем же образом. */}
      {publicationState === 'published' && dealType === 'rent' ? (
        <Act
          objectId={objectId}
          what="withdraw"
          label="В паузу (временно)"
          tone="calm"
          extra={{ reason: 'paused' }}
          confirmText="Отправить аренду в паузу? Объект уйдёт в архив как временно недоступный и вернётся восстановлением."
        />
      ) : null}

      {/* Выложить в группу вручную. Автоматически объявление уходит туда
          при публикации, но кнопка нужна и помимо этого: объявления,
          опубликованные ДО появления отправки, в группу не попадали, а
          позже её жмут, когда поменяли цену и объявление стоит показать
          снова. Подтверждение обязательно — запись уходит в публичную
          группу, и отменить её оттуда нельзя. */}
      {publicationState === 'published' ? (
        <Act
          objectId={objectId}
          what="announce"
          label="Выложить в группу"
          tone="info"
          confirmText="Выложить объявление в Telegram-группу? Запись появится там сразу, и убрать её можно будет только вручную в самой группе."
        />
      ) : null}

      <Act objectId={objectId} what="confirm_actual"
           label="Подтвердить актуальность" tone="ok" />

      {/* Заключение договора ушло в форму в блоке «Договор»: двумя голыми
          кнопками его нельзя было ни датировать, ни подтвердить, и всё
          заключённое отсюда оставалось «требует подтверждения» навсегда.
          Расторжение остаётся здесь — это действие, а не условие. */}
      {activeMandateId ? (
        <Act
          objectId={objectId}
          what="terminate_mandate"
          label="Расторгнуть договор"
          tone="warn"
          extra={{ mandate_id: activeMandateId }}
          confirmText="Расторгнуть договор? Объект будет снят с публикации и со всех каналов, потому что без действующего договора он в каталоге быть не может."
        />
      ) : null}
    </div>
  );
}
