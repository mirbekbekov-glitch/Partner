'use client';

import { useEffect, useState, type ReactNode } from 'react';

/**
 * Вход через Telegram, когда сайт открыт кнопкой бота.
 *
 * Открывая мини-приложение, Telegram дописывает в адрес подписанную
 * строку tgWebAppData. Её наличие и означает «пришли из Telegram»: ничего
 * спрашивать не нужно, и кнопки тоже — человек нажал «Кабинет», этого
 * достаточно. Поэтому вход идёт сам, а форма почты показывается лишь
 * тогда, когда Telegram не при чём или отказал.
 *
 * Строку читаем из адреса, а не из telegram-web-app.js: скрипт Telegram
 * делает ровно то же самое, и ради одного значения тянуть чужой файл на
 * страницу входа незачем.
 *
 * Форма почты приходит потомком, а не живёт здесь: она серверная и о
 * Telegram ничего не знает. Так остаётся один вход на двоих — почтовый, —
 * а не две его копии, которые однажды разойдутся.
 */
/**
 * Начальное состояние — idle, и это важно: при нём форма почты уходит в
 * разметку с сервера. Она намеренно работает БЕЗ JavaScript (см. комментарии
 * в LoginForm и login/actions), а состояние «сначала проверим, из Telegram
 * ли мы» выкинуло бы её из серверной разметки — и без скриптов войти стало
 * бы нельзя вообще. Поэтому Telegram не решает, показывать ли форму, а лишь
 * перекрывает её, когда подпись найдена.
 */
type Phase = 'idle' | 'entering' | 'failed';

/** Ключ, под которым подпись лежит до страницы входа. Ставит app/layout.tsx. */
const STASH = 'tg_init';

/**
 * Подпись Telegram: из адреса, а если там нет — из sessionStorage.
 *
 * Два источника, потому что подпись приходит в адресе ТОЙ страницы,
 * которую открыла кнопка бота, — каталога. Нажатие «Вход» уводит на
 * другой адрес, и в нём подписи уже нет: переход идёт внутри приложения,
 * хеш не переносится. Поэтому скрипт в корневом макете снимает её при
 * первой загрузке, а сюда она попадает из хранилища вкладки.
 *
 * Адрес всё равно проверяется первым: если кнопку бота однажды переведут
 * прямо на /login, подпись придёт сюда напрямую, и лишнего круга через
 * хранилище не будет.
 */
function initData(): string | null {
  try {
    const hash = window.location.hash.slice(1);
    if (hash) {
      const fromUrl = new URLSearchParams(hash).get('tgWebAppData');
      if (fromUrl) return fromUrl;
    }
    return sessionStorage.getItem(STASH);
  } catch {
    // Хранилище бывает закрыто настройками приватности. Это не повод
    // ронять страницу входа: останется форма почты.
    return null;
  }
}

/** Убрать подпись после входа. */
function dropStash(): void {
  try { sessionStorage.removeItem(STASH); } catch { /* не важно */ }
}

export function TelegramEnter({ next, children }: { next: string; children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const signed = initData();
    if (!signed) return;

    let gone = false;
    setPhase('entering');

    (async () => {
      try {
        const res = await fetch('/auth/telegram', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ initData: signed, next }),
        });
        const data = await res.json() as { target?: string; error?: string };

        if (gone) return;

        if (res.ok && data.target) {
          // Подпись гасится сразу после входа, и это не уборка мусора.
          // Останься она — «Выйти» внутри Telegram возвращал бы на эту
          // страницу, та входила бы снова, и выйти стало бы НЕЛЬЗЯ.
          dropStash();

          // replace, а не assign: иначе «назад» возвращает на страницу
          // входа, та видит подпись в адресе и входит снова — из кабинета
          // не выйти кнопкой «назад».
          window.location.replace(data.target);
          return;
        }

        // Негодную подпись тоже убираем: иначе она встречала бы человека
        // одной и той же ошибкой на каждом заходе до конца вкладки.
        dropStash();
        setError(data.error ?? 'Не удалось войти через Telegram.');
        setPhase('failed');
      } catch {
        if (gone) return;
        setError('Не удалось связаться с сайтом. Проверьте связь.');
        setPhase('failed');
      }
    })();

    return () => { gone = true; };
  }, [next]);

  if (phase === 'entering') {
    return <p className="auth-sub" aria-live="polite">Входим через Telegram…</p>;
  }

  return (
    <>
      {error ? <p className="error">{error}</p> : null}
      {children}
    </>
  );
}
