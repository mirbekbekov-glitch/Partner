'use client';

import { useRouter } from 'next/navigation';
import type { ReactNode, KeyboardEvent, MouseEvent } from 'react';

/**
 * Строка таблицы, открывающая свою карточку.
 *
 * Ссылка на карточку жила на одной ячейке, и у потребностей это была
 * ячейка бюджета — пустая у 1292 заявок из 1343. Кликать предлагалось
 * по «— — —», и выглядело это как «строка не кликается».
 *
 * Открывает ВСЯ строка, но ссылкой остаётся и главная ячейка: только она
 * даёт адрес для «открыть в новой вкладке» и попадает в обход с
 * клавиатуры. Поэтому здесь нет ни tabIndex, ни role — иначе на каждую
 * строку приходилось бы по две остановки табуляции, говорящие одно и то
 * же.
 *
 * Клик по тому, что внутри строки уже что-то делает, строку не
 * открывает: ссылка на контакт, «позвонить», кнопка. Иначе телефон в
 * списке звонил бы и уводил со страницы разом.
 *
 * Выделение текста тоже не считается кликом: из списка переписывают
 * имена и номера, и уехать в карточку на отпускании кнопки — потерять
 * выделенное.
 */
export function RowLink(
  { href, children, ...rest }:
  { href: string; children: ReactNode } & Record<string, unknown>,
) {
  const router = useRouter();

  const open = (e: MouseEvent<HTMLTableRowElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('a, button, input, select, textarea, label')) return;
    if ((window.getSelection()?.toString() ?? '').length > 0) return;

    // Средняя кнопка и Ctrl/Cmd — «в новой вкладке»: это умеет сама
    // ссылка в главной ячейке, и перехватывать их значило бы отнять.
    if (e.metaKey || e.ctrlKey || e.button !== 0) return;
    router.push(href);
  };

  const byKey = (e: KeyboardEvent<HTMLTableRowElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter') router.push(href);
  };

  return (
    <tr onClick={open} onKeyDown={byKey} className="row-link" {...rest}>
      {children}
    </tr>
  );
}
