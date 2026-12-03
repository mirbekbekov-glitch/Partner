'use server';

import { siteHealth } from '@/lib/db/health';
import { requireAdmin } from '@/lib/db/session';
import { sendTelegram } from '@/lib/telegram-send';
import { explain } from '@/lib/db/report';

export type HealthView = {
  problems: string[];
  checked: string[];
  error: string | null;
};

/**
 * Обход по требованию.
 *
 * Расписание ходит раз в сутки — так решено, чтобы сломанная площадка не
 * слала одно и то же девяносто шесть раз в день. Но у админа бывает
 * обратная нужда: посмотреть СЕЙЧАС, не дожидаясь утра, — например,
 * сразу после правки или когда кто-то жалуется.
 *
 * requireAdmin() стоит первой строкой: отчёт называет состояние
 * обработчика бота и каталога, и обычному агенту этого знать незачем.
 */
export async function checkNow(): Promise<HealthView> {
  try {
    await requireAdmin();
    const health = await siteHealth();
    return { ...health, error: null };
  } catch (e) {
    return { problems: [], checked: [], error: explain(e) };
  }
}

/**
 * Прислать отчёт себе в Telegram.
 *
 * Зачем, если отчёт уже на экране: это проверка САМОЙ ДОСТАВКИ. Тревога
 * бесполезна, если она не доходит, а узнать об этом в день поломки —
 * худший из возможных способов. Кнопка отвечает на вопрос заранее.
 *
 * Шлём ТОЛЬКО нажавшему, а не всем админам: это проверка, и беспокоить
 * ею остальных незачем.
 */
export async function sendReportToSelf(): Promise<{ error: string | null }> {
  try {
    const admin = await requireAdmin();
    if (!admin.telegram_id) {
      return { error: 'Ваш Telegram не привязан: присылать отчёт некуда.' };
    }

    const health = await siteHealth();
    const body = health.problems.length
      ? ['⚠️ Площадка: что-то молча сломалось', '',
         ...health.problems.map((p) => `• ${p}`)].join('\n')
      : ['✅ Проверка связи: тревога доходит.', '',
         `Проверено: ${health.checked.join(', ')}. Жалоб нет.`,
         'Настоящая тревога приходит так же — раз в сутки, пока не починено.',
        ].join('\n');

    const failure = await sendTelegram(admin.telegram_id, body);
    return { error: failure ? `Не ушло. ${failure}` : null };
  } catch (e) {
    return { error: explain(e) };
  }
}
