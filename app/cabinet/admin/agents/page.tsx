import { whenDateLong } from '@/lib/when';
import { listAgents } from '@/lib/db/agents';

type Row = Awaited<ReturnType<typeof listAgents>>[number];
import { AgentActions } from './AgentActions';
import { InviteForm } from './InviteForm';
import { PlansForm } from './PlansForm';
import { monthTargets } from '@/lib/db/dashboard';

export const metadata = { title: 'Агенты' };

const STATUS_RU: Record<string, string> = {
  pending: 'ждёт одобрения',
  approved: 'одобрен',
  blocked: 'заблокирован',
};

const when = (v: string | null) =>
  whenDateLong(v) || '—';


/** Текущий месяц по Бишкеку, 'YYYY-MM'. */
function thisMonth(): string {
  const l = new Date(Date.now() + 6 * 60 * 60 * 1000);
  return `${l.getUTCFullYear()}-${String(l.getUTCMonth() + 1).padStart(2, '0')}`;
}

export default async function AgentsAdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const month = typeof sp.plan === 'string' && /^\d{4}-\d{2}$/.test(sp.plan) ? sp.plan : thisMonth();
  // Проверка «только админ» — первая строка listAgents(). Раньше её делало
  // представление с «where app.is_admin()» внутри, и не админу оно просто
  // ничего не отдавало; теперь такой подстраховки нет, и отказ приходит
  // исключением.
  let rows: Row[] = [];
  let error: string | null = null;

  try {
    rows = await listAgents();
  } catch (e) {
    error = e instanceof Error ? e.message : 'Список недоступен.';
  }

  if (error) {
    return (
      <>
        <h1>Агенты</h1>
        <p className="error">{error}</p>
      </>
    );
  }

  const pending = rows.filter((r) => r.status === 'pending');
  const rest = rows.filter((r) => r.status !== 'pending');

  if (rows.length === 0) {
    return (
      <>
        <h1>Агенты</h1>
        <p className="empty">
          Список пуст. Если вы вошли не администратором, этот экран ничего не покажет.
        </p>
        {/* Форма нужна и здесь: пустой список — это ровно тот момент,
            когда заводят первого агента. Без неё экран предлагал бы
            ждать заявки, которой некому прийти. */}
        <InviteForm />
      </>
    );
  }

  return (
    <>
      <h1>Агенты</h1>
      <p className="sub">
        Одобрение открывает доступ к CRM. Заблокированный агент теряет доступ, но
        остаётся владельцем своих контактов и объектов — ничего не теряется.
      </p>

      <InviteForm />

      <PlansForm month={month} rows={await monthTargets(month)} />

      <h2>Ждут одобрения ({pending.length})</h2>
      {pending.length === 0 ? (
        <p className="empty">Новых заявок нет.</p>
      ) : (
        pending.map((a) => <AgentCard key={a.id} a={a} />)
      )}

      <h2>Остальные ({rest.length})</h2>
      {rest.map((a) => <AgentCard key={a.id} a={a} />)}
    </>
  );
}

function AgentCard({ a }: { a: Row }) {
  return (
    <div className="card">
      <div className="row">
        <strong>{a.full_name}</strong>
        <span className="tag">{STATUS_RU[a.status] ?? a.status}</span>
        {a.role === 'admin' ? <span className="tag">админ</span> : null}
        {/* Агентство заявляет сам агент, поэтому неподтверждённое помечаем
            прямо здесь: иначе «Этажи» в списке читаются как проверенный факт. */}
        {a.organization_name ? (
          <span className={a.org_confirmed ? 'tag' : 'warn'}>
            {a.organization_name}{a.org_confirmed ? '' : ' — не подтверждено'}
          </span>
        ) : (
          <span className="key">частный агент</span>
        )}
      </div>
      <div className="row" style={{ marginTop: 6 }}>
        <span className="key">почта</span>
        <span>{a.email ?? '—'}</span>
        <span className="key">телефон</span>
        <span>{a.phone ?? '—'}</span>
        {/* Ссылками, а не текстом: админ решает, пускать ли незнакомого
            человека, и смотрит на его профиль. Ник, который надо
            переписывать руками в другое приложение, этой задачи не решает
            — его не откроют, и одобрять будут вслепую. */}
        {a.telegram_user ? (
          <>
            <span className="key">telegram</span>
            <a href={`https://t.me/${a.telegram_user}`} target="_blank" rel="noreferrer">
              @{a.telegram_user}
            </a>
          </>
        ) : null}
        {a.instagram ? (
          <>
            <span className="key">instagram</span>
            <a
              href={`https://instagram.com/${a.instagram}`}
              target="_blank"
              rel="noreferrer"
            >
              @{a.instagram}
            </a>
          </>
        ) : null}
        {a.telegram_id ? (
          <>
            <span className="key">бот</span>
            <span>привязан</span>
          </>
        ) : null}
        <span className="key">заведён</span>
        <span>{when(a.created_at)}</span>
      </div>
      <div className="row" style={{ marginTop: 6 }}>
        <span className="key">наработано</span>
        <span>
          объектов {a.objects_count} · контактов {a.contacts_count} · потребностей{' '}
          {a.requirements_count}
        </span>
      </div>
      <AgentActions
        agentId={a.id}
        status={a.status}
        role={a.role}
        hasOrg={a.organization_name !== null}
        orgConfirmed={a.org_confirmed === 1}
        certificateNo={a.certificate_no}
        certificateConfirmed={a.certificate_confirmed === 1}
      />
    </div>
  );
}
