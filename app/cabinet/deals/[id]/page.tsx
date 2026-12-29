import Link from 'next/link';
import { notFound } from 'next/navigation';
import { activityFeed, dealCard, objectPeople } from '@/lib/db/cabinet';
import { approvedColleagues } from '@/lib/db/agents';
import { Activities, type ActivityRow, type Colleague } from '../../Activities';
import { CardRail } from '../../CardRail';
import { ContactCell } from '../../HiddenContact';
import { money, day } from '@/lib/list-params';
import { KIND_LABEL, type Tone } from '@/lib/request-labels';
import { DealActions } from '../DealActions';
import { DealProgress } from '../DealProgress';
import { CallOutcomeBar, StageChecklist, type StageItem } from '../DealQuick';
import { OPEN_STAGE_RU, STAGE_TASKS } from '@/lib/deal-stages';
import { DEAL_STATUS_RU } from '../page';
import { telHref, phoneText } from '@/lib/contact-links';
import { WriteLinks } from '../../WriteLinks';

export const metadata = { title: 'Сделка' };

/** Тон статуса сделки: в работе — синий, закрыта — зелёный, сорвана — серый. */
const DEAL_TONE: Record<string, Tone> = {
  deposit: 'info', documents: 'info', signing: 'info', settlement: 'warn',
  closed: 'ok', failed: 'muted',
};

const ROLE_RU: Record<string, string> = {
  owner: 'собственник',
  co_owner: 'совладелец',
  proxy: 'по доверенности',
  contact_person: 'контактное лицо',
};

const firstPhoto = (v: string | null): string | null => {
  try {
    const list: unknown = JSON.parse(v ?? '[]');
    return Array.isArray(list) && typeof list[0] === 'string' ? list[0] : null;
  } catch {
    return null;
  }
};

