import type { Metadata } from 'next';
import { markProposalOpened, proposalByToken } from '@/lib/db/price-proposals';
import { CatalogHeader } from '../../../CatalogHeader';
import { CatalogFooter } from '../../../CatalogFooter';
import { Decide } from './Decide';
import { publicMoney } from '@/lib/catalog-params';
import { t, isLang, type Lang } from '@/lib/i18n';

/**
 * Предложение цены — страница для собственника.
 *
 * БЕЗ ВХОДА, как и КП: собственник не агент и регистрироваться не
 * станет. Ключ один — токен из ссылки, которую ему прислал агент.
 *
 * Страница показывает ровно то, что собственник должен решить: было,
 * стало, почему. Доводы — снимком на момент предложения: рынок меняется
 * каждый день, а человек должен видеть то же, что читал, когда
 * соглашался.
 *
 * Закрыта от поисковиков и не кешируется: за каждым адресом свой
 * собственник и своя цена.
 */
export const dynamic = 'force-dynamic';

export async function generateMetadata(
  { params }: { params: Promise<{ lang: string }> },
): Promise<Metadata> {
  const { lang } = await params;
  const d = t(isLang(lang) ? lang : 'ru');
  return { title: d.cenaTitle, robots: { index: false, follow: false } };
}

export default async function PricePage({
  params,
}: {
  params: Promise<{ lang: Lang; token: string }>;
}) {
  const { lang, token } = await params;
  const d = t(lang);

  const p = await proposalByToken(token).catch(() => null);

  // Устаревшая ссылка — не «страница не найдена». Собственник получил
  // её от человека, и голая 404 читается как «вас обманули».
  if (!p) {
    return (
      <>
        <CatalogHeader lang={lang} money={null} />
        <div className="wrap fav-page">
          <h1>{d.cenaTitle}</h1>
          <div className="fav-empty"><p className="key">{d.cenaGone}</p></div>
        </div>
        <CatalogFooter lang={lang} />
      </>
    );
  }

  if (p.status === 'pending') await markProposalOpened(token);

  const was = publicMoney(lang, p.was_price_minor / 100, p.currency);
  const now = publicMoney(lang, p.price_minor / 100, p.currency);

  return (
    <>
      <CatalogHeader lang={lang} money={null} />
      <div className="wrap cena-page">
        <h1>{d.cenaTitle}</h1>
        <p className="key">{p.address}</p>
        {p.agent_name ? <p className="key">{d.cenaFrom(p.agent_name)}</p> : null}

        <div className="cena-prices">
          <div>
            <span className="key">{d.cenaNow}</span>
            <strong className="cena-was">{was}</strong>
          </div>
          <div>
            <span className="key">{d.cenaNew}</span>
            <strong className="cena-new">{now}</strong>
          </div>
        </div>

        {p.reasons.length > 0 ? (
          <>
            <h2>{d.cenaWhy}</h2>
            <ul className="advice-why">
              {p.reasons.map((r) => <li key={r}>{r}</li>)}
            </ul>
          </>
        ) : null}

        {/* Решение и его последствия — рядом с кнопками, а не мелким
            шрифтом внизу: человек читает там, где нажимает. */}
        {p.status === 'pending' ? (
          <>
            <p>{d.cenaLead}</p>
            <Decide lang={lang} token={p.token} />
          </>
        ) : (
          <p className="ok">
            {p.status === 'approved' ? d.cenaApproved : d.cenaDeclined}
          </p>
        )}
      </div>
      <CatalogFooter lang={lang} />
    </>
  );
}
