import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { ObjectCard } from "./components";
import { fetchObject, fetchSimilar, noteObjectView } from "@/lib/catalog";
import { t, type Lang } from "@/lib/i18n";
import {
  capitalize,
  formatArea,
  formatPrice,
  floorValue,
  freshness,
} from "@/lib/format";

/**
 * Страница объекта, одна на все четыре языка.
 *
 * Переводятся ТОЛЬКО подписи интерфейса. Адрес и описание остаются как их
 * написал агент: машинный перевод описания недвижимости стоит дороже, чем
 * даёт, — «студия» и «комната в общежитии» по-английски разойдутся так, что
 * человек поедет смотреть не то.
 *
 * Язык приходит готовым из сегмента пути, а `base` — корень каталога на этом
 * языке: ссылка «ко всем объектам» и карточки похожих обязаны его сохранить,
 * иначе человек посреди просмотра проваливается на русскую версию.
 */
export async function ObjectView({
  id,
  lang,
  base,
}: {
  id: string;
  lang: Lang;
  base: string;
}) {
  const d = t(lang);
  const object = await fetchObject(id);

  // Открытие отмечается ЗДЕСЬ, а не в generateMetadata: та вызывается своим
  // чередом, и считать в обеих значило бы считать каждое открытие дважды.
  // Неопубликованный объект функция не считает сама — и отвечает так же, как
  // на несуществующий, чтобы по ней нельзя было проверять существование.
  if (object) {
    await noteObjectView(id, (await headers()).get("user-agent"));
  }
  if (!object) notFound();

  const kind = capitalize(d.kinds[object.kind] ?? object.kind, lang);
  const fresh = freshness(object.actual_at, lang);
  const similar = await fetchSimilar(object);

  const specs: Array<[string, string]> = [];
  specs.push([d.kind, kind]);
  specs.push([d.deal, object.deal_type === "sale" ? d.sale : d.rent]);
  if (object.zone) specs.push([d.zoneLabel, object.zone]);
  // В таблице характеристик слово уже стоит в заголовке строки, поэтому
  // здесь только число: иначе выходит «Комнат: 3 комнаты».
  if (object.rooms !== null) specs.push([d.roomsLabel, String(object.rooms)]);
  const area = formatArea(object.area);
  if (area) specs.push([d.areaLabel, area]);
  const floor = floorValue(object.floor, object.floors_total);
  if (floor) specs.push([d.floorLabel, floor]);

  return (
    <div className="wrap">
      <a className="back" href={base}>
        {d.toAll}
      </a>

      <article className="object">
        <div>
          <h1>
            {kind}, {object.address}
          </h1>
          <p className="lede">
            {object.deal_type === "sale" ? d.forSale : d.forRent}
            {object.zone ? ` · ${object.zone}` : ""}
          </p>
          {object.photos.length > 0 ? (
            <div
              className={`gallery${object.photos.length === 1 ? " gallery-one" : ""}`}
            >
              {object.photos.map((key, i) => (
                <img
                  key={key}
                  src={`/photo/${key}`}
                  alt={`${kind}, ${object.address}, ${d.photoAlt(i + 1)}`}
                  loading={i === 0 ? "eager" : "lazy"}
                  decoding="async"
                />
              ))}
            </div>
          ) : (
            <div className="gallery-empty">{d.galleryEmpty}</div>
          )}
          {object.description && <p className="descr">{object.description}</p>}
        </div>

        <aside className="aside">
          <span className="price">
            {formatPrice(object.price, object.currency, object.deal_type, lang)}
          </span>
          <span className={`fresh-${fresh.tone}`}>{fresh.label}</span>

          <dl className="specs">
            {specs.map(([key, value]) => (
              <div key={key} style={{ display: "contents" }}>
                <dt>{key}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>

          {/* Контакты собственника в каталог не выносятся: это инвариант 4,
              и он держится политиками базы, а не решением этой страницы. */}
          <p className="note">{d.ownerNote}</p>
        </aside>
      </article>

      {similar.length > 0 && (
        <section className="similar">
          <h2>{d.similarTitle}</h2>
          <div className="grid">
            {similar.map((item) => (
              <ObjectCard key={item.id} item={item} lang={lang} base={base} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
