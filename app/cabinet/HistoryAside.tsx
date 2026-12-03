import Link from 'next/link';
import { historyOf, type Surface } from '@/lib/db/assistant-history';
import { forgetAll, forgetOne } from './history-actions';

/**
 * История обращений сбоку — приём из LeoHubs.
 *
 * Агент подбирает клиенту вариант неделю, возвращается к одному и тому
 * же запросу десятки раз и каждый раз набирает его заново; стоит
 * ошибиться в слове — и выдача другая. Список прошлых вопросов снимает
 * этот шаг и показывает, что уже спрашивали.
 *
 * ХРАНИТСЯ ВОПРОС, А НЕ ОТВЕТ, и поэтому здесь нет ни одного числа из
 * выдачи. Каталог меняется каждый день, и «точно подходят: 3»,
 * сохранённое во вторник, к пятнице стало бы ложью, которую нечем
 * проверить. По ссылке вопрос считается заново.
 *
 * «Спрашивали N раз» — единственное число, и оно о самом вопросе, а не
 * об ответе: часто повторяемый запрос первый кандидат на то, чтобы
 * стать отслеживаемой заявкой.
 */
export default async function HistoryAside({
  surface, title,
}: {
  surface: Surface;
  title: string;
}) {
  const items = await historyOf(surface);

  return (
    <aside className="hist">
      <h2 className="hist-head">{title}</h2>

      {items.length === 0 ? (
        <p className="tbl-note">
          Пока пусто. Заданные вопросы появятся здесь, и к ним можно будет
          вернуться одним нажатием.
        </p>
      ) : (
        <ul className="hist-list">
          {items.map((h) => (
            <li key={h.id} className="hist-item">
              <Link className="crm-link" href={h.href}>{h.phrase}</Link>
              <span className="tbl-note">
                {h.extra ? `${h.extra} · ` : ''}
                {h.asked > 1 ? `спрашивали ${h.asked} раз` : when(h.last_at)}
              </span>
              {/* Удаление одной строки — такой же обычной формой, без
                  скриптов: страница работает и там, где их нет. */}
              <form action={forgetOne}>
                <input type="hidden" name="id" value={h.id} />
                <button type="submit" className="hist-x" aria-label="Забыть этот вопрос">
                  ×
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}

      {items.length > 0 ? (
        <form action={forgetAll} className="hist-foot">
          <input type="hidden" name="surface" value={surface} />
          <button type="submit" className="ghost">Забыть всё</button>
        </form>
      ) : null}
    </aside>
  );
}

/** Когда спрашивали. Дата без времени: час запроса агенту ни о чём. */
function when(at: string): string {
  const days = Math.floor((Date.now() - Date.parse(at)) / (24 * 3600_000));
  if (!Number.isFinite(days)) return '';
  if (days <= 0) return 'сегодня';
  if (days === 1) return 'вчера';
  return `${days} дн. назад`;
}
