import Link from 'next/link';
import { taskStrip } from '@/lib/db/cabinet';
import { MANY_FINDS } from '@/lib/track-finds';
import { KIND_RU } from '@/lib/activity-kinds';
import { whenShort } from '@/lib/when';

/**
 * Полоса дел поверх всех экранов кабинета.
 *
 * До неё список дел был отдельной страницей, и показ в шесть вечера
 * видел только тот, кто на эту страницу заходил. Агент, который весь
 * день стоит в воронке, не узнавал о нём вовсе — пока не позвонил
 * клиент.
 *
 * Полоса не пытается быть списком: три ближайших дела и число
 * остальных. Всё, что она должна сделать, — не дать забыть и увести
 * туда, где дело лежит.
 *
 * Пусто — полосы нет. Строка «Дел: 0» занимала бы место на каждом
 * экране и не говорила бы ничего; про ноль человеку сообщать нечем.
 */
export async function TaskStrip() {
  let strip: Awaited<ReturnType<typeof taskStrip>>;

  try {
    strip = await taskStrip();
  } catch {
    // Упавшая полоса не должна уносить с собой страницу: она тут
    // вторым слоем, а человек пришёл работать с тем, что под ней.
    return null;
  }

  if (strip.total === 0) return null;

  const rest = strip.total - strip.rows.length;

  return (
    <nav className="crm-strip" aria-label="Ближайшие дела">
      <Link href="/cabinet/activities" className="crm-strip-head">
        {strip.overdue > 0 ? (
          <span className="crm-strip-late">Просрочено: {strip.overdue}</span>
        ) : (
          <span>Дела: {strip.total}</span>
        )}
      </Link>

      <ul className="crm-strip-list">
        {strip.rows.map((a) => (
          <li key={a.id}>
            <Link
              href={a.entity_title === MANY_FINDS ? '/cabinet/activities' : href(a.entity_type, a.entity_id)}
              className={a.overdue ? 'crm-strip-item late' : 'crm-strip-item'}
            >
              <b>{whenShort(a.due_at)}</b>
              <span>
                {KIND_RU[a.kind] ?? a.kind}
                {a.entity_title ? ` · ${a.entity_title}` : ''}
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {rest > 0 ? (
        <Link href="/cabinet/activities" className="crm-strip-rest">
          ещё {rest}
        </Link>
      ) : null}
    </nav>
  );
}

/* Куда ведёт дело. Тот же набор, что на главной и на странице задач:
   контакт, подбор и мандат карточкой не открываются и там, поэтому их
   дела ведут в общий список. */
const ENTITY_PATH: Record<string, string> = {
  object: 'objects',
  requirement: 'requirements',
  deal: 'deals',
};

function href(type: string, id: string): string {
  const path = ENTITY_PATH[type];
  return path ? `/cabinet/${path}/${id}` : '/cabinet/activities';
}
