import 'server-only';

/**
 * Предикаты видимости — один на весь кабинет.
 *
 * В Postgres их держала RLS: даже забудь страница условие, политика не
 * отдала бы чужую строку. В D1 политик нет, поэтому условие обязано стоять
 * ВНУТРИ каждого запроса — и здесь оно записано один раз, чтобы его нельзя
 * было забыть в одном месте из двадцати.
 *
 * СОГЛАШЕНИЕ О ПАРАМЕТРАХ, без которого это не работает:
 *
 *   ?1 — ВСЕГДА идентификатор текущего агента,
 *   ?2 и дальше — всё остальное.
 *
 * Поэтому предикат админа — не «1 = 1», а «?1 = ?1»: он всё равно обязан
 * упомянуть ?1. Иначе у админа в запросе не остаётся ни одной подстановки,
 * значение всё равно передаётся, и D1 отвечает «Wrong number of parameter
 * bindings». На этом прогон и упал.
 *
 * Нумерованные параметры, а не позиционные «?», потому что предикат
 * вставляется в запрос в разных местах и по нескольку раз: внутри него
 * агент упоминается трижды, и считать позиции вручную — верный способ
 * однажды подставить чужое значение в условие доступа.
 */

export type Predicate = { sql: string; params: (string | number)[] };

/**
 * Контакт виден: тому, кто его привёл; участникам активной сделки, где он
 * собственник объекта или клиент; агентам ТОГО ЖЕ АГЕНТСТВА, если контакт —
 * собственник; админу.
 *
 * Это инвариант 4 целиком. Сужать его нельзя — отберём доступ у участника
 * идущей сделки; расширять дальше — сломаем сам инвариант.
 *
 * СОБСТВЕННИКИ ВНУТРИ АГЕНТСТВА (решение владельца, 06.12.2026). База
 * собственников — имущество агентства, а не личная записная книжка агента:
 * объект ведёт один, собственника когда-то записал другой, и ведущий видел
 * «скрыт» у объекта, который сам же и продаёт. Поэтому собственника видят
 * все агенты его агентства. Три условия, и все три обязательны:
 *
 *   1. Контакт — собственник: роль owner или landlord, либо он привязан к
 *      объекту. КЛИЕНТЫ (покупатели и арендаторы) остаются личными: за
 *      клиента агенты одного агентства конкурируют комиссией.
 *   2. Агентство одно и то же, и оно указано: частные агенты — это
 *      отсутствие агентства, а не одно общее.
 *   3. Принадлежность ПОДТВЕРЖДЕНА АДМИНОМ у обоих — и у смотрящего, и у
 *      того, кто ведёт контакт. Агентство агент заявляет сам; без этого
 *      условия любой вписал бы «Liberterra» и прочёл всю базу.
 *
 * Открывается ЧТЕНИЕ. Правит контакт по-прежнему тот, кто его ведёт, и
 * админ — это requireOwnContact(), а не этот предикат.
 *
 * `alias` — имя таблицы контактов в запросе, куда предикат вставляется.
 * Внутренние псевдонимы начинаются с `v`, чтобы не совпасть с таблицами
 * запроса, в который предикат вставлен.
 */
export function contactVisible(
  alias: string,
  agentId: string,
  admin: boolean,
): Predicate {
  if (admin) return { sql: '?1 = ?1', params: [agentId] };

  return {
    sql: `(
      ${alias}.owner_agent_id = ?1
      or exists (select 1
                   from deals d
                   join object_ownerships oo on oo.object_id = d.object_id
                  where oo.contact_id = ${alias}.id
                    and d.status not in ('closed', 'failed')
                    and ?1 in (d.listing_agent_id, d.closing_agent_id))
      or exists (select 1
                   from deals d
                   join requirements r on r.id = d.requirement_id
                  where r.contact_id = ${alias}.id
                    and d.status not in ('closed', 'failed')
                    and ?1 in (d.listing_agent_id, d.closing_agent_id))
      or (
        (${alias}.roles like '%"owner"%'
         or ${alias}.roles like '%"landlord"%'
         or exists (select 1 from object_ownerships voo
                     where voo.contact_id = ${alias}.id))
        and exists (select 1
                      from agents vme
                      join agents vholder
                        on vholder.organization_id = vme.organization_id
                     where vme.id = ?1
                       and vholder.id = ${alias}.owner_agent_id
                       and vme.organization_id is not null
                       and vme.org_confirmed = 1
                       and vholder.org_confirmed = 1)
      )
    )`,
    params: [agentId],
  };
}

