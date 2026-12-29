import { PhoneIncoming, PhoneMissed, PhoneOutgoing } from 'lucide-react';
import type { CallRow } from '@/lib/db/calls';
import { activityWhen } from '@/lib/activity-format';
import { nameShort } from '@/lib/person-name';
import { TranscribeButton } from './TranscribeButton';

/**
 * Один звонок.
 *
 * Отдельным модулем, потому что звонок показывают теперь двое: список
 * звонков на карточке контакта и общая хронология на карточке объекта.
 * Две копии разметки разошлись бы — в одной появилась бы расшифровка,
 * в другой нет, и объяснить разницу было бы нечем.
 *
 * Без 'use client': разметка и только. Серверный список берёт её как
 * есть, клиентская хронология — вместе со своим бандлом.
 */

const CALL_RU: Record<CallRow['direction'], string> = {
  in: 'Входящий звонок',
  out: 'Исходящий звонок',
  // Сервис прислал направление, которого мы не знаем. Честнее сказать
  // так, чем показать «входящий» наугад.
  unknown: 'Звонок, направление неизвестно',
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
 * Карточка звонка — такого же роста, как заметка, но своего цвета.
 *
 * Строкой мелкого серого текста её уже делали (29.12.2026): заметки
 * выделились, а разговоры стало не разглядеть. Место экономит прокрутка
 * самой ленты, поэтому здесь всё крупно и плеер сразу на виду.
 */
export function CallItem({ r }: { r: CallRow }) {
  const missed = r.answered !== 1;
  const Icon = missed ? PhoneMissed : r.direction === 'out' ? PhoneOutgoing : PhoneIncoming;
  return (
    <>
      <div className="call-top">
        <span className="act-ico" data-missed={missed || undefined} aria-hidden><Icon size={18} /></span>
        <b>{CALL_RU[r.direction]}</b>
        {missed
          ? <span className="call-missed">не ответили</span>
          : <span className="call-time">{spoken(r.duration)}</span>}
        <span className="act-when">{activityWhen(r.started_at)}</span>
      </div>
      <p className="call-who">
        <span className="nowrap">{r.client_phone}</span>
        {/* Имя агента, а если звонок сделал тот, кого в CRM нет, то его
            почта из МоиЗвонки: «чей это звонок» должно иметь ответ в
            любом случае. */}
        <span>{r.agent_name ? nameShort(r.agent_name) : r.user_account ?? '—'}</span>
      </p>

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
          первоисточником. Длинная прокручивается внутри своей рамки. */}
      {r.transcript ? (
        <>
          <div className="call-text" tabIndex={0} role="region" aria-label="Расшифровка разговора">
            {r.transcript}
          </div>
          <p className="hint">Расшифровка машинная: важное сверяйте с записью.</p>
        </>
      ) : null}
    </>
  );
}
