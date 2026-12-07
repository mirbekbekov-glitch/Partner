import { NextResponse } from 'next/server';
import { deleteProof, isProofEntity, putProof } from '@/lib/db/proofs';
import { Forbidden } from '@/lib/db/errors';
import { explain } from '@/lib/db/report';

/**
 * Загрузка и удаление снимков переписок.
 *
 * Маршрут, а не server action: файл идёт потоком, и форма отправляет его
 * сама. Права проверяет слой доступа.
 */
function fail(e: unknown): Response {
  const status = e instanceof Forbidden ? 403 : 400;
  return NextResponse.json({ error: explain(e) }, { status });
}

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const entityType = String(form.get('entity_type') ?? '');
    const entityId = String(form.get('entity_id') ?? '');
    const note = String(form.get('note') ?? '');
    const file = form.get('file');

    if (!isProofEntity(entityType) || !entityId) {
      return NextResponse.json({ error: 'Не указана запись.' }, { status: 400 });
    }
    if (!(file instanceof Blob)) {
      return NextResponse.json({ error: 'Файл не пришёл.' }, { status: 400 });
    }

    const proof = await putProof(entityType, entityId, file, note);
    return NextResponse.json({ id: proof.id });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    await deleteProof(String(searchParams.get('id') ?? ''));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
