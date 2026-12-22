import { AGENCY_NAME, AGENCY_PHONES, TELEGRAM_GROUP, agencyWhatsapp } from '@/lib/agency';
import { placeName, t, type Lang } from '@/lib/i18n';
import { catalogAgents, catalogCities } from '@/lib/db/catalog';
import { WhatsappBubble } from './WhatsappBubble';
import { LANDINGS } from '@/lib/landings';
import Image from 'next/image';
import logo from '../public/liberterra.png';
import logoDark from '../public/liberterra-dark.png';

/**
 * Подвал. Телефоны повторяются здесь намеренно: человек, долиставший
 * карточку до конца, не должен возвращаться наверх за номером.
 *
 * Города спрашивает сам, а не принимает свойством. Подвал стоит на трёх
 * страницах, и протаскивать через каждую из них одно и то же значение —
 * три места, где о нём можно забыть. Запрос дешёвый: различные значения
 * одной проиндексированной колонки.
 */
export async function CatalogFooter({ lang }: { lang: Lang }) {
  const d = t(lang);
  const place = placeName(await catalogCities(), d);
  /* Плавающая кнопка живёт здесь, а не на каждой из десяти страниц:
     подвал уже стоит на всех публичных, и одно место крепления значит
     одно место, где о ней можно забыть. Сама она position: fixed, так
     что до подвала долистывать не нужно.

     Запрос тот же, что у подвала по смыслу, и падение его не роняет:
     без агентов кнопка просто не рисуется. */
  const waLines = agencyWhatsapp(await catalogAgents().catch(() => []));
  return (
    <footer className="foot">
      <WhatsappBubble lines={waLines} label={d.waBubble} pick={d.waPick} />
      <div className="foot-in wrap">
        <div>
          <div className="brand">
            <Image src={logo} alt={AGENCY_NAME} className="on-light" />
            <Image src={logoDark} alt={AGENCY_NAME} className="on-dark" />
          </div>
          <p className="fine">{d.agencyLine(place)}</p>
        </div>
        <div>
          <h4>{d.phones}</h4>
          {AGENCY_PHONES.map((p) => (
            <a key={p.href} href={p.href} className="mono">{p.display}</a>
          ))}
        </div>
        {/* Группа стоит рядом с телефонами, а не под кабинетом агента:
            это вход для ТЕХ ЖЕ людей, что звонят, — им она и нужна.
            rel против noopener стоит всегда при target=_blank: без него
            открытая страница получает доступ к нашей через opener. */}
        <div>
          <h4>{d.tgGroup}</h4>
          <a href={TELEGRAM_GROUP.url} target="_blank" rel="noopener noreferrer">
            {TELEGRAM_GROUP.handle}
          </a>
          <p className="fine">{d.tgGroupLine}</p>
        </div>
        {/* Направления — ссылками с каждой страницы: так поисковик
            находит страницы под запросы и понимает, что они главные.
            Только на русском: самих страниц на других языках нет. */}
        {lang === 'ru' ? (
          <div>
            <h4>Направления</h4>
            {LANDINGS.map((l) => (
              <a key={l.slug} href={`/ru/${l.slug}`}>{l.h1}</a>
            ))}
          </div>
        ) : null}
        <div>
          <h4>{d.forAgents}</h4>
          <p className="fine">{d.cabinetLine}</p>
        </div>
      </div>
    </footer>
  );
}
