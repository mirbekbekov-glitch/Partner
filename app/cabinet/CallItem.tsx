import { PhoneIncoming, PhoneMissed, PhoneOutgoing } from 'lucide-react';
import type { CallRow } from '@/lib/db/calls';
import { activityWhen } from '@/lib/activity-format';
import { nameShort } from '@/lib/person-name';
import { TranscribeButton } from './TranscribeButton';

/**
 * Один звонок строкой.
 *
 * Отдельным модулем, потому что звонок показывают теперь двое: список
 * звонков на карточке контакта и общая хронология на карточке объекта.
 * Две копии разметки разошлись бы — в одной появилась бы расшифровка,
 * в другой нет, и объяснить разницу было бы нечем.
 *
 * Без 'use client': разметка и только. Серверный список берёт её как
 * есть, клиентская хронология — вместе со своим бандлом.
 */

const DIRECTION_RU: Record<CallRow['direction'], string> = {
  in: 'входящий',
  out: 'исходящий',
  // Сервис прислал направление, которого мы не знаем. Честнее сказать
  // так, чем показать «входящий» наугад.
  unknown: 'направление неизвестно',
};

/**
 * Длительность разговора словами.
 *
 * Ноль и отсутствие — РАЗНЫЕ случаи: ноль означает «соединились, но не
 * говорили», а пусто — «сервис не сказал». Прочерк на оба сделал бы их
 * неотличимыми.
 */
export function spoken(seconds: number | null): string {
  if (seconds == null) return '—';
  if (seconds === 0) return '0 с';

  const min = Math.floor(seconds / 60);
  const sec = seconds % 60;
  if (min === 0) return `${sec} с`;
  if (sec === 0) return `${min} мин`;
  return `${min} мин ${sec} с`;
}

/**
 * Строкой, а не карточкой: разговор случился сам, и на карточке объекта
 * их бывает полсотни. Размером с заметку они её заслоняли. Запись и
 * расшифровка — по щелчку в той же строке.
 */
export function CallItem({ r }: { r: CallRow }) {
  const missed = r.answered !== 1;
  const Icon = missed ? PhoneMissed : r.direction === 'out' ? PhoneOutgoing : PhoneIncoming;
  return (
    <div className="call-line">
      <span className="call-ico" data-missed={missed || undefined} aria-hidden><Icon size={15} /></span>
      <span className="call-what">
        <b>{DIRECTION_RU[r.direction]}</b>
        {missed ? <span className="call-missed">не ответили</span> : <span>{spoken(r.duration)}</span>}
      </span>
      <span className="nowrap">{activityWhen(r.started_at)}</span>
      {/* Имя агента, а если звонок сделал тот, кого в CRM нет, то его
          почта из МоиЗвонки: «чей это звонок» должно иметь ответ в
          любом случае. */}
      <span title={r.agent_name ?? undefined}>
        {r.agent_name ? nameShort(r.agent_name) : r.user_account ?? '—'}
      </span>
      <span className="nowrap">{r.client_phone}</span>

      {r.has_recording === 1 || r.transcript ? (
        <details className="call-more">
          <summary>{r.transcript ? 'Запись и текст' : 'Запись'}</summary>
          {/* Проигрыватель на месте, без перехода на отдельную страницу:
              разговор слушают, не отрываясь от карточки, где записывают, о
              чём договорились.

              Адрес НАШ, а не провайдера: ссылка МоиЗвонки открывается без
              авторизации, то есть работает как пароль, и в разметке
              страницы стала бы копируемой и пересылаемой.

              preload="none" — записей на карточке бывает полсотни, и
              грузить их разом значит тянуть десятки мегабайт ради одной,
              которую откроют. */}
          {r.has_recording === 1 ? (
            <audio className="call-rec" controls preload="none"
                   src={`/api/calls/${r.id}/recording`} />
          ) : null}

          {/* Нет расшифровки, но есть запись — предлагаем разобрать её
              сейчас. Ночной прогон берёт только свежие записи, а спорным
              оказывается чаще старый разговор. */}
          {r.has_recording === 1 && !r.transcript ? <TranscribeButton callId={r.id} /> : null}

          {/* Расшифровка — помощь к записи, а не замена ей: модель ошибается
              в именах, числах и в кыргызской речи. Спорное место проверяют
              первоисточником. */}
          {r.transcript ? (
            <div className="transcript">
              <p>{r.transcript}</p>
              <p className="hint">
                Расшифровка машинная: имена, числа и кыргызская речь в ней бывают
                переданы неверно. Важное сверяйте с записью.
              </p>
            </div>
          ) : null}
        </details>
      ) : null}
    </div>
  );
}
