import Link from 'next/link';
import { money } from '@/lib/list-params';
import { KIND_LABEL } from '@/lib/request-labels';
import { plural } from '@/lib/plural';
import type { Find } from '@/lib/track-finds';

/** Объектов сразу; остальные под щелчком, иначе одна задача займёт экран. */
const SHOWN = 5;

/**
 * Находки отслеживания внутри дневной задачи: объект и клиенты под ним.
 *
 * Клиентов называем первых: одному объекту их подходит и по сотне, а
 * полный список с кнопками подбора уже есть на карточке объекта — туда и
 * ведёт «и ещё».
 */
export function Finds({ finds }: { finds: Find[] }) {
  const rest = finds.slice(SHOWN);
  return (
    <div className="finds-box">
      <List finds={finds.slice(0, SHOWN)} />
      {rest.length > 0 ? (
        <details>
          <summary>
            ещё {rest.length} {plural(rest.length, 'объект', 'объекта', 'объектов')}
          </summary>
          <List finds={rest} />
        </details>
      ) : null}
    </div>
  );
}

function List({ finds }: { finds: Find[] }) {
  return (
    <ul className="finds">
      {finds.map((f) => (
        <li key={f.object_id}>
          <Link className="tbl-main" href={`/cabinet/objects/${f.object_id}`}>{f.place}</Link>
          <span className="tbl-sub">
            {[
              KIND_LABEL[f.kind] ?? f.kind,
              f.rooms ? `${f.rooms}-комн.` : null,
              f.area ? `${f.area} м²` : null,
              money(Math.round(f.price), f.currency),
            ].filter(Boolean).join(' · ')}
          </span>
          <span className="finds-who">
            {f.clients.map((c, i) => (
              <span key={c.requirement_id}>
                {i > 0 ? ', ' : ''}
                <Link href={`/cabinet/requirements/${c.requirement_id}`}>{c.name}</Link>
              </span>
            ))}
            {f.total > f.clients.length ? (
              <>
                {' '}
                <Link href={`/cabinet/objects/${f.object_id}`}>
                  и ещё {f.total - f.clients.length}
                </Link>
              </>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
