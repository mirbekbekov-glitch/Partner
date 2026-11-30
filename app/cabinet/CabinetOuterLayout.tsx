'use client';

import { ToastProvider } from './Toaster';

/**
 * Оборачивает CRM-оболочку в ToastProvider.
 *
 * Вынесено из серверного layout.tsx в клиентский модуль: серверный компонент
 * не должен читать значения из 'use client' модулей — только ставить их в
 * разметку как самозакрывающиеся теги.
 */
export function CabinetOuterLayout({
  sidebar,
  content,
}: {
  sidebar: React.ReactNode;
  content: React.ReactNode;
}) {
  return (
    <ToastProvider>
      <div className="crm-shell">
        {sidebar}
        <div className="crm-content">{content}</div>
      </div>
    </ToastProvider>
  );
}
