/**
 * Карточка объекта для превью при пересылке.
 *
 * Зачем отдельно от app/opengraph-image.tsx. Объявления без фотографии
 * уходят в Telegram текстом, и мессенджер рисует превью из og:image. До
 * этого файла там оказывалась ОБЩАЯ карточка каталога — знак агентства и
 * «Real estate in Bishkek». Человеку в ленте она не говорила ни адреса, ни
 * цены: одна и та же картинка на все объявления.
 *
 * Снимок объекта, если он есть, по-прежнему важнее нарисованной карточки —
 * generateMetadata в page.tsx задаёт images явно и перекрывает этот файл.
 * Сюда попадают только объекты без снимков.
 *
 * Стоковую фотографию «похожей квартиры» сюда ставить нельзя, хотя соблазн
 * есть: получатель принял бы её за снимок этого объекта. Поэтому карточка
 * рисуется из того, что про объект достоверно известно.
 *
 * Шрифт приходит байтами через `?inline`, как и знак: карточку рисует
 * Worker, и readFile из документации Next здесь недоступен, а поход в сеть
 * за Google Fonts был бы лишним отказом, видимым только в чужом мессенджере.
 *
 * Manrope — шрифт дизайн-системы, но Ң и ң в нём отсутствуют, а в
 * кыргызских адресах они встречаются. Без запасного начертания буква
 * пропадала бы молча, и адрес на карточке читался бы с дырой. Запасной
 * файл несёт ровно эти два знака и весит около килобайта.
 */
import { ImageResponse } from 'next/og';
import { catalogObject } from '@/lib/db/catalog';
import { publicMoney } from '@/lib/catalog-params';
import { t, spaceName, isLang } from '@/lib/i18n';
import { AGENCY_NAME, AGENCY_PHONES } from '@/lib/agency';
import logo from '../../../../public/liberterra.png?inline';
import manrope500 from '../../../../assets/fonts/manrope-500.ttf?inline';
import manrope800 from '../../../../assets/fonts/manrope-800.ttf?inline';
import fallback500 from '../../../../assets/fonts/fallback-ng-500.ttf?inline';
import fallback800 from '../../../../assets/fonts/fallback-ng-800.ttf?inline';

export const dynamic = 'force-dynamic';

export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const alt = `${AGENCY_NAME} — объявление`;

/** Байты файла из строки `data:...;base64,...`, которую отдаёт `?inline`. */
function bytes(dataUrl: string): ArrayBuffer {
  const binary = atob(dataUrl.slice(dataUrl.indexOf('base64,') + 7));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out.buffer;
}

const FONTS = [
  { name: 'Manrope', data: bytes(manrope500), weight: 500 as const, style: 'normal' as const },
  { name: 'Manrope', data: bytes(manrope800), weight: 800 as const, style: 'normal' as const },
  { name: 'NgFallback', data: bytes(fallback500), weight: 500 as const, style: 'normal' as const },
  { name: 'NgFallback', data: bytes(fallback800), weight: 800 as const, style: 'normal' as const },
];

// Длинный адрес уводит цену за нижний край полотна. Обрезаем по знакам, а
// не по словам: «Ахунбаева/Шота Руставели» режется в любом месте лучше,
// чем выпадает целиком.
const clamp = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

export default async function Image(
  { params }: { params: Promise<{ lang: string; id: string }> },
) {
  const { lang: raw, id } = await params;
  const lang = isLang(raw) ? raw : 'ru';
  const d = t(lang);

  // Объекта нет или база молчит — отдаём карточку с одним знаком. Пустое
  // место в мессенджере выглядит как сломанная ссылка.
  const o = await catalogObject(id).catch(() => null);

  const specs: string[] = [];
  if (o?.rooms) specs.push(`${o.rooms} ${d.roomsShort}`);
  if (o?.area) specs.push(`${o.area} ${d.sqm}`);
  if (o?.floor && o.floors_total) specs.push(`${o.floor}/${o.floors_total} ${d.floorShort}`);
  else if (o?.floor) specs.push(`${o.floor} ${d.floorShort}`);
  if (o?.city) specs.push(o.city);

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: '#F0EDE8',
          color: '#1C1C1A',
          padding: '64px 72px',
          fontFamily: 'Manrope, NgFallback',
        }}
      >
        <img src={logo} width={304} height={66} alt="" />

        {o ? (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: 34, fontWeight: 500, color: '#6B6B66' }}>
              {`${o.deal_type === 'sale' ? d.sale : d.rent} · ${spaceName(lang, o)}`}
            </div>
            <div style={{ display: 'flex', fontSize: 64, fontWeight: 800, letterSpacing: -1.5,
                          marginTop: 14 }}>
              {clamp(o.address, 34)}
            </div>
            <div style={{ display: 'flex', fontSize: 54, fontWeight: 800, color: '#BE2C28',
                          marginTop: 16 }}>
              {publicMoney(lang, o.price, o.currency)}
            </div>
            {specs.length ? (
              <div style={{ display: 'flex', fontSize: 30, fontWeight: 500, color: '#6B6B66',
                            marginTop: 16 }}>
                {specs.join(' · ')}
              </div>
            ) : null}
          </div>
        ) : (
          <div style={{ display: 'flex', fontSize: 52, fontWeight: 800 }}>
            {AGENCY_NAME}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
          {/* Та же красная черта, что отделяет разделы на сайте. */}
          <div style={{ display: 'flex', width: 72, height: 6, background: '#BE2C28' }} />
          <div style={{ display: 'flex', fontSize: 30, fontWeight: 500, color: '#6B6B66' }}>
            {AGENCY_PHONES[0].display}
          </div>
        </div>
      </div>
    ),
    { ...size, fonts: FONTS },
  );
}