export default async function DealCard({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  // Карточка отдаётся только стороне сделки: предикат стоит в самом
  // запросе, поэтому постороннему приходит «не найдено», а не отказ — так
  // по идентификатору не выясняется, что сделка существует.
  const [deal, activities, colleagues] = await Promise.all([
    dealCard(id),
    activityFeed('deal', id),
    approvedColleagues(),
  ]);

  if (!deal) notFound();

  const d = deal;
  const people = await objectPeople(d.object_id);
  const photo = firstPhoto(d.photos);

  // Чек-лист этапа: обязательные дела сверяются с задачами сделки по
  // тексту — поставленная задача «в задачах», отмеченная — «сделано».
  const stageKey = d.status as keyof typeof STAGE_TASKS;
  const tasks = ((activities ?? []) as ActivityRow[]).filter((a) => a.kind === 'task');
  const stageItems: StageItem[] = (STAGE_TASKS[stageKey] ?? []).map((body) => {
    const hit = tasks.filter((a) => a.body === body);
    return {
      body,
      state: hit.some((a) => a.done) ? 'done' : hit.length ? 'open' : 'none',
    };
  });

  // Только заполненное: прочерк на месте площади выглядел бы как данные.
  const facts = [
    { label: 'Комиссия итого', value: money(d.commission_total, d.currency) },
    { label: 'Listing-агенту', value: money(d.listing_share, d.currency) },
    { label: 'Closing-агенту', value: money(d.closing_share, d.currency) },
    { label: 'Вид', value: KIND_LABEL[d.kind] ?? d.kind },
    { label: 'Площадь', value: d.area ? `${d.area} м²` : '' },
    { label: 'Комнат', value: d.rooms ? String(d.rooms) : '' },
    { label: 'Район', value: d.zone ?? '' },
  ].filter((f) => f.value);

  return (
    <>
      <CardRail path={`/cabinet/deals/${d.id}`} back="/cabinet/deals" board={false} />
      {/* ГЛАВНОЕ НАВЕРХУ, как в карточке Битрикса: что за сделка, по
          какому объекту, на какую сумму и где она сейчас. Раньше люди,
          деньги и лента шли подряд одинаковыми плашками, и сумма
          комиссии терялась среди подписей. */}
      <p className="req-eyebrow">
        Сделка · {d.deal_type === 'sale' ? 'продажа' : 'аренда'}
        {' · '}
        <span className="tag" data-tone={DEAL_TONE[d.status]}>
          {DEAL_STATUS_RU[d.status] ?? d.status}
        </span>
        {' · начата '}{day(d.created_at)}
        {d.closed_at ? ` · завершена ${day(d.closed_at)}` : ''}
      </p>
      <h1 className="req-wish" style={{ marginBottom: 6 }}>{d.address}</h1>
      <p className="obj-price">
        {money(d.final_price ?? d.object_price, d.currency)}
        <span className="obj-per">
          {d.status === 'closed' ? ' финальная цена' : d.deal_type === 'rent' ? ' в месяц' : ' цена объекта'}
        </span>
      </p>

      <DealProgress status={d.status} />

      {d.failure_reason ? (
        <p className="warn" style={{ margin: '0 0 16px' }}>Сделка сорвана: {d.failure_reason}</p>
      ) : null}

      <div className="card-split">
        <div>
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="obj-photo" src={photo} alt={`Фото: ${d.address}`} />
          ) : null}

          <dl className="req-facts">
            {facts.map((f) => (
              <div key={f.label}>
                <dt>{f.label}</dt>
                <dd>{f.value}</dd>
              </div>
            ))}
          </dl>
          {d.is_indicative ? (
            <p className="tbl-note" style={{ marginTop: 8 }}>
              Комиссия считается от текущей цены объекта и изменится вместе с ней.
              Окончательные суммы фиксируются при закрытии сделки.
            </p>
          ) : null}

          {/* ЛЮДИ СДЕЛКИ — с телефонами. Сторонам идущей сделки инвариант 4
              открывает и клиента, и собственника: ради этого карточку и
              открывают. */}
          <div className="req-client" style={{ marginTop: 16 }}>
            <span className="key">Клиент</span>
            <ul className="people">
              <li>
                <div>
                  <span className="people-role">
                    {d.deal_type === 'sale' ? 'покупатель' : 'арендатор'}
                  </span>
                  {d.client_id ? (
                    <Link className="people-name" href={`/cabinet/contacts/${d.client_id}`}>
                      {d.client_name}
                    </Link>
                  ) : (
                    <ContactCell name={null} />
                  )}
                </div>
                {/* Те же кнопки, что на заявке: по сделке пишут столько
                    же, сколько звонят. */}
                {d.client_phone ? <WriteLinks phone={d.client_phone} /> : null}
              </li>
            </ul>

            <span className="key" style={{ display: 'block', marginTop: 16 }}>Объект</span>
            {people.length === 0 ? (
              <p className="warn">к объекту не привязан ни один контакт</p>
            ) : (
              <ul className="people">
                {people.map((m, i) => (
                  <li key={m.contact_id ?? `hidden-${i}`}>
                    <div>
                      <span className="people-role">{ROLE_RU[m.role] ?? m.role}</span>
                      {m.contact_id ? (
                        <Link className="people-name" href={`/cabinet/contacts/${m.contact_id}`}>
                          {m.name}
                        </Link>
                      ) : (
                        <ContactCell name={null} />
                      )}
                    </div>
                    {m.phone ? (
                      <a className="btn" href={telHref(m.phone)}>{phoneText(m.phone) ?? m.phone}</a>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}

            <p className="key" style={{ marginTop: 16 }}>
              Listing-агент {d.listing_agent_name ?? '—'}
              {' · '}closing-агент {d.closing_agent_name ?? '—'}
            </p>
          </div>

          <p style={{ marginTop: 16, display: 'flex', gap: 16 }}>
            <Link href={`/cabinet/objects/${d.object_id}`}>Карточка объекта →</Link>
            <Link href={`/cabinet/requirements/${d.requirement_id}`}>Заявка клиента →</Link>
          </p>
        </div>

        <div>
          {d.can_act ? (
            <DealActions
              dealId={d.id}
              status={d.status}
              objectPrice={d.object_price}
              currency={d.currency}
            />
          ) : (
            <p className="key">
              Вы не сторона этой сделки: условия и комиссия видны, действия доступны
              listing-агенту, closing-агенту и администратору.
            </p>
          )}
          {d.can_act && stageItems.length > 0 ? (
            <StageChecklist dealId={d.id} stage={OPEN_STAGE_RU[stageKey as keyof typeof OPEN_STAGE_RU]} items={stageItems} />
          ) : null}
          {d.can_act ? <CallOutcomeBar dealId={d.id} /> : null}
          <Activities
            entityType="deal"
            entityId={d.id}
            rows={(activities ?? []) as ActivityRow[]}
            colleagues={(colleagues ?? []) as Colleague[]}
          />
        </div>
      </div>
    </>
  );
}
