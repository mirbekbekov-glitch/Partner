'use client';

import { useActionState } from 'react';
import { saveProfile, type ProfileResult } from './actions';

/** «год», «года», «лет» — иначе подпись читается как машинный перевод. */
function yearsWord(n: number): string {
  const ten = n % 10;
  const hundred = n % 100;
  if (ten === 1 && hundred !== 11) return 'год';
  if (ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14)) return 'года';
  return 'лет';
}

export function ProfileForm({
  fullName,
  phone,
  whatsapp,
  telegramUser,
  instagram,
  email,
  organization,
  orgConfirmed,
  knownOrgs,
  worksSince,
  certificateNo,
  certificateConfirmed,
  hint,
}: {
  fullName: string;
  phone: string | null;
  whatsapp: boolean;
  telegramUser: string | null;
  instagram: string | null;
  email: string | null;
  organization: string | null;
  orgConfirmed: boolean;
  knownOrgs: string[];
  worksSince: number | null;
  certificateNo: string | null;
  certificateConfirmed: boolean;
  hint?: string;
}) {
  const [state, formAction, pending] = useActionState<ProfileResult, FormData>(
    async (_prev, fd) => saveProfile(fd),
    { error: null, saved: false },
  );

  // После первого входа в имени стоит почта: подсказываем вписать настоящее.
  const nameIsEmail = fullName === email;

  return (
    <form action={formAction} className="stack">
      <div className="field">
        <label className="key" htmlFor="full_name">
          Имя и фамилия
        </label>
        <input
          id="full_name"
          name="full_name"
          type="text"
          required
          defaultValue={nameIsEmail ? '' : fullName}
          placeholder={nameIsEmail ? 'Как вас записать' : undefined}
          autoComplete="name"
        />
        {nameIsEmail ? (
          <p className="key">
            Сейчас вместо имени стоит почта. Админ видит эту строку в списке
            агентов — впишите настоящее имя, чтобы заявку можно было опознать.
          </p>
        ) : null}
      </div>

      <div className="field">
        <label className="key" htmlFor="phone">
          Телефон
        </label>
        <input
          id="phone"
          name="phone"
          type="tel"
          defaultValue={phone ?? ''}
          placeholder="+996 700 00 00 00"
          autoComplete="tel"
        />
        <p className="key">
          Клиент увидит его в объявлении и позвонит напрямую вам. Без
          телефона объект не опубликовать.
        </p>
      </div>

      {/* Мессенджеры — отдельными отметками, а не догадкой по номеру.
          Проверить, есть ли на номере WhatsApp или Telegram, нельзя: ни
          один из них такого не отдаёт. Кнопка, ведущая в пустоту, хуже
          отсутствия кнопки — клиент решит, что агент не отвечает. */}
      <div className="field">
        <label className="row-check">
          <input type="checkbox" name="whatsapp" defaultChecked={whatsapp} />
          <span>На этом номере есть WhatsApp</span>
        </label>
        <p className="key">Отмечено — в объявлении появится кнопка WhatsApp.</p>
      </div>

      <div className="field">
        <label className="key" htmlFor="telegram_user">Ник в Telegram</label>
        <input
          id="telegram_user"
          name="telegram_user"
          type="text"
          defaultValue={telegramUser ?? ''}
          placeholder="@mirbek"
          autoComplete="off"
        />
        <p className="key">
          Ник, а не номер: ссылка по номеру работает только у тех, кто
          разрешил искать себя по телефону. Пусто — кнопки Telegram не будет.
        </p>
      </div>

      <div className="field">
        <label className="key" htmlFor="instagram">Ник в Instagram</label>
        <input
          id="instagram"
          name="instagram"
          type="text"
          defaultValue={instagram ?? ''}
          placeholder="@mirbek"
          autoComplete="off"
        />
        <p className="key">
          Нужен администратору, чтобы увидеть, что за агент подаёт заявку.
          Можно вписать и ник, и ссылку целиком — разберём сами.
        </p>
      </div>

      <div className="field">
        <label className="key" htmlFor="works_since">
          Работаю с какого года
        </label>
        <input
          id="works_since"
          name="works_since"
          type="number"
          inputMode="numeric"
          min={1990}
          max={new Date().getFullYear()}
          defaultValue={worksSince ?? ''}
          placeholder="2019"
        />
        {/* Год, а не число лет: «5 лет», записанное однажды, через два
            года станет неправдой, и поправить это никто не вспомнит. */}
        <p className="key">
          {worksSince
            ? `Клиент увидит: в недвижимости ${new Date().getFullYear() - worksSince} ${
                yearsWord(new Date().getFullYear() - worksSince)}.`
            : 'Клиент увидит стаж на карточке объекта. Год, а не число лет — чтобы не устарело.'}
        </p>
      </div>

      <div className="field">
        <label className="key" htmlFor="certificate_no">
          Номер в реестре риэлторов
        </label>
        <input
          id="certificate_no"
          name="certificate_no"
          type="text"
          defaultValue={certificateNo ?? ''}
          placeholder="КР-12345"
          autoComplete="off"
        />
        {/* Тот же порядок, что у агентства, и по той же причине: номер
            видит клиент, а непроверенное утверждение от имени агентства —
            обман, даже если агент не хотел обманывать. */}
        <p className={certificateNo && !certificateConfirmed ? 'warn' : 'key'}>
          {!certificateNo
            ? 'Не обязателен. Если состоите в реестре — впишите, админ сверит.'
            : certificateConfirmed
              ? 'Подтверждён администратором — клиент видит отметку.'
              : 'Заявлен, но ещё не подтверждён. До проверки клиенту не показывается.'}
        </p>
        {certificateNo ? (
          <p className="key">
            Изменение номера снимает подтверждение: сверять придётся заново.
          </p>
        ) : null}
      </div>

      <div className="field">
        <label className="key" htmlFor="organization">
          Агентство недвижимости
        </label>
        <input
          id="organization"
          name="organization"
          type="text"
          list="known-orgs"
          defaultValue={organization ?? ''}
          placeholder="Например: Этажи"
          autoComplete="organization"
        />
        {/* Подсказка из уже заведённых агентств: так «Этажи» не превратятся
            в «Этажи КГ» и «Агентство Этажи». Совпадение по написанию база
            сводит сама, но выбрать из списка проще, чем набирать. */}
        <datalist id="known-orgs">
          {knownOrgs.map((o) => <option key={o} value={o} />)}
        </datalist>
        <label className="check">
          <input type="checkbox" name="solo" defaultChecked={!organization} />
          Работаю сам, без агентства
        </label>
        <p className="key">
          {organization && orgConfirmed
            ? 'Принадлежность подтверждена администратором.'
            : organization
              ? 'Указано вами. Администратор подтвердит принадлежность — до этого рядом с вашим именем стоит пометка «не подтверждено».'
              : 'Если вы в агентстве, впишите его название — админ подтвердит.'}
        </p>
      </div>

      <div className="field">
        <span className="key">Почта</span>
        <p>
          {email ?? '—'} <span className="key">— меняется только входом</span>
        </p>
      </div>

      <div className="actions">
        <button type="submit" disabled={pending}>
          {pending ? 'Сохраняем…' : 'Сохранить'}
        </button>
        {state.saved && !state.error ? <span className="key">Сохранено</span> : null}
      </div>

      {state.error ? <p className="error">{state.error}</p> : null}
      {hint ? <p className="key">{hint}</p> : null}
    </form>
  );
}
