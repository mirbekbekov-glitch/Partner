'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

/**
 * Полоса ожидания наверху кабинета.
 *
 * ЗАЧЕМ. Между щелчком по разделу и приходом страницы проходит
 * секунда-две, и до сих пор в эти секунды не происходило ничего: экран
 * оставался прежним. Человек не понимал, нажалось ли, и нажимал ещё
 * раз — а второй щелчок отменяет первый запрос и начинает новый, то
 * есть ожидание от него только растёт.
 *
 * КАК. Один слушатель на весь кабинет вместо правки каждой ссылки:
 * ловим щелчок по внутренней ссылке и отправку любой формы в фазе
 * всплытия. Полоса ползёт до девяноста процентов и там ждёт — конец ей
 * ставит смена адреса, то есть пришедшая страница.
 *
 * Отправленная форма, кроме полосы, занимает свою кнопку: у действия
 * есть место на экране, и ждать его правильнее там, а не наверху.
 * Снимать занятость не нужно — после ответа сервера страница
 * перерисовывается, а при переходе размонтируется вся.
 *
 * ЧЕГО НЕ ДЕЛАЕТ. Не трогает щелчки с модификатором, среднюю кнопку,
 * внешние ссылки, якоря и target="_blank": там переход не наш, и
 * полоса висела бы до бесконечности. На случай, если ответ всё же не
 * придёт, стоит предохранитель на десять секунд.
 */
export function Progress() {
  const [state, setState] = useState<'off' | 'true' | 'done'>('off');
  const path = usePathname();
  const query = useSearchParams();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Первая отрисовка — это не переход: гасить на ней нечего.
  const first = useRef(true);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setState('done');
    const t = setTimeout(() => setState('off'), 450);
    return () => clearTimeout(t);
  }, [path, query]);

  useEffect(() => {
    const start = () => {
      setState('true');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setState('off'), 10000);
    };

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey
        || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a');
      if (!(a instanceof HTMLAnchorElement)) return;
      if (a.target && a.target !== '_self') return;
      if (a.hasAttribute('download')) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      // Тот же адрес — перехода не будет, и ждать нечего.
      if (url.pathname + url.search === location.pathname + location.search) return;
      start();
    };

    const onSubmit = (e: SubmitEvent) => {
      if (e.defaultPrevented) return;
      const form = e.target;
      if (!(form instanceof HTMLFormElement)) return;
      // Поиск и фильтры методом GET перерисовывают ту же страницу —
      // полоса там к месту, занятая кнопка «Фильтр» скорее мешает.
      const btn = e.submitter;
      if (btn instanceof HTMLButtonElement && form.method.toLowerCase() !== 'get') {
        btn.setAttribute('aria-busy', 'true');
      }
      start();
    };

    document.addEventListener('click', onClick);
    document.addEventListener('submit', onSubmit);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('submit', onSubmit);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  return (
    <div
      className="crm-bar"
      data-on={state === 'off' ? undefined : state}
      // Полоса — украшение поверх ожидания, а не сообщение: о том, что
      // идёт загрузка, читающему вслух скажет сама страница.
      aria-hidden="true"
    />
  );
}
