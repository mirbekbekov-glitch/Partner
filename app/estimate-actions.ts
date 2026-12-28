'use server';

import {
  estimateHome, estimateNote, homeSpec, type HomeResult, type HomeSpec,
} from '@/lib/db/public-estimate';
import { placeByName, zoneOfPlace } from '@/lib/market/bishkek-places';
import { submitRequest, type RequestResult } from './request-actions';

export type EstimateState =
  | null
  | { state: 'bad' }
  | (HomeResult & { spec: HomeSpec });

const reader = (fd: FormData) => (name: string) => String(fd.get(name) ?? '');

/** Посчитать. Телефон здесь не спрашивается: сначала ответ, потом просьба. */
export async function askEstimate(_prev: EstimateState, fd: FormData): Promise<EstimateState> {
  const spec = homeSpec(reader(fd));
  if (!spec) return { state: 'bad' };
  try {
    return { ...await estimateHome(spec), spec };
  } catch (e) {
    console.error('оценка на сайте не посчиталась', e);
    return { state: 'busy', spec };
  }
}

/**
 * Оставить номер после оценки — обычной заявкой собственника.
 *
 * Уходит тем же путём, что форма «Сдать или продать»: те же проверки
 * номера и повторов, та же лента и та же карточка в группе.
 */
export async function sendEstimate(
  prev: RequestResult | null, fd: FormData,
): Promise<RequestResult> {
  const spec = homeSpec(reader(fd));
  if (!spec) return { ok: false, code: 'BAD_INPUT' };

  const out = new FormData();
  for (const k of ['phone', 'name', 'website', 'consent']) {
    const v = fd.get(k);
    if (v !== null) out.set(k, v);
  }
  out.set('offer_deal', spec.deal);
  out.set('space_type', 'flat');
  out.set('rooms', String(spec.rooms));
  out.set('city', 'Бишкек');
  out.set('district', zoneOfPlace(placeByName(spec.place)) ?? '');
  out.set('wishes', await estimateNote(spec).catch(() => 'Собственник оценил квартиру на сайте.'));
  out.set('source', 'оценка на сайте');
  return submitRequest(prev, out);
}
