import { isStubName } from './call-name';
import { nameWithoutPhone } from './requirement-title';

/**
 * Как назвать клиента: «Аймира · ОсОО Ромашка». Имени ещё нет — одна
 * компания, нет и её — null, и место занимает серое «без имени».
 */
export function clientTitle(name: string, company: string | null | undefined): string | null {
  const parts = [isStubName(name) ? '' : nameWithoutPhone(name), company?.trim() ?? ''];
  return parts.filter(Boolean).join(' · ') || null;
}
