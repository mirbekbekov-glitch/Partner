'use client';

import { ToastProvider } from './Toaster';
import { Topbar } from './Topbar';

/**
 * Оборачивает CRM-оболочку в ToastProvider.
 *
 * Вынесено из серверного layout.tsx в клиентский модуль: серверный компонент
 * не должен читать значения из 'use client' модулей — только ставить их в
 * разметку как самозакрывающиеся теги.
 */
export function CabinetOuterLayout({
  sidebar,
  strip,
  content,
}: {
  sidebar: React.ReactNode;
  /** Полоса дел. Собирается на сервере и приходит готовым элементом. */
  strip?: React.ReactNode;
  content: React.ReactNode;
}) {
  return (
    <ToastProvider>
      <div className="crm-shell">
        {sidebar}
        <div className="crm-content">
          <Topbar />
          {strip}
          {content}
        </div>
      </div>
    </ToastProvider>
  );
}
