'use client';

import { ToastProvider } from './Toaster';
import { ShowingDialog } from './ShowingDialog';
import { Topbar } from './Topbar';
import { Suspense } from 'react';
import { Progress } from './Progress';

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
        {/* Suspense вокруг полосы: она читает строку запроса, а это в
            Next требует границы — без неё сборка валит всю страницу. */}
        <Suspense fallback={null}><Progress /></Suspense>
        {sidebar}
        <div className="crm-content">
          <Topbar />
          {strip}
          {/* Обёртка нужна анимации появления: шапка и полоса дел стоят на
              месте при переходе между разделами, а меняется только эта
              часть — ей и въезжать. */}
          <div className="crm-page">{content}</div>
          <ShowingDialog />
        </div>
      </div>
    </ToastProvider>
  );
}
