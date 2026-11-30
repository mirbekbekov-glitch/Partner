import type { Metadata } from "next";
import { requestContact, siteRequests, type SiteRequest } from "../../../lib/cabinet";
import { formatPhone } from "../../../lib/format";
import { gate } from "../Gate";
import { ActionForm } from "../ActionForm";
import { releaseRequest, takeRequest } from "../actions";

export const metadata: Metadata = {
  title: "Заявки с сайта",
  robots: { index: false, follow: false },
};

const DEAL: Record<string, string> = { sale: "купить", rent: "снять" };

const KIND: Record<string, string> = {
  flat: "квартира", room: "комната", house: "дом", townhouse: "таунхаус",
  land: "участок", commercial: "коммерческая", garage: "гараж",
};

/** Сколько заявка ждёт. Часы до суток, дальше дни: «36 часов» никто не считает. */
function age(hours: number): string {
  if (hours < 1) return "только что";
  if (hours < 24) return `${hours} ч назад`;
  const days = Math.round(hours / 24);
  return `${days} дн назад`;
}

/**
 * Запрос словами.
 *
 * Поля по отдельности — таблица, а читать агенту надо фразу. Пустые части
 * пропускаются: «снять, 2 комнаты» честнее, чем «снять, —, 2 комнаты, —».
 */
function summary(r: SiteRequest): string {
  const parts = [
    r.deal_type ? DEAL[r.deal_type] : null,
    r.housing_type ? KIND[r.housing_type] : null,
    r.rooms ? `${r.rooms} комн` : null,
    r.zone,
    r.budget_max
      ? `до ${Number(r.budget_max).toLocaleString("ru-RU")} ${r.budget_currency === "KGS" ? "сом" : "$"}`
      : null,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "параметры не указаны";
}

/**
 * Заявки с сайта.
 *
 * Свободные сверху: это очередь, а не журнал. Контакт показан только у своих
 * заявок — не потому, что интерфейс его прячет, а потому, что база чужой не
 * отдаёт. Проверить легко: открыть ленту двумя агентами.
 */
export default async function RequestsPage() {
  const g = await gate();
  if (!g.ok) return g.screen;

  const rows = await siteRequests();
  const open = rows.filter((r) => r.is_open);
  const mine = rows.filter((r) => r.is_mine);

  // Контакт запрашивается отдельно и только по своим: у чужой заявки
  // функция вернёт пусто, и лишний вызов ничего не даст.
  const contacts = new Map(
    await Promise.all(
      mine.map(async (r) => [r.id, await requestContact(r.id)] as const),
    ),
  );

  return (
    <main className="wrap cab">
      <h1>Заявки с сайта</h1>
      <p className="hint">
        Человек описал, что ищет. Возьмите заявку — телефон откроется вам
        одному, и другой агент этого же клиента уже не наберёт.
      </p>

      <h2>Свободные <span className="count">{open.length}</span></h2>
      {open.length === 0 ? (
        <p className="empty">Свободных заявок нет. Как появится — она будет здесь.</p>
      ) : (
        <ul className="reqlist">
          {open.map((r) => (
            <li key={r.id} className="reqcard">
              <div className="reqcard-top">
                <b>{summary(r)}</b>
                <span className="key">{age(r.age_hours)}</span>
              </div>
              {r.body ? <p className="wishes">{r.body}</p> : null}
              {!r.contact_consent ? (
                <p className="key">Телефон показывать не разрешили — видны только параметры.</p>
              ) : null}
              <ActionForm action={takeRequest} label="Взять в работу">
                <input type="hidden" name="request_id" value={r.id} />
              </ActionForm>
            </li>
          ))}
        </ul>
      )}

      <h2>Мои <span className="count">{mine.length}</span></h2>
      {mine.length === 0 ? (
        <p className="empty">Вы пока не брали заявок.</p>
      ) : (
        <ul className="reqlist">
          {mine.map((r) => {
            const c = contacts.get(r.id) ?? null;
            return (
              <li key={r.id} className="reqcard mine">
                <div className="reqcard-top">
                  <b>{summary(r)}</b>
                  <span className="key">{age(r.age_hours)}</span>
                </div>
                {r.body ? <p className="wishes">{r.body}</p> : null}
                <p className="contact">
                  {c?.contact_name ? <span>{c.contact_name}</span> : null}
                  {c?.contact_phone ? (
                    <a href={`tel:${c.contact_phone}`}>{formatPhone(c.contact_phone)}</a>
                  ) : (
                    <span className="key">телефон показывать не разрешили</span>
                  )}
                </p>
                <ActionForm action={releaseRequest} label="Вернуть в ленту" className="ghost">
                  <input type="hidden" name="request_id" value={r.id} />
                </ActionForm>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
