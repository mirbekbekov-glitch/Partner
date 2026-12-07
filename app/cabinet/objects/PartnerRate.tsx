'use client';

import { useEffect, useRef, useState } from 'react';
import { money } from '@/lib/list-params';

/**
 * Поле «партнёру» с пересчётом доли комиссии в процент от сделки.
 *
 * Зачем. В базе и в договоре процент партнёра — это процент ОТ СДЕЛКИ: от
 * месячной платы при аренде, от цены при продаже. А думает агент не так.
 * Он думает долями СВОЕЙ комиссии: кому половину, кому треть, кому
 * четверть — потому что агентство, в котором он работает, тоже берёт
 * своё, и отдать половину получается не всегда.
 *
 * Между этими двумя способами агент считал в уме, и это та арифметика, в
 * которой ошибаются молча: при комиссии 2 % «треть» — это 0,67 % от
 * цены, а написанные вместо этого 0,5 % выглядят так же правдоподобно.
 * Ошибку замечают не при вводе, а при расчёте с партнёром.
 *
 * Поэтому полей два, и в любом из них агент пишет сам: долю своей
 * комиссии или сразу процент от сделки. Второе считается из первого, и
 * подпись всегда говорит обе величины и деньги: «33 % нашей комиссии —
 * это 0,7 % от цены — 1 015 $». Хранится по-прежнему процент от сделки:
 * менять смысл
 * колонки ради удобства ввода значило бы переписывать и витрину, и
 * кабинет, и расчёт комиссии.
 *
 * Комиссию, цену и валюту компонент читает из ЖИВОЙ формы, а не из
 * свойств: в форме объекта их тут же и правят, и подпись, посчитанная по
 * старому значению, врала бы ровно в тот момент, когда на неё смотрят.
 * Чего в форме нет — приходит свойством (в форме договора цены нет).
 */

type Props = {
  dealType: 'rent' | 'sale';
  defaultValue?: string;
  /** Цена объекта — когда её нет в самой форме. */
  price?: number | null;
  currency?: string;
};

/** Базовое правило комиссии — то же, что в commission.ts. */
const BASE = { rent: 50, sale: 2 };

/** «16,5» ← 16.5. Десятая доля процента — то, что хранит база. */
const pct = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');

function num(text: string | undefined | null): number | null {
  if (!text) return null;
  const v = Number(text.replace(',', '.').replace(/\s/g, ''));
  return Number.isFinite(v) ? v : null;
}

export function PartnerRate({ dealType, defaultValue = '', price, currency }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState(defaultValue);
  const [shareText, setShareText] = useState('');
  const [form, setForm] = useState<{
    commission: number | null; price: number | null; currency: string | null;
  }>({ commission: null, price: null, currency: null });

  useEffect(() => {
    const element = box.current?.closest('form');
    if (!element) return;

    const field = (name: string) =>
      (element.elements.namedItem(name) as HTMLInputElement | null)?.value;

    const read = () => setForm({
      commission: num(field('commission_percent')),
      price: num(field('price')),
      currency: field('currency') ?? null,
    });

    read();
    element.addEventListener('input', read);
    element.addEventListener('change', read);
    return () => {
      element.removeEventListener('input', read);
      element.removeEventListener('change', read);
    };
  }, []);

  const rent = dealType === 'rent';
  const ofWhat = rent ? 'от месяца' : 'от цены';
  // Пустая комиссия — не ноль, а базовое правило: именно оно и сработает.
  const commission = form.commission ?? BASE[dealType];
  const amount = form.price ?? price ?? null;
  const unit = form.currency ?? currency ?? '';

  const rate = num(value);
  const share = rate !== null && commission > 0 ? (rate / commission) * 100 : null;

  /* Два поля на одно число: агент пишет то, что знает. Один знает долю
     («отдаю тридцать процентов своей»), другой — условие договора («1 %
     от цены»). Пересчёт идёт в обе стороны, и ведущим считается то поле,
     в котором сейчас печатают: иначе округление второго поля тут же
     возвращалось бы в первое и портило набранное. */
  const typeShare = (text: string) => {
    setShareText(text);
    const v = num(text);
    setValue(v === null ? '' : pct((commission * v) / 100));
  };

  const typeRate = (text: string) => {
    setValue(text);
    const v = num(text);
    setShareText(v === null || commission <= 0 ? '' : pct((v / commission) * 100));
  };

  // Поле доли пустое, а процент задан (пришёл из договора) — показываем
  // посчитанную долю: агенту незачем выводить её самому.
  const shareShown = shareText || (share === null ? '' : pct(share));

  return (
    <div className="field s1" ref={box}>
      <label className="key" htmlFor="partner_share">Партнёру — доля нашей комиссии, %</label>
      <input id="partner_share" type="text" inputMode="decimal"
             value={shareShown} onChange={(e) => typeShare(e.target.value)}
             placeholder="50" />

      <label className="key" htmlFor="partner_rate" style={{ marginTop: 8 }}>
        или сразу %&nbsp;{ofWhat}
      </label>
      <input id="partner_rate" name="partner_rate" type="text" inputMode="decimal"
             value={value} onChange={(e) => typeRate(e.target.value)}
             placeholder={rent ? '20' : '1'} />

      <p className="key">
        {rate === null ? (
          <>Пусто — половина комиссии. Ноль значит ноль: клиентов ищу сам.</>
        ) : (
          <>
            {share !== null ? `${pct(share)} % нашей комиссии — это ` : ''}
            {pct(rate)} % {ofWhat}
            {amount !== null && amount > 0
              // Целыми: копейки в прикидке комиссии — шум, а не точность.
              ? ` — ${money(Math.round((amount * rate) / 100), unit)}`
              : ''}
            {commission > 0 ? ` (наша — ${pct(commission)} %)` : ''}
          </>
        )}
      </p>
    </div>
  );
}
