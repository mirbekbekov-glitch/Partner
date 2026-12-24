import 'server-only';
import { all } from './sql';
import { currentAgent } from './session';
import { commissionShares, commissionTotal, parseRule, partnerNamed } from './commission';
import { fromMinor } from './money';

/**
 * Соброкеридж на витрине: сколько ведущий агент отдаёт тому, кто приведёт
 * клиента.
 *
 * Зачем на публичных страницах. Агент из другого агентства приходит на
 * сайт не как клиент: он смотрит, стоит ли звонить по объекту. Процент
 * партнёру — единственное, что отвечает на этот вопрос, и без него он
 * звонит наугад или не звонит вовсе.
 *
 * ПОЧЕМУ ОТДЕЛЬНЫЙ МОДУЛЬ, А НЕ ПОЛЕ В catalog.ts. Там записано правило:
 * про собственника, агента и комиссию в публичную выдачу не попадает
 * ничего. Правило верное — витрину читает кто угодно, — и ломать его
 * ради одного поля нельзя: следующее поле добавят, сославшись на это.
 * Поэтому доля партнёра едет не вместе с карточкой, а отдельным запросом,
 * у которого своё условие доступа.
 *
 * КОМУ ВИДНО. Только агенту, вошедшему в кабинет. Клиенту эти деньги не
 * показываются: он узнал бы, сколько агентство берёт себе и сколько
 * готово отдать, а это рычаг в торге против нас же. Проверка здесь одна
 * на все страницы — иначе страница, добавленная завтра, забудет её.
 *
 * СЧИТАЕТСЯ ТЕМ ЖЕ, ЧЕМ В КАБИНЕТЕ (commission.ts): процент партнёра —
 * это процент ОТ СДЕЛКИ, от цены при продаже и от месячной платы при
 * аренде. Две разные формулы для одного числа рано или поздно разошлись
 * бы, и агент, увидевший на витрине одно, а в кабинете другое, перестал
 * бы верить обоим.
 */
export type PartnerOffer = {
  /** Назвал ли агент условие. Нет — витрина говорит «не указано», а не обещает за него. */
  named: boolean;
  /** Процент от сделки. Пусто — названа сумма или не названо ничего. */
  rate: number | null;
  /** Сколько это в деньгах объекта. Пусто — условие не названо. */
  amount: number | null;
  currency: string;
};

/** В D1 на запрос не больше сотни значений; страница каталога меньше, но не всегда. */
const CHUNK = 90;

export async function partnerOffers(
  ids: string[],
): Promise<Map<string, PartnerOffer>> {
  const found = new Map<string, PartnerOffer>();
  if (ids.length === 0) return found;

  // Условие доступа, ради которого модуль и существует.
  if (!(await currentAgent())) return found;

  for (let at = 0; at < ids.length; at += CHUNK) {
    const part = ids.slice(at, at + CHUNK);
    const rows = await all<{
      id: string;
      deal_type: 'rent' | 'sale';
      price_minor: number;
      currency: string;
      commission_rule: string | null;
      partner_rate: number | null; partner_fee_minor: number | null;
    }>(
      `select o.id, o.deal_type, o.price_minor, o.currency,
              m.commission_rule, m.partner_rate, m.partner_fee_minor
         from objects o
         join mandates m on m.object_id = o.id and m.status = 'active'
        where o.id in (${part.map(() => '?').join(', ')})`,
      ...part,
    );

    for (const r of rows) {
      const total = commissionTotal(r.deal_type, r.price_minor, parseRule(r.commission_rule));
      const { closing } = commissionShares(total, {
        priceMinor: r.price_minor, rate: r.partner_rate, fee: r.partner_fee_minor,
      });
      found.set(r.id, {
        named: partnerNamed(r),
        rate: r.partner_rate,
        amount: partnerNamed(r) ? fromMinor(closing) : null,
        currency: r.currency,
      });
    }
  }

  return found;
}
