import { publicMoney } from './catalog-params';
import { t, type Lang } from './i18n';
import { money } from './list-params';

/**
 * Условие партнёру словами — одно правило на витрину и на кабинет.
 *
 * Названный процент показывается вместе с деньгами, сумма — просто
 * суммой. Не названо ничего — так и сказано: раньше на этом месте стояла
 * «половина комиссии», и агенты спрашивали, откуда взялось обещание,
 * которого они не давали.
 */
const comma = (n: number) => String(n).replace('.', ',');

export function partnerLabel(
  lang: Lang,
  offer: { named: boolean; rate: number | null; amount: number | null; currency: string },
): string {
  const d = t(lang);
  if (!offer.named) return d.partnerUnset;
  const sum = offer.amount === null ? null : publicMoney(lang, offer.amount, offer.currency);
  if (offer.rate === null) return d.partnerFee(sum ?? '');
  return d.partnerShare(comma(offer.rate)) + (sum ? ` · ${sum}` : '');
}

/** То же для кабинета, без слова «партнёру». Пусто — условие не названо. */
export function partnerWords(
  m: { partner_rate: number | null; partner_amount: number | null },
  currency: string,
): string | null {
  if (m.partner_amount === null) return null;
  const sum = money(m.partner_amount, currency);
  return m.partner_rate === null ? sum : `${comma(m.partner_rate)}% · ${sum}`;
}
