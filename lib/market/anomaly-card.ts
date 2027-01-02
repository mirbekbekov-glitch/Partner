import type { Anomaly } from './anomalies';
import { zoneOfPlace } from './bishkek-places';

/** Сообщение и находки в нём: отметка ставится только тому, что дошло. */
export type CardPart = { text: string; ids: string[] };

/** Телеграм режет на 4096 знаках; запас — на заголовок. */
const MAX_CHARS = 3800;

const money = (usd: number) => `$${Math.round(usd).toLocaleString('ru-RU')}`;
const percent = (dev: number) =>
  `${dev < 0 ? '−' : '+'}${Math.abs(Math.round(dev * 100))}%`;

/** Одна квартира собственника: цена, с чем сравнили, где, ссылка. */
function ownerBlock(a: Anomaly): string {
  const { row } = a;
  const what = [
    `${row.rooms}-комн.`,
    row.area ? `${row.area} м²` : null,
    row.floor ? `${row.floor}${row.floors_total ? `/${row.floors_total}` : ''} этаж` : null,
  ].filter(Boolean).join(', ');
  const sale = row.deal_type === 'sale';
  const basis = `${sale ? `${money(a.valueUsd)} за м², ` : ''}медиана ${money(a.medianUsd)} по ${a.segmentN}`
    + (a.conditionIgnored ? ', ремонт не учтён' : '');

  return [
    `${percent(a.dev)} · ${money(a.priceUsd)} · ${what}`,
    basis,
    [zoneOfPlace(row.place_code), row.address].filter(Boolean).join(', '),
    row.url,
  ].join('\n');
}

/** Приманки одного агентства строкой, с самой дешёвой ссылкой. */
function baitBlocks(baits: Anomaly[]): CardPart[] {
  const by = new Map<string, Anomaly[]>();
  for (const a of baits) {
    const name = a.row.seller_name?.trim() || 'Агентство без имени';
    by.set(name, [...(by.get(name) ?? []), a]);
  }
  return [...by]
    .sort(([, a], [, b]) => b.length - a.length)
    .map(([name, list]) => {
      const worst = list.reduce((a, b) => (b.dev < a.dev ? b : a));
      return {
        text: `${name} — ${list.length}, до ${percent(worst.dev)}: ${worst.row.url}`,
        ids: list.map((a) => a.row.id),
      };
    });
}

/** Заголовок едет с первым пунктом: отдельно он оставался в конце сообщения. */
function titled(title: string, [first, ...rest]: CardPart[]): CardPart[] {
  return first ? [{ text: `${title}\n\n${first.text}`, ids: first.ids }, ...rest] : [];
}

/**
 * Карточка для команды: сперва собственники ниже рынка, потом приманки.
 *
 * Не поместилась в одно сообщение — продолжается следующим; режем только
 * между объявлениями. Пустой список — отправлять нечего.
 */
export function anomalyCard(
  owners: Anomaly[], baits: Anomaly[], rate: { som: number; asOf: string },
): CardPart[] {
  const ownersOf = (deal: 'rent' | 'sale', title: string): CardPart[] => {
    const list = owners.filter((a) => a.row.deal_type === deal);
    return titled(title, list.map((a) => ({ text: ownerBlock(a), ids: [a.row.id] })));
  };
  const pieces: CardPart[] = [
    ...ownersOf('rent', '🔑 Собственники ниже рынка: аренда'),
    ...ownersOf('sale', '🏠 Собственники ниже рынка: продажа'),
    ...titled(
      '⚠️ Похоже на приманки агентств (дешевле медианы на 40% и больше)', baitBlocks(baits),
    ),
  ];
  if (pieces.length === 0) return [];

  const parts: CardPart[] = [{
    text: `Цены рынка, Бишкек. Курс НБКР ${rate.som} на ${rate.asOf.split('-').reverse().join('.')}`,
    ids: [],
  }];
  for (const piece of pieces) {
    const last = parts[parts.length - 1];
    if (last.text.length + piece.text.length + 2 > MAX_CHARS) {
      parts.push({ text: piece.text, ids: [...piece.ids] });
    } else {
      last.text += `\n\n${piece.text}`;
      last.ids.push(...piece.ids);
    }
  }
  return parts;
}
