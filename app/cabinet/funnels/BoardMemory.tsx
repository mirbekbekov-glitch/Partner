'use client';

import { useEffect } from 'react';
import { rememberBoard } from './board-place';

/** Запоминает открытую доску, чтобы крестик в карточке вернул на неё же. */
export function BoardMemory({ href }: { href: string }) {
  useEffect(() => { rememberBoard(href); }, [href]);
  return null;
}
