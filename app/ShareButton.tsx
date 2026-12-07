'use client';

import { useState } from 'react';
import { useToast } from './Toaster';
import { t, type Lang } from '@/lib/i18n';

/**
 * «Поделиться» объявлением.
 *
 * На телефоне открывается системное окно обмена — то самое, через которое
 * объявления и пересылают: WhatsApp, Telegram, заметки. На настольном
 * браузере такого окна нет, и кнопка просто кладёт ссылку в буфер и
 * говорит об этом тостом: молчаливое копирование неотличимо от сломанной
 * кнопки.
 *
 * Ссылка берётся из адресной строки, а не собирается из домена: так она
 * остаётся верной и на другом домене, и на языковой версии страницы.
 */
export function ShareButton({ lang, title }: { lang: Lang; title: string }) {
  const d = t(lang);
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);

  return (
    <button
      type="button"
      className="btn ghostlink share-btn"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const url = window.location.href;
        try {
          if (typeof navigator.share === 'function') {
            await navigator.share({ title, url });
          } else {
            await navigator.clipboard.writeText(url);
            showToast(d.shareCopied, 'success');
          }
        } catch {
          // Человек закрыл окно обмена или буфер недоступен. Отказ от
          // обмена — не ошибка, и ругаться на него нельзя; а вот
          // недоступный буфер стоит обойти молча последним средством.
          try {
            await navigator.clipboard.writeText(url);
            showToast(d.shareCopied, 'success');
          } catch { /* ничего не поделать: ссылка и так в адресной строке */ }
        } finally {
          setBusy(false);
        }
      }}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"
           fill="none" stroke="currentColor" strokeWidth="1.8"
           strokeLinecap="round" strokeLinejoin="round">
        <circle cx="18" cy="5" r="3" />
        <circle cx="6" cy="12" r="3" />
        <circle cx="18" cy="19" r="3" />
        <path d="M8.6 10.6 15.4 6.4M8.6 13.4l6.8 4.2" />
      </svg>
      {d.share}
    </button>
  );
}
