import { t, type Lang } from "@/lib/i18n";
import type { CatalogObject } from "@/lib/types";
import {
  DEAL_LABEL,
  KIND_LABEL,
  formatArea,
  formatFloor,
  formatPrice,
  formatRooms,
  freshness,
} from "@/lib/format";

/**
 * Карточка объекта.
 *
 * `base` — корень каталога на текущем языке. Без него ссылка ведёт на
 * /object/<id>, тот перенаправляет по Accept-Language, и человек,
 * читающий английскую витрину с русским браузером, после первого же
 * клика оказывается на русской странице.
 */
export function ObjectCard({
  item,
  lang,
  base = "",
}: {
  item: CatalogObject;
  lang?: Lang;
  base?: string;
}) {
  const fresh = freshness(item.actual_at, lang);
  const params = [
    formatRooms(item.rooms, lang),
    formatArea(item.area),
    formatFloor(item.floor, item.floors_total, lang),
  ].filter((x): x is string => x !== null);

  const cover = item.photos[0];

  return (
    <a className="card" href={`${base}/object/${item.id}`}>
      {cover ? (
        <img
          className="cover"
          src={`/photo/${cover}`}
          alt={`${lang ? (t(lang).kinds[item.kind] ?? KIND_LABEL[item.kind]) : KIND_LABEL[item.kind]}, ${item.address}`}
          loading="lazy"
          decoding="async"
        />
      ) : (
        <span className="cover cover-empty">{lang ? t(lang).noPhoto : "Фотографий пока нет"}</span>
      )}
      {/* Тип сделки — красной плашкой на снимке, как в макете: это первое,
          что человек ищет глазами в сетке карточек. */}
      <span className="deal-badge">{lang ? t(lang)[item.deal_type === "sale" ? "forSale" : "forRent"] : DEAL_LABEL[item.deal_type]}</span>

      <span className="price-row">
        <span className="price">
          {formatPrice(item.price, item.currency, item.deal_type, lang)}
        </span>
        <span className={`fresh-dot fresh-${fresh.tone}`}>{fresh.label}</span>
      </span>
      <span className="addr">{item.address}</span>

      {/* Параметры серыми плашками, а не строкой через точку: так они
          читаются как набор фактов, а не как предложение. */}
      <span className="params">
        <span>{lang ? (t(lang).kinds[item.kind] ?? KIND_LABEL[item.kind]) : KIND_LABEL[item.kind]}</span>
        {item.zone && <span>{item.zone}</span>}
        {params.map((p) => (
          <span key={p}>{p}</span>
        ))}
      </span>
    </a>
  );
}
