'use client';

import { useLayoutEffect } from 'react';
import { DEFAULT_LANG, type Lang } from '@/lib/i18n';

/**
 * Язык на <html> при переходе без перезагрузки.
 *
 * Ставит его корневой макет, а он при переключении языка кнопкой не
 * перерисовывается: страница становилась кыргызской, а <html lang> оставался
 * русским. От него зависит шрифт (в Manrope нет «ң») и то, каким голосом
 * читает экранный чтец. Уходя с публичной части, возвращаем язык по
 * умолчанию: у кабинета и входа он такой.
 */
export function HtmlLang({ lang }: { lang: Lang }) {
  useLayoutEffect(() => {
    document.documentElement.lang = lang;
    return () => { document.documentElement.lang = DEFAULT_LANG; };
  }, [lang]);
  return null;
}
