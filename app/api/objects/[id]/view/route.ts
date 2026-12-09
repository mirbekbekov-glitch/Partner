import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { one } from '@/lib/db/sql';
import { recordView } from '@/lib/db/views';
import { SESSION_COOKIE } from '@/lib/db/session';

/**
 * Отметка просмотра объявления.
 *
 * ОТДЕЛЬНЫМ ЗАПРОСОМ ИЗ БРАУЗЕРА, а не при сборке страницы. Страницу
 * объявления дёргают роботы, фид-читалки и наши же проверки доступности
 * — считать их просмотрами значит обманывать себя в тот момент, когда
 * по этим цифрам будут решать, снижать ли цену. Отметку шлёт код,
 * который выполняется только в настоящем браузере.
 *
 * СВОИХ НЕ СЧИТАЕМ: у агента в кабинете есть cookie сессии. Агент,
 * открывший своё объявление, — не спрос, и в ряду «интерес падает»
 * такие открытия врут громче всего: смотрят как раз то, по чему
 * собираются звонить собственнику.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const jar = await cookies();
  if (jar.get(SESSION_COOKIE)) return NextResponse.json({ counted: false });

  // Объявление должно существовать и быть опубликованным: просмотры
  // снятого объявления никому не нужны, а дыра, через которую можно
  // накручивать строки в таблице по любому присланному id, нужна тем
  // более никому.
  const object = await one<{ id: string }>(
    `select id from objects where id = ? and publication_state = 'published'`,
    id,
  );
  if (!object) return NextResponse.json({ counted: false }, { status: 404 });

  await recordView(object.id);
  return NextResponse.json({ counted: true });
}
