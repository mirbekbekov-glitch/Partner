import type { CSSProperties } from 'react';

/**
 * Скелетон каталога на время, пока сервер рендерит страницу.
 *
 * Раньше этот файл звался loading.tsx. App Router раздаёт loading.tsx
 * всему поддереву сегмента, а не одной странице: скелетон каталога
 * показывался и на объявлении, и на карточке агента — и, что хуже,
 * оболочка с кодом 200 уходила клиенту раньше, чем страница успевала
 * сказать notFound(). Несуществующее объявление отвечало 200 OK.
 * Поэтому скелетон стал обычным компонентом, а каталог оборачивает им
 * себя сам через Suspense — ровно одну страницу, которой он нужен. Главное требование — геометрия: карточка-скелетон носит те же
 * классы (.item, .pic, .info), что и настоящая, а шапка и полоса
 * результатов переиспользуют .hero/.console/.strip. Поэтому, когда данные
 * приходят и loading сменяется страницей, ничего не прыгает — нулевой
 * layout shift.
 *
 * Карточек ровно столько же, сколько на странице (CATALOG_PAGE_SIZE = 12).
 * Пульс задаёт класс .skel в globals.css: только прозрачность, 1.5с.
 */

const line = (width: CSSProperties['width'], height: number): CSSProperties => ({
  width,
  height,
});

export function CatalogSkeleton() {
  return (
    <div className="look" aria-busy="true">
      <p className="sr" role="status">Загрузка каталога…</p>

      {/* Первый экран: те же .hero/.hero-in/.hero-pic, чтобы высота совпала
          с настоящей и пульт поиска ниже не подпрыгнул. */}
      <div className="wrap">
      <section className="hero" aria-hidden="true">
        <div className="hero-in">
          <div className="skel skel-line" style={line(180, 12)} />
          <div className="skel" style={{ ...line('min(900px, 64vw)', 88), maxWidth: '100%', borderRadius: 10 }} />
          <div className="skel skel-line" style={{ ...line('min(48ch, 100%)', 16), marginTop: 4 }} />
          <div className="hero-go">
            <div className="skel skel-line" style={line(210, 22)} />
            <div className="go-row">
              <div className="skel" style={{ ...line(160, 50), borderRadius: 9999 }} />
              <div className="skel" style={{ ...line(140, 50), borderRadius: 9999 }} />
            </div>
            <div className="skel skel-line" style={line('min(46ch, 100%)', 14)} />
          </div>
        </div>
        <div className="hero-pic"><div className="skel skel-pic" /></div>
      </section>
      </div>

      <div className="wrap">
        {/* Пульт поиска */}
        <div className="console" aria-hidden="true">
          <div className="tabs">
            {[64, 64, 74].map((w, i) => (
              <div key={i} className="skel skel-line" style={{ ...line(w, 18), margin: '12px 8px' }} />
            ))}
          </div>
          <div className="row">
            {Array.from({ length: 4 }).map((_, i) => (
              <div className="cell" key={i}>
                <div className="skel skel-line" style={line(80, 10)} />
                <div className="skel" style={{ ...line('100%', 42), borderRadius: 8 }} />
              </div>
            ))}
            <div className="skel" style={{ ...line(120, 44), borderRadius: 9999, alignSelf: 'flex-end' }} />
          </div>
        </div>

        {/* Полоса результатов */}
        <div className="strip" aria-hidden="true">
          <div className="skel skel-line" style={line(220, 26)} />
          <div className="skel skel-line" style={line(90, 14)} />
        </div>

        {/* Сетка карточек: те же .item/.pic/.info, что и у настоящих. */}
        <div className="grid" aria-hidden="true">
          {Array.from({ length: 12 }).map((_, i) => (
            <div className="item skel-card" key={i}>
              <div className="pic">
                <div className="skel skel-pic" />
              </div>
              <div className="info">
                <div className="skel skel-line" style={line('45%', 22)} />
                <div className="skel skel-line" style={line('72%', 16)} />
                <div className="facts">
                  <div className="skel skel-line" style={line(64, 22)} />
                  <div className="skel skel-line" style={line(52, 22)} />
                  <div className="skel skel-line" style={line(48, 22)} />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
