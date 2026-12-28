import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import type { Metadata } from 'next';
import { catalogObject, catalogAgent, catalogAgents, catalogRate } from '@/lib/db/catalog';
import { allPhotos, firstPhoto, publicMoney, parseCatalogFilters } from '@/lib/catalog-params';
import type { Money } from '@/lib/fx';
import { t, spaceName, LANGS, isLang, type Lang } from '@/lib/i18n';
import { agencyLines } from '@/lib/agency';
import { siteUrl } from '@/lib/site';
import { listingSchema } from '@/lib/listing-schema';
import { partnerOffers } from '@/lib/db/cobroke';
import { partnerLabel } from '@/lib/partner-label';
import { CatalogHeader } from '../../../CatalogHeader';
import { CatalogFooter } from '../../../CatalogFooter';
import { RequestPitch } from '../../../RequestPitch';
import { Facade } from '../../../Facade';
import { AgentFace } from '../../../AgentFace';
import { LeadForm } from '../../../LeadForm';
import { ContactRow } from '../../../ContactRow';
import { Tour360 } from '../../../Tour360';
import { Description } from './Description';
import { Gallery } from './Gallery';
import { ObjectHead, objectName } from './ObjectHead';
import { ViewCounter } from './ViewCounter';

/* СТРАНИЦА ДИНАМИЧЕСКАЯ САМА ПО СЕБЕ: она читает searchParams (валюту,
 * выбранную в каталоге), и этого Next довольно, чтобы собирать её на
 * каждый запрос.
 *
 * Прежний `force-dynamic` стоял здесь зря и стоил дорого: с ним
 * notFound() терял код ответа. Несуществующее объявление отдавалось с
 * 200 OK и заголовком «Страница не найдена» — то есть сайт говорил
 * роботу «всё хорошо» там, где объявления нет. Снятое с публикации
 * оставалось бы в выдаче, а любой монитор считал бы мёртвую ссылку
 * живой.
 *
 * Проверено на боевом: notFound() из слоя без force-dynamic отдаёт 404,
 * а из страницы с ним — 200. */

type Row = {
  id: string;
  kind: string;
  deal_type: 'rent' | 'sale';
  address: string;
  city: string;
  zone: string | null;
  rooms: number | null;
  area: number | null;
  floor: number | null;
  floors_total: number | null;
  price: number;
  currency: string;
  photos: unknown;
  description: string | null;
  published_at: string;
  actual_at: string;
};

/**
 * Карточка объекта из витрины.
 *
 * Черновик и снятый объект отдают НИЧЕГО, и страница отвечает 404. Это не
 * вежливость: иначе по прямой ссылке видна устаревшая цена, а существование
 * черновика выясняется перебором идентификаторов.
 */
async function load(id: string) {
  try {
    return await catalogObject(id);
  } catch {
    // База недоступна — это не «объекта нет». Пусть страница ответит
    // ошибкой, а не выдумает 404 о существующем объекте.
    throw new Error('Каталог недоступен');
  }
}

export async function generateMetadata(
  { params }: { params: Promise<{ lang: string; id: string }> },
): Promise<Metadata> {
  const { lang: raw, id } = await params;
  const lang = isLang(raw) ? raw : 'ru';
  const d = t(lang);
  const o = await load(id);
  if (!o) return { title: d.notFound };
  const what = `${spaceName(lang, o)}${o.rooms ? `, ${o.rooms} ${d.roomsShort}` : ''}`;
  const name = objectName(lang, o);
  const title = `${name} — ${publicMoney(lang, o.price, o.currency)}`;
  const description = `${o.deal_type === 'sale' ? d.sale : d.rent}: ${what}, ${o.address}.`;
  const photo = firstPhoto(o.photos);

  return {
    title,
    description,
    alternates: {
      // Канонический адрес — слаг: он и есть страница. По
      // идентификатору сюда ещё приходят со старых ссылок, и робот
      // должен знать, какой из двух адресов считать настоящим.
      canonical: `/${lang}/objects/${o.slug ?? id}`,
      languages: Object.fromEntries(LANGS.map((l) => [l, `/${l}/objects/${o.slug ?? id}`])),
    },
    // Превью при пересылке: фотография самого объекта говорит получателю
    // больше любой нарисованной карточки. Если фотографии нет, ключ
    // images не задаём — тогда подхватится общая карточка каталога из
    // app/opengraph-image.tsx, а не пустое место.
    openGraph: {
      type: 'website',
      url: `/${lang}/objects/${o.slug ?? id}`,
      title,
      description,
      ...(photo ? { images: [{ url: photo, alt: name }] } : {}),
    },
  };
}