/**
 * Объект можно править: тому, кто его завёл; listing-агенту активного
 * мандата; админу.
 *
 * Тот же предикат отвечает за публикацию, снятие, подтверждение
 * актуальности и доступ к телефонам заявителей по объекту. Иначе вышло бы,
 * что снять объект с публикации агент может, а читать заявки по нему нет.
 */
export function objectEditable(
  alias: string,
  agentId: string,
  admin: boolean,
): Predicate {
  if (admin) return { sql: '?1 = ?1', params: [agentId] };

  return {
    sql: `(
      ${alias}.created_by_agent_id = ?1
      or exists (select 1 from mandates m
                  where m.object_id = ${alias}.id
                    and m.status = 'active'
                    and m.listing_agent_id = ?1)
    )`,
    params: [agentId],
  };
}

/**
 * Участник сделки: listing-агент, closing-агент, админ.
 *
 * Сделку видят только её стороны. Это не то же, что «вести подбор»:
 * предложить объект чужому клиенту можно, участвовать в чужой сделке — нет.
 */
export function dealParty(
  alias: string,
  agentId: string,
  admin: boolean,
): Predicate {
  if (admin) return { sql: '?1 = ?1', params: [agentId] };

  return {
    sql: `?1 in (${alias}.listing_agent_id, ${alias}.closing_agent_id)`,
    params: [agentId],
  };
}

/**
 * Точный адрес объекта виден: тому, кто объект ведёт, его агентству и
 * админу. Остальным — ориентир.
 *
 * Решение владельца, 07.12.2026, одной природы с инвариантом 4: адрес —
 * то же рабочее знание агентства, что и телефон собственника. По дому
 * собственник находится за вечер, и объект уходит мимо агентства.
 *
 * Условия агентства те же три, что у контактов, и по той же причине:
 * агентство указано, оно одно и то же, и принадлежность ПОДТВЕРЖДЕНА
 * АДМИНОМ у обоих. Без подтверждения любой вписал бы «Liberterra» и
 * прочитал адреса всей базы.
 *
 * «Ведёт» считается так же, как на экранах: listing-агент действующего
 * договора, а пока договора нет — тот, кто объект завёл. Иначе адрес
 * закрылся бы от того, чьё имя стоит в карточке строкой «Ведёт».
 */
export function addressExact(
  alias: string,
  agentId: string,
  admin: boolean,
): Predicate {
  if (admin) return { sql: '?1 = ?1', params: [agentId] };

  const keeper = (who: string) => `(
    ${who} = ${alias}.created_by_agent_id
    or exists (select 1 from mandates vam
                where vam.object_id = ${alias}.id
                  and vam.status = 'active'
                  and vam.listing_agent_id = ${who})
  )`;

  return {
    sql: `(
      ${keeper('?1')}
      or exists (select 1
                   from agents vme
                   join agents vkeep
                     on vkeep.organization_id = vme.organization_id
                  where vme.id = ?1
                    and vme.organization_id is not null
                    and vme.org_confirmed = 1
                    and vkeep.org_confirmed = 1
                    and ${keeper('vkeep.id')})
    )`,
    params: [agentId],
  };
}

/**
 * Колонка адреса для кабинетных запросов: точный или ориентир.
 *
 * Одной строкой, чтобы подстановка была одинаковой во всех запросах:
 * пустой ориентир подменяется районом, а НЕ адресом — иначе незаполненное
 * поле означало бы «показывай всем».
 */
export function addressColumn(alias: string, exact: Predicate): string {
  return `case when ${exact.sql} then ${alias}.address
               else coalesce(nullif(trim(${alias}.landmark), ''),
                             ${alias}.zone, ${alias}.city) end`;
}
