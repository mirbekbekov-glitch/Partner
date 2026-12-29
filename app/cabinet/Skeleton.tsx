/**
 * Скелетоны разделов кабинета.
 *
 * Нужны не для красоты: страницы кабинета собираются на сервере и идут
 * из Бишкека до Cloudflare и обратно, и секунда-две пустоты между
 * щелчком и данными — обычное дело. Скелетон занимает это время формой
 * будущей страницы: видно, что грузится таблица, а не доска, и сколько
 * примерно будет колонок. Страница после этого не прыгает, потому что
 * встаёт в ту же сетку.
 *
 * Правило одно: скелетон повторяет разметку настоящей страницы, а не
 * рисует произвольные полоски. Полоски не в тех местах хуже пустоты —
 * они обещают одно, а приходит другое.
 */

/** Подпись для читающих вслух: сам по себе скелетон им ничего не говорит. */
function Say({ what }: { what: string }) {
  return <p className="sk-say" role="status">Загружается: {what}</p>;
}

export function TableSkeleton({ rows = 8, what = 'список' }: { rows?: number; what?: string }) {
  return (
    <>
      <Say what={what} />
      <div className="sk sk-title" />
      <div className="sk sk-line w50" />
      <div style={{ marginTop: 18 }}>
        {Array.from({ length: rows }, (_, i) => <div key={i} className="sk sk-row" />)}
      </div>
    </>
  );
}

export function BoardSkeleton({ cols = 4, what = 'доска' }: { cols?: number; what?: string }) {
  return (
    <>
      <Say what={what} />
      <div className="sk sk-title" />
      <div className="sk-board">
        {Array.from({ length: cols }, (_, i) => (
          <div key={i}>
            <div className="sk sk-line w70" />
            <div className="sk sk-card" />
            <div className="sk sk-card" />
          </div>
        ))}
      </div>
    </>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="dash-sk">
      <Say what="дашборд" />
      <div className="sk sk-title" />
      <div className="sk sk-pipe" />
      <div className="tiles">
        {Array.from({ length: 4 }, (_, i) => <div key={i} className="sk sk-tile" />)}
      </div>
      <div className="grid2">
        <div className="card"><div className="sk sk-line w50" /><div className="sk sk-card" /></div>
        <div className="card"><div className="sk sk-line w70" /><div className="sk sk-card" /></div>
      </div>
    </div>
  );
}

export function CardsSkeleton({ n = 5, what = 'записи' }: { n?: number; what?: string }) {
  return (
    <>
      <Say what={what} />
      <div className="sk sk-title" />
      {Array.from({ length: n }, (_, i) => <div key={i} className="sk sk-card" />)}
    </>
  );
}