export default async function PublicObject({
  params,
  searchParams,
}: {
  params: Promise<{ lang: Lang; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { lang, id } = await params;
  // Валюта приходит тем же параметром, что и в каталоге: человек выбрал
  // её там, перешёл сюда — и видит ту же.
  const chosen = parseCatalogFilters(await searchParams).money;
  const fx = await catalogRate().catch(() => null);
  const rate = fx?.som_per_unit ?? null;
  const money: Money | null = rate ? (chosen ?? 'USD') : null;
  const d = t(lang);
  const o = await load(id);

  // Снятый с публикации объект исчезает из витрины, и страница честно
  // становится 404 — вместо того чтобы показывать устаревшую цену.
  if (!o) notFound();

  /* СТАРАЯ ССЫЛКА УВОДИТ НА НОВУЮ.
   *
   * Ссылки с хешем уже разошлись по перепискам и поисковой выдаче.
   * Сломать их значило бы обменять живых посетителей на красоту адреса,
   * поэтому страница открывается по обоим — но по идентификатору не
   * остаётся: перенаправление постоянное, и вес ссылки переезжает на
   * слаг вместо того, чтобы делиться между двумя адресами одного
   * объявления. */
  if (o.slug && id !== o.slug) permanentRedirect(`/${lang}/objects/${o.slug}`);

  // Соброкеридж — отдельным запросом, со своим условием доступа. Сбой не
  // должен ронять страницу объекта: без доли она остаётся объявлением.
  const offer = (await partnerOffers([o.id]).catch(() => new Map())).get(o.id) ?? null;

  // Кто ведёт объект. Витрина отдаёт ровно три поля — имя, год начала
  // работы и номер в реестре, и только подтверждённый администратором.
  // Телефона агента здесь нет: звонить предлагается по номерам ниже.
  // Запрос необязательный: если агента не нашли, страница просто обходится
  // без блока, а не ломается.
  const agent = await catalogAgent(o.id).catch(() => null);

  /* Номера подписаны именами. Отдельного номера у площадки нет, за
     каждым сидит живой агент — и посетитель должен видеть, кому звонит,
     а не думать, что попадёт в контору. Имена из базы: список агентов
     публичный, а написанные рядом со списком устарели бы молча.
     Номер ведущего агента сюда не повторяется: он стоит в его карточке. */
  const lines = agencyLines(await catalogAgents().catch(() => []), agent?.phone);
  const years = agent?.works_since ? new Date().getFullYear() - agent.works_since : null;

  const name = objectName(lang, o);
  const photos = allPhotos(o.photos);
  // В галерее три места. Фотографий может не быть вовсе или быть одна —
  // остальные занимает рисунок, чтобы сетка не разъезжалась.
  const slots = [0, 1, 2].map((i) => ({
    photo: photos[i] ?? null,
    facade: <Facade o={o} variant={i} alt={d.drawingAlt} />,
    // Подпись ищется по адресу снимка, а не по его номеру: порядок
    // снимков агент меняет, и подпись по номеру съехала бы под чужую
    // фотографию молча.
    caption: photos[i] ? o.photo_captions[photos[i]!] ?? null : null,
  }));

  // Все снимки — для просмотра на весь экран. В сетке три, и до
  // четвёртого раньше было не добраться вовсе.
  const shots = photos.map((src) => ({ src, caption: o.photo_captions[src] ?? null }));

  // Разметка для поисковика. «<» внутри описания закрыл бы <script>
  // раньше времени и оставил бы остаток JSON в вёрстке, поэтому экранируем
  // его — это обязательная мера для любого JSON внутри тега, а не
  // перестраховка.
  const schema = JSON.stringify(
    listingSchema(o, lang, `${name} — ${publicMoney(lang, o.price, o.currency)}`),
  ).replace(/</g, '\\u003c');

  return (
    <div className="look objpage">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: schema }} />
      <CatalogHeader lang={lang} money={money} />
      {/* Счётчик просмотров. Отмечает интерес к объявлению, по которому
          потом видно, дело в цене или в фотографиях. Ничего не рисует. */}
      <ViewCounter id={o.id} />
      <div className="wrap">
        <Link className="back" href={`/${lang}`}>{d.toAll}</Link>

        <Gallery lang={lang} slots={slots} shots={shots} />

        <div className="detail">
          <div>
            <ObjectHead
              lang={lang} o={o} money={money} rate={rate} asOf={fx?.as_of ?? null}
              share={`${name} — ${publicMoney(lang, o.price, o.currency)}`}
              partner={offer ? partnerLabel(lang, offer) : null}
            />

            {/* Тур стоит после цены и характеристик, до описания: снимки
                решают, смотреть ли дальше, а тур — то, ради чего
                остаются на странице. Нет панорам — нет и блока. */}
            {o.panoramas.length > 0 ? (
              <Tour360
                title={d.tourTitle}
                rooms={o.panoramas.map((p) => ({
                  key: p.key, url: p.url, room: p.room, w: p.w, h: p.h,
                  links: p.links ?? [],
                }))}
              />
            ) : null}

            {/* Описание и адрес остаются на языке агента: машинный перевод
                характеристик жилья врёт слишком дорого. */}
            {o.description ? (
              <section className="desc sheet">
                <h2>{d.about}</h2>
                <Description lang={lang} text={o.description} />
              </section>
            ) : null}
          </div>

          <div className="aside">
            {/* Агент первым: позвонить быстрее, чем заполнять форму. */}
            {agent ? (
              <div className="agent-card">
                <span className="key">{d.agentLeads}</span>
                {/* Ссылка на страницу агента: клиент хочет знать, с кем
                    имеет дело, и список его объектов отвечает на это
                    лучше любого описания. */}
                <Link className="agent-row" href={`/${lang}/agents/${agent.id}`}>
                  <AgentFace name={agent.full_name} avatarKey={agent.avatar_key} />
                  <div>
                    <b>{agent.full_name}</b>
                    {years !== null && years >= 0 ? (
                      <span className="mini">{d.agentYears(years)}</span>
                    ) : null}
                  </div>
                </Link>
                {/* Связь с тем, кто ведёт объект: номер и мессенджеры.
                    Раньше здесь не было ничего, а звонок шёл в отдел
                    продаж — решение владельца площадки изменилось в
                    пользу скорости ответа. */}
                {/* Текст готовится ЗДЕСЬ, а не в компоненте связи: только
                    страница объекта знает, о каком объекте речь. Цена — из
                    объявления, в валюте собственника, а не пересчитанная:
                    клиент цитирует то, что увидел, и пересчёт в его
                    сообщении выглядел бы торгом ещё до разговора. */}
                <ContactRow
                  lang={lang}
                  contact={agent}
                  message={d.waText(
                    name,
                    publicMoney(lang, o.price, o.currency),
                    siteUrl(`/${lang}/objects/${o.slug ?? o.id}`),
                  )}
                />
                {agent.certificate_no ? (
                  <p className="registry">
                    {d.agentRegistry(agent.certificate_no)}
                    <span className="key">{d.agentRegistryNote}</span>
                  </p>
                ) : null}
              </div>
            ) : null}
            <div className="panel-card">
              <h2>{d.viewObject}</h2>
              <p className="note">{d.leadNote}</p>
              <LeadForm lang={lang} objectId={o.id} address={name} />
            </div>
            <div className="callout">
              <b>{d.callNow}</b>
              <span className="mini">{d.salesDept}</span>
              {lines.map((p) => (
                <a key={p.href} href={p.href} className="mono">
                  {p.display}
                  {p.name ? <span className="key">{p.name}</span> : null}
                </a>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Вход в форму заявки. Раньше он был в шапке кнопкой; теперь на
          главной подпись «Оставить заявку» стоит над развилкой первого
          экрана, а на внутренних страницах формой заканчивается
          страница — там же, где человек понимает, что нужного не нашёл. */}
      <RequestPitch lang={lang} />
      <CatalogFooter lang={lang} />
    </div>
  );
}
