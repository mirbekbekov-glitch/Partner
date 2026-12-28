import { phoneText, telHref, tgHref, waHref } from '@/lib/contact-links';

/**
 * Связь с клиентом: позвонить, WhatsApp, Telegram.
 *
 * Одной строкой и одним набором кнопок везде, где в кабинете показан
 * номер. До этого была одна кнопка «Позвонить», а писать в мессенджер
 * агент уходил руками: копировал номер, открывал WhatsApp, искал.
 *
 * Звонок — главная кнопка, остальные тише: по заявке сначала звонят, и
 * три одинаковых кнопки заставляли бы выбирать там, где выбора нет.
 *
 * У мессенджеров свой класс, а не общий «тихий»: ссылка с классом btn
 * без своего правила заливается акцентом, и WhatsApp с Telegram встали
 * двумя красными плашками — на экране, где красный принадлежит одному
 * действию.
 *
 * Номер остаётся видимым текстом на кнопке звонка: с ноутбука звонить
 * нечем, и агент всё равно читает цифры, чтобы набрать их на телефоне.
 */
export function WriteLinks({ phone, telegram }: {
  phone: string | null | undefined;
  /** Ник из карточки контакта; без него Telegram ищется по номеру. */
  telegram?: string | null;
}) {
  const call = telHref(phone);
  if (!call) return null;

  const wa = waHref(phone);
  const tg = tgHref(phone, telegram);

  return (
    <p className="writelinks">
      {/* Трубку рисует сама таблица стилей для tel-ссылок: вписать её
          ещё и в текст значило бы показать две. */}
      <a className="btn" href={call}>
        Позвонить {phoneText(phone) ?? phone}
      </a>
      {wa ? (
        <a className="btn msg wa" href={wa} target="_blank" rel="noopener noreferrer">
          WhatsApp
        </a>
      ) : null}
      {tg ? (
        <a className="btn msg tg" href={tg} target="_blank" rel="noopener noreferrer">
          Telegram
        </a>
      ) : null}
    </p>
  );
}
