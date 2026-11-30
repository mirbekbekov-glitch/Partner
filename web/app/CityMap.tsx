import { withParam } from "@/lib/format";
import { t, type Lang } from "@/lib/i18n";

/**
 * Схема районов Бишкека.
 *
 * Это СХЕМА, а не карта, и названа она честно. Карта с метками требует
 * координат у каждого объекта, а их в базе нет: агент вводит адрес словами.
 * Рисовать метки «примерно» на настоящей карте нельзя — человек поедет
 * смотреть не туда.
 *
 * Схема делает то, ради чего карту и открывают: показывает, где в городе
 * что есть, и даёт нажать на район.
 *
 * ПОЧЕМУ СПИСОК РАЙОНОВ НЕ ЗАШИТ. Колонка zone — свободный текст, а не
 * перечисление: агент пишет район руками. Зашитый список рано или поздно
 * разойдётся с данными и начнёт врать — показывать пустым район, где есть
 * объекты, или скрывать район, которого в списке нет. Поэтому ячейки
 * строятся из того, что реально лежит в каталоге.
 *
 * Географию мы при этом не теряем: у известных названий есть место на
 * сетке — север сверху, юг снизу, Чүй поперёк центра. Незнакомое название
 * не выбрасывается, а становится обычной ячейкой следом. Так схема остаётся
 * правдивой и при аккуратном справочнике, и при разнобое в данных.
 */

/** Место на сетке для названий, которые мы умеем расположить географически. */
const PLACE: Record<string, { col: string; row: string }> = {
  // Крупные зоны — как их пишут сейчас.
  "Север":  { col: "1 / 4", row: "1 / 2" },
  "Восток": { col: "4 / 6", row: "2 / 3" },
  "Центр":  { col: "2 / 4", row: "2 / 3" },
  "Запад":  { col: "1 / 2", row: "2 / 3" },
  "Юг":     { col: "1 / 6", row: "3 / 4" },

  // Микрорайоны — если справочник станет подробнее, они встанут на свои места.
  "Ак-Орго": { col: "1 / 2", row: "1 / 2" },
  "Шлагбаум": { col: "2 / 3", row: "1 / 2" },
  "Аламедин-1": { col: "4 / 5", row: "1 / 2" },
  "Тунгуч": { col: "5 / 6", row: "1 / 2" },
  "Кызыл-Аскер": { col: "1 / 2", row: "2 / 3" },
  "Политех": { col: "4 / 5", row: "2 / 3" },
  "Восток-5": { col: "5 / 6", row: "2 / 3" },
  "Орто-Сай": { col: "2 / 3", row: "3 / 4" },
  "Мадина": { col: "3 / 4", row: "3 / 4" },
  "Юг-2": { col: "4 / 5", row: "3 / 4" },
  "Кок-Жар": { col: "5 / 6", row: "3 / 4" },
  "Джал": { col: "2 / 4", row: "4 / 5" },
  "Асанбай": { col: "4 / 6", row: "4 / 5" },
  "Чон-Арык": { col: "1 / 2", row: "4 / 5" },
};

export function CityMap({
  params, counts, current, base, lang,
}: {
  params: Record<string, string | string[] | undefined>;
  counts: Map<string, number>;
  current: string | null;
  /** Корень каталога на текущем языке: ссылка района обязана его сохранить. */
  base: string;
  lang: Lang;
}) {
  const d = t(lang);
  // Больше объектов — выше в списке: так незнакомые названия, которых может
  // быть много и по одному, не оттесняют настоящие районы.
  const zones = [...counts.entries()]
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ru"));

  if (zones.length === 0) return null;

  const placed = zones.some(([name]) => PLACE[name]);

  return (
    <section className="citymap">
      <div className="map-head">
        <h2>{d.mapTitle}</h2>
        <span className="key">{d.mapHint}</span>
      </div>

      <div className={placed ? "plan" : "plan plain"}>
        <span className="compass" aria-hidden="true">СЕВЕР</span>

        {/* Чүй поперёк центра — главная ось города. По ней север и юг
            читаются быстрее, чем по подписям. Без узнаваемых названий
            рисовать её незачем: она ничего не объясняет. */}
        {placed ? <span className="avenue" aria-hidden="true"><i>Чүй</i></span> : null}

        {zones.map(([name, n]) => {
          const at = PLACE[name];
          const style = at
            ? ({ gridColumn: at.col, gridRow: at.row } as React.CSSProperties)
            : undefined;
          return (
            <a
              key={name}
              className="zone-cell"
              style={style}
              href={withParam(params, "zone", current === name ? null : name, base)}
              aria-current={current === name ? "true" : undefined}
            >
              <b>{name}</b>
              <small className="num">{n}</small>
            </a>
          );
        })}

        {/* Горы на юге: без них схема — просто сетка прямоугольников. */}
        <span className="ridge" aria-hidden="true">
          <svg viewBox="0 0 600 40" preserveAspectRatio="none">
            <path d="M0 40 L60 16 L110 32 L170 6 L240 30 L300 12 L370 34 L430 14 L500 30 L560 10 L600 26 L600 40 Z" />
          </svg>
        </span>
      </div>
    </section>
  );
}
