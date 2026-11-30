'use client';

import { createContext, useCallback, useContext, useRef, useState } from 'react';

type ToastKind = 'info' | 'success' | 'error';

type ToastItem = {
  id: number;
  message: string;
  kind: ToastKind;
  leaving: boolean;
};

type ToastCtx = {
  showToast: (message: string, kind?: ToastKind) => void;
};

const ToastContext = createContext<ToastCtx | null>(null);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast requires ToastProvider');
  return ctx;
}

/**
 * Провайдер тост-уведомлений — на весь сайт.
 *
 * Стоит в корневом макете, потому что тосты нужны по обе стороны: заявки
 * отправляют из публичного каталога, объекты сохраняют в кабинете.
 * Максимум три тоста одновременно — старые вытесняются. Автосброс 4 сек.
 * Анимация: toast-in при появлении, toast-out при уходе (только opacity +
 * translateY, нет layout shift). Выключается через data-slow и
 * prefers-reduced-motion.
 *
 * Содержимое приходит пропом `content`, а не через children: корневой
 * макет — серверный компонент, а он может только ставить клиентский
 * компонент в разметку самозакрывающимся тегом (см. tests/check-client-values.sh).
 */
export function ToastProvider({ content }: { content: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts(ts => ts.map(t => t.id === id ? { ...t, leaving: true } : t));
    setTimeout(() => setToasts(ts => ts.filter(t => t.id !== id)), 200);
  }, []);

  const showToast = useCallback((message: string, kind: ToastKind = 'info') => {
    const id = ++seq.current;
    setToasts(ts => [...ts.slice(-2), { id, message, kind, leaving: false }]);
    setTimeout(() => dismiss(id), 4000);
  }, [dismiss]);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {content}
      <div className="toast-tray" aria-live="polite" aria-atomic="false">
        {toasts.map(t => (
          <div
            key={t.id}
            className={`toast toast-${t.kind}${t.leaving ? ' toast-out' : ''}`}
            role="status"
          >
            <span className="toast-msg">{t.message}</span>
            <button
              type="button"
              className="toast-close"
              aria-label="Закрыть"
              onClick={() => dismiss(t.id)}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
