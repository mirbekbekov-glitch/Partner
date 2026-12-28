import { redirect } from 'next/navigation';
import { sessionAgent } from '@/lib/db/session';
import { getAgent, listOrganizations } from '@/lib/db/agents';
import { applicationGaps } from '@/lib/db/moderation';
import { SignOutButton } from './SignOutButton';
import { CabinetSidebar } from './CabinetSidebar';
import { CabinetOuterLayout } from './CabinetOuterLayout';
import { TaskStrip } from './TaskStrip';
import { requestCounts } from '@/lib/db/requests';
import { newCallsCount } from '@/lib/db/calls';
import { myActivityCounts } from '@/lib/db/cabinet';
import { plural } from '@/lib/plural';
import './cabinet.css';
import './convex.css';
import { ProfileForm } from './profile/ProfileForm';
import { AvatarUpload } from './profile/AvatarUpload';

/**
 * Гейт кабинета.
 *
 * Middleware отсеял тех, у кого нет cookie вовсе. ЗДЕСЬ сессия впервые
 * сверяется с базой, и здесь же решается допуск по статусу агента.
 *
 * Это не единственная защита и не главная. Каждое действие слоя доступа
 * само зовёт requireAgent(), поэтому даже отрисуй мы страницы
 * неодобренному агенту, ни одна кнопка на них не сработала бы. Гейт нужен,
 * чтобы человек видел понятный экран, а не набор отказов.
 */
// Кабинет из поиска закрыт. Раньше это делал общий noindex в корневом
// макете, но он закрывал заодно и публичный каталог.
export const metadata = { robots: { index: false, follow: false } };

export default async function CabinetLayout({ children }: { children: React.ReactNode }) {
  // sessionAgent(), а не currentAgent(): неодобренному агенту нужно
  // показать экран ожидания, а не выставить его на улицу. Это разные
  // состояния, и человек должен понимать, в каком он.
  const agent = await sessionAgent();

  if (!agent) redirect('/login?next=/cabinet');

  if (agent.status === 'blocked') {
    return (
      <Shell email={agent.email}>
        <h1>Доступ отозван</h1>
        <div className="card">
          <p>Ваш доступ к CRM закрыт администратором.</p>
          <p className="key">
            Контакты и объекты, которые вы вели, сохранены и остались за вами —
            ничего не потеряно.
          </p>
        </div>
      </Shell>
    );
  }

  if (agent.status === 'pending') {
    // Агентства нужны только здесь, в анкете. Прежде их читали до любой
    // страницы кабинета, и каждая ждала лишнюю дорогу до базы.
    const orgs = await listOrganizations();
    const knownOrgs = orgs.map((o) => o.name);
    const organization = orgs.find((o) => o.id === agent.organization_id) ?? null;

    // Чего не хватает в анкете. Пока не хватает — заявка админу НЕ ушла, и
    // заголовок «отправлена» был бы неправдой: человек ждал бы ответа,
    // которого никто не даст, потому что заявки никто не видел. Правило
    // одно на весь проект и лежит в слое модерации.
    const gaps = applicationGaps(agent);

    return (
      <Shell email={agent.email}>
        <h1>{gaps.length ? 'Заявка ещё не отправлена' : 'Заявка на доступ отправлена'}</h1>
        <div className="card">
          {gaps.length ? (
            <>
              <p className="error">
                В анкете не хватает: {gaps.join(', ')}. Пока этого нет,
                администратор заявку не увидит.
              </p>
              <p className="key">
                Телефон и профиль в сети нужны не для порядка: администратор
                пускает в CRM незнакомого человека и должен убедиться, что
                перед ним работающий риэлтор. Заполните анкету ниже и
                сохраните — заявка уйдёт сама, в течение четверти часа.
              </p>
            </>
          ) : (
            <>
              <p>Кабинет откроется, когда администратор одобрит ваш аккаунт.</p>
              <p className="key">Если одобрение уже получено — обновите страницу.</p>
            </>
          )}
        </div>

        {/* Пока ждёт — пусть заполнит анкету: по ней админ и решает, кто
            подал заявку и можно ли его пускать. */}
        <h2>Как вас записать</h2>
        <div className="card">
          {/* Снимок обязателен наравне с телефоном и сетями: агента видит
              клиент на карточке объекта, а админ по лицу решает быстрее,
              чем по анкете. Чего не хватает, перечисляет applicationGaps —
              одно правило на весь проект. Загрузка ожидающему разрешена:
              её ворота пропускают всех, кроме заблокированных.

              Отдельно от формы, как и на странице профиля: снимок уходит
              в хранилище сразу, не дожидаясь «Сохранить». */}
          <AvatarUpload
            initial={agent.avatar_key ? `/photos/${agent.avatar_key}` : null}
          />

          <ProfileForm
            fullName={agent.full_name}
            phone={agent.phone}
            whatsapp={agent.whatsapp === 1}
            telegramUser={agent.telegram_user}
            instagram={agent.instagram}
            email={agent.email}
            organization={organization?.name ?? null}
            orgConfirmed={agent.org_confirmed === 1}
            knownOrgs={knownOrgs}
            worksSince={agent.works_since}
            certificateNo={agent.certificate_no}
            certificateConfirmed={agent.certificate_confirmed === 1}
            hint="Это можно заполнить, не дожидаясь одобрения. Агентство подтвердит администратор."
          />
        </div>
      </Shell>
    );
  }

  /* Счётчики на значках меню: что ждёт, видно с любой страницы. Меню
     важнее своих чисел — не посчиталось, значка с числом просто нет. */
  const [calls, requests, tasks] = await Promise.all([
    newCallsCount().catch(() => 0),
    requestCounts().then((c) => c.free).catch(() => 0),
    myActivityCounts().then((c) => c.overdue).catch(() => 0),
  ]);

  return (
    <CabinetOuterLayout
      sidebar={
        <CabinetSidebar
          badges={{
            Воронка: { n: calls, say: `${calls} ${plural(calls, 'новый звонок', 'новых звонка', 'новых звонков')}` },
            Входящее: { n: requests, say: `${requests} ${plural(requests, 'заявку никто не взял', 'заявки никто не взял', 'заявок никто не взял')}` },
            Работа: { n: tasks, say: `${tasks} ${plural(tasks, 'задача просрочена', 'задачи просрочены', 'задач просрочено')}` },
          }}
          fullName={agent.full_name}
          isAdmin={agent.role === 'admin'}
          footer={<SignOutButton />}
        />
      }
      strip={<TaskStrip />}
      content={children}
    />
  );
}

/** Полоса без навигации: внутрь кабинета таким агентам ходить некуда. */
function Shell({ email, children }: { email?: string | null; children: React.ReactNode }) {
  return (
    <>
      <nav className="topbar">
        <span className="who key">{email}</span>
        <SignOutButton />
      </nav>
      {children}
    </>
  );
}
