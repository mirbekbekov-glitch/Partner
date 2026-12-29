/**
 * Кому видна запись ленты.
 *
 * Своя — всегда. Админу — всё. Общая — агентам ПОДТВЕРЖДЁННОГО агентства
 * её автора, то же правило и те же три условия, что у адреса, телефона
 * собственника и переписок.
 *
 * Раньше этого условия в запросе не было вовсе: лента отдавала каждую
 * запись любому, кто открывал карточку, — в том числе агенту чужого
 * агентства, — хотя под формой было написано, что запись видят только
 * автор и администратор. Интерфейс обещал, запрос не держал.
 *
 * Запись — под именем a, спрашивающий — первым параметром.
 */
export const ACTIVITY_VISIBLE = `
  a.agent_id = ?1
  or exists (select 1 from agents vadm where vadm.id = ?1 and vadm.role = 'admin')
  or (a.is_shared = 1 and exists (
        select 1 from agents vme
          join agents vauthor on vauthor.organization_id = vme.organization_id
         where vme.id = ?1
           and vme.organization_id is not null
           and vme.org_confirmed = 1
           and vauthor.org_confirmed = 1
           and vauthor.id = a.agent_id))
`;
