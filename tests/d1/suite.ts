/**
 * Прогон инвариантов на настоящей D1.
 *
 * База здесь не поддельная: Miniflare поднимает тот же движок, что работает
 * в продакшене, со всеми особенностями SQLite. Заглушены только две вещи,
 * которых вне Next не существует: cookies() и модуль привязок.
 *
 * Смысл этих тестов не в том, чтобы они были зелёными, а в том, чтобы они
 * краснели, когда инвариант сломан. Тот же принцип, что и в прежнем наборе
 * на Postgres.
 */
import { setEnv } from './stubs/cloudflare-workers';
import { resetCookies, setCookie } from './stubs/next-headers';

import { PER_HOUR, estimateHome, estimateNote, homeSpec, rounded } from '@/lib/db/public-estimate';
import { placePick, zoneOfPlace } from '@/lib/market/bishkek-places';
import { withSecurity } from '@/lib/security-headers';
import { offerOf, watchHouse } from '@/lib/market/house-watch';
import { findAnomalies, withoutDoubles, type AnomalyRow } from '@/lib/market/anomalies';
import { anomalyCard } from '@/lib/market/anomaly-card';
import { watchAnomalies } from '@/lib/market/anomaly-watch';
import { HOUSE_GAP } from '@/lib/house-gap';
import { attrsOf, conditionOf, noveltyOf } from '@/lib/market/house-attrs';
import { sameFloor } from '@/lib/market/valuation';
import { exportHref, pageHref, parseFilters, sortHref } from '@/lib/list-params';
import { missingTerms } from '@/lib/requirement-title';
import { SESSION_COOKIE, currentAgent, endSession, sessionAgent } from '@/lib/db/session';
import { contactsByPhone, saveComments } from '@/lib/db/bitrix-comments';
import {
  applyOutcomes, createFromDeals, linkDeals, linkedDeals, outcomeTally,
} from '@/lib/db/bitrix-outcome';
import { landingOf } from '@/lib/bitrix-outcome';
import { offerList, offerTally, offersOfContact, saveOffers } from '@/lib/db/owner-offers';
import { completeLogin, requestLogin, revokePendingLinks } from '@/lib/db/login';
import { inviteAgent } from '@/lib/db/invites';
import { approvedColleagues } from '@/lib/db/agents';
import { addMentions, mentionsOf } from '@/lib/db/mentions';
import {
  bishkekDay, dailyDigests, DIGEST_MAX, digestMarks, markDigestFailed, markDigestRead,
  markDigestSent, remindDigestAt, takeDueReminders,
} from '@/lib/db/digest';
import { askedDay, askTime, digestAction, laterButtons, parseTime, timeProblem } from '@/lib/digest-buttons';
import { keepTeamDigest, teamDay, teamDigest, teamDigestMessages, teamToday } from '@/lib/db/team-digest';
import { dashboard, type DashPeriod } from '@/lib/db/dashboard';
import { claimClashes, clashesOf, findClashes, markClash, myClashes, seeClash } from '@/lib/db/clashes';
import { lostConnection } from '@/lib/db/errors';
import { explain } from '@/lib/db/report';
import { buildFile } from '@/lib/db/static-files';
import { ownerNote, parseOwners } from '@/lib/owner-import';
import { adminAgentId, importOwners } from '@/lib/db/owners';
import { looksLikeSameName, nameKey } from '@/lib/contact-match';
import { outbox, tokenFromLastLetter } from './stubs/email';
import {
  confirmActual, createObject, deleteObject, getObject, publishObject, restoreObject,
  setObjectIntakeStage, setObjectNote, stampTimestamps, updateObject, withdrawObject,
} from '@/lib/db/objects';
import {
  createMandate, expireMandates, setMandateContract, setMandateTerms,
  setObjectContractConfirmed, terminateMandate,
} from '@/lib/db/mandates';
import { canSeeContact } from '@/lib/db/access';
import { toCall as bitrixToCall } from '@/lib/bitrix-calls';
import { objectSlug } from '@/lib/slug';
import { when, whenDate } from '@/lib/when';
import { anchorFor } from '@/lib/db/anchor';
import { newId, now, one, run, withSession } from '@/lib/db/sql';
import { forgetMarketView, marketView, warmMarketViews } from '@/lib/db/market-cache';
import { deleteProof, putProof, readProof } from '@/lib/db/proofs';
import {
  createOffer, markOfferOpened, offerByToken, offersOf, reactToOffer,
} from '@/lib/db/offers';
import {
  createRequirement, getRequirement, setRequirementFee, setRequirementStage,
  updateRequirement,
} from '@/lib/db/requirements';
import { addRequirementContact, removeRequirementContact, requirementPeople } from '@/lib/db/requirement-people';
import { createActivity, editNote, pinNote, reassignActivity, recordShowing, setActivityDone } from '@/lib/db/activities';
import { listLeads, setLeadStatus, submitLead } from '@/lib/db/leads';
import {
  archiveRequest, restoreRequest,
  convertRequest, idleRequests, markRequestNudged, markUnclaimedNudged,
  requestCounts, requestFeed, submitRequest, takeRequest, unclaimedRequests,
} from '@/lib/db/requests';
import { partnerOffers } from '@/lib/db/cobroke';
import {
  catalogAgent, catalogAgentById, catalogAgents, catalogCities, catalogCount,
  catalogByIds, catalogCurrencies, catalogObject, catalogPage, catalogRate, priceFloor,
  catalogZoneCounts, catalogZones,
  catalogPoints, MAP_LIMIT,
} from '@/lib/db/catalog';
import {
  deleteAvatar, deletePhoto, listPhotos, photoKey, photoUrl,
  photosMissingThumb, putAvatar, putPhoto, putThumb, readPhoto, sniff,
} from '@/lib/db/photos';
import {
  deletePanorama, panoramasOf, putPanorama, renamePanorama, setLinks,
} from '@/lib/db/panoramas';
import { checkPanorama, meanLuma, sharpness } from '@/lib/photo-check';
import { fixLight, greyWorld, levelsOf } from '@/lib/photo-fix';
import { fullKeyOf, isOwnPhoto, thumbKey, thumbOf } from '@/lib/photo-url';
import { feedXml, inFeed } from '@/lib/feed';
import { mhouseOffers, mhouseXml, missingFields } from '@/lib/mhouse-feed';
import { toCsv } from '@/lib/csv';
import { convert, parseNbkr } from '@/lib/fx';
import { contactLinks, phoneDigits, phoneText, telHref } from '@/lib/contact-links';
import { coarseOf, isSpaceType, OBJECT_TYPES, SPACE_TYPES } from '@/lib/space-types';
import { cluster, mapPrice, middle, shortPrice } from '@/lib/map-cluster';
import { addressDoubt, streetsNamed } from '@/lib/address-doubt';
import { sameStreet, streetAliases } from '@/lib/street-renames';
import { OSM_TILES, pickTiles } from '@/lib/map-tiles';
import {
  COMMERCIAL_TYPE, RENTAL_TERM, commercialCode, mhouseCommercial, mhouseTerm,
  townOf,
} from '@/lib/mhouse';
import { refreshRates, usdRate } from '@/lib/db/fx';
import { GET as exportContacts } from '@/app/cabinet/contacts/export/route';
import { GET as exportRequirements } from '@/app/cabinet/requirements/export/route';
import { GET as exportObjects } from '@/app/cabinet/objects/export/route';
import { tooLong } from '@/app/cabinet/export-response';
import { objectQuery } from '@/lib/object-query';
import { assetReply } from '@/lib/asset-reply';
import { requirementQuery } from '@/lib/requirement-query';
import {
  allPhotos, catalogHref, firstPhoto, hasAnyFilter, parseCatalogFilters,
} from '@/lib/catalog-params';
import { listingSchema } from '@/lib/listing-schema';
import { LANGS, placeName, spaceName, t } from '@/lib/i18n';
import { stateLabel } from '@/lib/object-state';
import { classifyPost, postLang } from '@/lib/threads/classify';
import { MAX_REPLY, replyFor } from '@/lib/threads/reply';
import { postTag, readTag } from '@/lib/threads/tag';
import { allowedPeekUrl, peekPage } from '@/lib/threads/peek';
import {
  addPostByHand, connectThreads, editReply, markFailed, markReplied, markRepliedByHand, markUnclear,
  queuedPosts, repliedLastDay,
  resolveUnclear,
  requeuePost, saveFoundPost, setThreadsAutopost, skipPost, threadsCounts, threadsQueue,
  threadsStatus,
} from '@/lib/db/threads';
import {
  checkRights, probeThreads, publishOne, publishQueued, scanThreads,
} from '@/lib/threads/run';
import {
  authorizeUrl, readPostLink, samePostKey, searchThreads, SEARCH_SCOPE,
} from '@/lib/threads/api';
import { CALLBACK_PATH, OAUTH_COOKIE, readOauthCookie, writeOauthCookie } from '@/lib/threads/oauth';
import { GET as threadsCallback } from '@/app/api/threads/callback/route';
import { cityOf, citiesOf, regionOf, regions, zoneMatch, zonesOf } from '@/lib/geo';
import {
  completeTelegramLink, startTelegramLink, sweepTelegramLinks, unlinkTelegram,
} from '@/lib/db/telegram';
import { POST as telegramWebhook } from '@/app/api/telegram/webhook/route';
import { supportAdminIds } from '@/lib/db/support';
import {
  PER_LETTER, actualButton, actualFrom, actualityLetters, confirmFromBot,
  hideUnconfirmed, markActualityNudged, staleObjects,
} from '@/lib/db/actuality';
import { CLOSE_OUTCOMES, reasonLabel } from '@/lib/object-state';
import {
  applicationGaps, decideAgent, markAgentNoticed, moderationAdmins, pendingAgents,
  sweepAbandonedApplications,
} from '@/lib/db/moderation';
import { siteHealth } from '@/lib/db/health';
import { buildLeadMessage } from '@/lib/lead-message';
import { siteUrl } from '@/lib/site';
import {
  activeMandateOf, activityFeed, cabinetCounters, contactCard, contactDuplicates,
  contactList, contactObjects,
  dealCounts, dealList, duplicatesOf, myActivities, myActivityCounts, objectCard, objectList, objectMatches,
  objectTally, showingChoices, taskOwners, taskStrip,
  requirementCard, requirementList, supplyList, supplyStageCounts,
} from '@/lib/db/cabinet';
import {
  approveAgent, blockAgent, clearMyOrganization, confirmAgentOrganization,
  confirmAgentCertificate, ensureAgentByEmail, getAgent, setAgentRole,
  setMyOrganization, updateProfile,
} from '@/lib/db/agents';
import {
  claimNotifications, enqueueDueReminders, markNotification,
} from '@/lib/db/notifications';
import { createMatch, setMatchStatus } from '@/lib/db/matches';
import {
  closeDeal, createDealFromMatch, failDeal, getDeal,
  indicativeCommission, setDealStatus,
} from '@/lib/db/deals';
import {
  knownClient,
  addPhone, contactPhones, createContact, findContactByPhone,
  addObjectContact, getContact, mergeContacts, removeObjectOwnership, setObjectOwnership, transferContact,
  updateContact,
} from '@/lib/db/contacts';
import { commissionShares, commissionTotal } from '@/lib/db/commission';
import { normalizePhone } from '@/lib/db/normalize';
import { draftsFromCatalog, parseCsv } from '@/lib/catalog-csv';
import { importCatalog, IMPORT_SOURCE } from '@/lib/db/catalog-import';
import { BudgetTooLow, Conflict, Forbidden, Invalid, NotFound } from '@/lib/db/errors';
import { sendGroupMessage } from '@/lib/db/notify';
import { agentMonths } from '@/lib/db/stats';
import { weekRace } from '@/lib/db/week-race';
import { champions, percent, planFailed, onFire, PLAN, planAlarm, planLeft, progressOf, standings } from '@/lib/race';
import houseKgPage from '../fixtures/house-kg-search.html?raw';
import houseKgRent from '../fixtures/house-kg-rent.html?raw';
import {
  SECTIONS, TOWNS, bumpedAt, dealerUrl, foundCount, kindOf, listingVerdict,
  parseListingPage, parsePrices, parseSearchPage, searchUrl, sellerOf, specsOf,
} from '@/lib/market/house-kg';
import {
  confirmGone, estimate, markGone, marketLookalikes, marketSize, observedRate,
  ownerLeads, ownersWithoutDate, saveCards, setListingPage, staleListings,
  touchSeen,
} from '@/lib/db/market';
import { crawlSection } from '@/lib/market/crawl';
import { STALE_DAYS } from '@/lib/market/gone';
import {
  FIRST_DEEP_PAGE, allSections, crawlDeep, depthLeft, pagesOf, pickDue,
  type Section,
} from '@/lib/market/deep';
import { NEVER_READ, cursors, saveCursor } from '@/lib/db/market';
import { addressOverlap, resemble, resembleAll } from '@/lib/market/duplicate';
import {
  exportState, lastPull, markExported, recordPull, takeNewPullers,
} from '@/lib/db/feed-log';
import { HOUSE_SOURCE, importOwnListings } from '@/lib/db/house-import';
import { specOf, validateAsk } from '@/lib/ask/intent';
import { askChips, phraseOf, pickChips } from '@/lib/ask/chips';
import { freshness } from '@/lib/market/freshness';
import {
  applyMode, modeKinds, modeOf, wrongMode, MODE_LIST,
} from '@/lib/match/mode';
import {
  clearHistory, forgetAsk, historyOf, recordAsk, surfaceOf,
} from '@/lib/db/assistant-history';
import { checkContract, ruleCount, tooShort } from '@/lib/contract/check';
import { answerAsk } from '@/lib/db/ask';
import { invitation, rank, type OwnerRow } from '@/lib/market/owners';
import {
  classify, hasAnyCriterion, validateQuery, type Candidate, type QuerySpec,
} from '@/lib/match/query';
import {
  cabinetRate, demandFor, objectPeople, pickCandidates, pickForRequirement,
  requirementStageCounts,
} from '@/lib/db/cabinet';
import {
  judge, nearNote, objectMatchesRequirement, requirementNarrows,
  type Requirement as MatchReq,
} from '@/lib/match/requirement';
import { setRequirementTracked } from '@/lib/db/requirements';
import { trackRequirements } from '@/lib/db/track';
import { MANY_FINDS } from '@/lib/track-finds';
// @ts-expect-error — модуль без типов: он общий с прогоном схемы
import { statementsOf } from '../../db/d1/statements.mjs';
import trackFindsSql from '../../db/d1/0080_track_finds.sql?raw';
import dueBishkekSql from '../../db/d1/0085_due_bishkek.sql?raw';
import {
  awayFromMarket, median, quantile, rateFromPairs, valuate, type Comparable,
} from '@/lib/market/valuation';
import { configShape, moizvonkiConfig, toCall } from '@/lib/moizvonki';
import {
  CALLS_SHOWN, callRecording, callsToTranscribe, contactCalls, firstCallAt, lastCallAt,
  asideCalls, asideCallsCount, returnCalls, canHandleCall, markCallsHandled, newCallAgents, newCalls, newCallsCount,
  saveCalls,
  saveTranscript,
} from '@/lib/db/calls';
import { speechLike } from '@/lib/ai/transcribe';
import { objectViews, recordView, viewDay, viewsTotal } from '@/lib/db/views';
import { priceAdvice } from '@/lib/price-advice';
import { catalogKindCounts, catalogTrust, trustWorthShowing } from '@/lib/db/catalog';
import { viewHref } from '@/lib/catalog-params';
import { statusParts } from '@/lib/object-status';
import { partnerLabel, partnerWords } from '@/lib/partner-label';
import { AGENCY_PHONES, agencyLines, agencyPhonesBesides } from '@/lib/agency';
import {
  decideProposal, proposalByToken, proposalsOf, proposePrice,
} from '@/lib/db/price-proposals';
import { POST as moizvonkiWebhook } from '@/app/api/moizvonki/webhook/route';

type Result = { name: string; ok: boolean; note?: string };
const results: Result[] = [];

function check(name: string, ok: boolean, note?: string) {
  results.push({ name, ok, note });
}

async function throws(name: string, fn: () => Promise<unknown>, kind: Function) {
  try {
    await fn();
    check(name, false, 'отказа не было');
  } catch (e) {
    check(name, e instanceof kind, e instanceof Error ? e.message : String(e));
  }
}

const iso = () => new Date().toISOString();

async function seedAgent(db: D1Database, name: string, role = 'agent') {
  const id = crypto.randomUUID();
  await db.prepare(
    `insert into agents (id, email, full_name, role, status, created_at, updated_at)
     values (?, ?, ?, ?, 'approved', ?, ?)`,
  ).bind(id, `${name}@example.kg`, name, role, iso(), iso()).run();
  return id;
}

/** Войти тем же путём, что и браузер: строка в sessions плюс cookie. */
async function loginAs(db: D1Database, agentId: string) {
  const token = crypto.randomUUID();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');

  await db.prepare(
    `insert into sessions (token_hash, agent_id, created_at, expires_at, seen_at)
     values (?, ?, ?, ?, ?)`,
  ).bind(hash, agentId, iso(), new Date(Date.now() + 3600_000).toISOString(), iso()).run();

  resetCookies();
  setCookie(SESSION_COOKIE, token);
}

export default {
  async fetch(
    _request: Request,
    env: { DB: D1Database; PHOTOS: R2Bucket; CATALOG: D1Database },
  ): Promise<Response> {
    setEnv(env as unknown as Record<string, unknown>);
    results.length = 0;

    const db = env.DB;
    try {
    const anna = await seedAgent(db, 'anna');
    const boris = await seedAgent(db, 'boris');
    await loginAs(db, anna);

    // -----------------------------------------------------------------
    // Инвариант 1: публикация только при активном мандате
    // -----------------------------------------------------------------
    const obj = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'Чүй 120',
      price_minor: 55_000_000, owner_name: 'Собственник', owner_phone: '0700 11 22 33',
    });
    check('объект рождается черновиком', obj.publication_state === 'draft');

    // Договор перестал быть условием публикации: он слишком дорого
    // стоил — шесть полей формы ради кнопки, — и половина объектов
    // оседала в черновиках. Защита переведена в метку на карточке.
    const early = await publishObject(obj.id);
    check('публикуется без мандата', early.publication_state === 'published');
    await withdrawObject(obj.id, 'paused');

    const mandate = await createMandate({ object_id: obj.id, kind: 'non_exclusive' });
    const published = await publishObject(obj.id);
    check('инв.1: с мандатом публикуется', published.publication_state === 'published');
    check('инв.5: published_at проставлен', published.published_at !== null);

    await throws('инв.1: второй активный мандат отклонён',
      () => createMandate({ object_id: obj.id, kind: 'exclusive' }), Conflict);

    // Условия комиссии правятся на действующем договоре: их уточняют
    // чаще, чем заключают договор заново, и расторгать ради этого
    // мандат значило бы снимать объект с публикации.
    const withTerms = await setMandateTerms(mandate.id, {
      commission_rule: JSON.stringify({ kind: 'percent', value: 3 }),
      partner_rate: 1.5,
    });
    check('условия комиссии правятся без расторжения договора',
      withTerms.partner_rate === 1.5 && withTerms.status === 'active');

    await throws('процент партнёра больше ста не принимается',
      () => setMandateTerms(mandate.id, { partner_rate: 140 }), Invalid);

    // Сам договор правится так же, как комиссия. Раньше вид, срок,
    // документ и подтверждение задавались ровно один раз — при создании
    // объекта, — и объект, заведённый кнопкой, навсегда оставался с
    // договором «требует подтверждения».
    check('заключённый договор не подтверждён', mandate.contract_confirmed === 0);

    const contractOk = await setObjectContractConfirmed(obj.id, true);
    check('договор подтверждается на действующем объекте',
      contractOk.contract_confirmed === 1 && contractOk.status === 'active');

    const contractBack = await setObjectContractConfirmed(obj.id, false);
    check('подтверждение снимается обратно', contractBack.contract_confirmed === 0);

    const contractEdited = await setMandateContract(mandate.id, {
      kind: 'exclusive',
      valid_to: '2099-01-01',
      document_url: 'https://example.com/dogovor.pdf',
      contract_confirmed: true,
    });
    check('вид, срок и документ договора правятся',
      contractEdited.kind === 'exclusive' && contractEdited.valid_to === '2099-01-01'
      && contractEdited.document_url === 'https://example.com/dogovor.pdf'
      && contractEdited.contract_confirmed === 1);

    check('правка договора не снимает объект с публикации',
      (await getObject(obj.id))?.publication_state === 'published');

    await throws('срок договора в прошлое не ставится',
      () => setMandateContract(mandate.id, { valid_to: '2000-01-01' }), Invalid);

    // -----------------------------------------------------------------
    // Инвариант 5: даты
    // -----------------------------------------------------------------
    const firstPublished = published.published_at;
    const beforeActual = published.actual_at;

    // Архив несёт причину: по ней паузу и завершённую сделку различают
    // в списке.
    const paused = await withdrawObject(obj.id, 'paused');
    check('архив пишет причину и время',
      paused.publication_state === 'withdrawn'
      && paused.withdrawn_reason === 'paused' && paused.withdrawn_at !== null,
      JSON.stringify([paused.withdrawn_reason, paused.withdrawn_at]));
    await throws('неизвестная причина архива отклонена',
      () => withdrawObject(obj.id, 'продал сосед'), Invalid);

    // Восстановление возвращает из архива в черновик и стирает причину.
    const restored = await restoreObject(obj.id);
    check('восстановление ведёт из архива в черновик',
      restored.publication_state === 'draft'
      && restored.withdrawn_reason === null && restored.withdrawn_at === null,
      JSON.stringify([restored.publication_state, restored.withdrawn_reason]));
    await throws('восстановить не-архивный объект нельзя',
      () => restoreObject(obj.id), Conflict);

    const again = await publishObject(obj.id);
    check('инв.5: повторная публикация хранит первую дату',
      again.published_at === firstPublished,
      `было ${firstPublished}, стало ${again.published_at}`);
    check('публикация стирает причину архива',
      again.withdrawn_reason === null && again.withdrawn_at === null,
      JSON.stringify([again.withdrawn_reason, again.withdrawn_at]));

    // Исход завершения: у продажи «продано», у аренды «сдано» — один код,
    // слово по типу объекта.
    const sold = await withdrawObject(obj.id, 'closed_by_owner');
    check('завершение несёт исход',
      sold.withdrawn_reason === 'closed_by_owner');
    check('продажа: «в архиве · продано собственником»',
      stateLabel(sold.publication_state, sold.withdrawn_reason, 'sale')
        === 'в архиве · продано собственником',
      stateLabel(sold.publication_state, sold.withdrawn_reason, 'sale'));
    check('аренда: тот же код — «в архиве · сдано собственником»',
      stateLabel('withdrawn', 'closed_by_owner', 'rent')
        === 'в архиве · сдано собственником',
      stateLabel('withdrawn', 'closed_by_owner', 'rent'));
    check('соброкеридж назван в подписи',
      stateLabel('withdrawn', 'closed_by_partner', 'sale')
        === 'в архиве · продано партнёром (соброкеридж)');
    check('архив без причины читается просто «в архиве»',
      stateLabel('withdrawn', null, 'sale') === 'в архиве');
    await restoreObject(obj.id);
    await publishObject(obj.id);

    const repriced = await updateObject(obj.id, { price_minor: 60_000_000 });
    check('инв.5: правка цены поднимает актуальность',
      repriced.actual_at > beforeActual);
    check('инв.5: правка цены не трогает дату публикации',
      repriced.published_at === firstPublished);

    const addressOnly = await updateObject(obj.id, { address: 'Чүй 121' });
    check('инв.5: правка адреса актуальность НЕ поднимает',
      addressOnly.actual_at === repriced.actual_at);

    const confirmed = await confirmActual(obj.id);
    check('инв.5: подтверждение поднимает актуальность',
      confirmed > repriced.actual_at);

    // -----------------------------------------------------------------
    // Инвариант 1: мандат снят — объект уходит из каталога
    // -----------------------------------------------------------------
    await terminateMandate(mandate.id, 'собственник передумал');
    const afterRelease = await getObject(obj.id);
    check('инв.1: расторжение снимает объект с публикации',
      afterRelease?.publication_state === 'withdrawn',
      `состояние: ${afterRelease?.publication_state}`);
    check('расторжение мандата проставляет причину снятия',
      afterRelease?.withdrawn_reason === 'mandate_ended',
      `причина: ${afterRelease?.withdrawn_reason}`);

    // Истечение по дате: мандат заводится сегодняшним днём, затем срок
    // сдвигается в прошлое прямой записью — так же, как это делает время.
    const m2 = await createMandate({ object_id: obj.id, kind: 'non_exclusive' });
    await publishObject(obj.id);
    // Срок двигается вместе с началом: схема не даёт сроку кончиться раньше,
    // чем договор начался, и это правильно — такой мандат бессмыслен.
    await db.prepare('update mandates set valid_from = ?, valid_to = ? where id = ?')
      .bind('2000-01-01', '2000-06-01', m2.id).run();

    const expired = await expireMandates();
    const afterExpiry = await getObject(obj.id);
    check('инв.1: истёкший мандат гасится', expired === 1, `погашено: ${expired}`);
    check('инв.1: истечение снимает объект с публикации',
      afterExpiry?.publication_state === 'withdrawn',
      `состояние: ${afterExpiry?.publication_state}`);

    // -----------------------------------------------------------------
    // Права: чужой объект правит только свой агент
    // -----------------------------------------------------------------
    await loginAs(db, boris);
    await throws('чужой объект править нельзя',
      () => updateObject(obj.id, { price_minor: 1 }), Forbidden);
    await throws('чужой объект публиковать нельзя',
      () => publishObject(obj.id), Forbidden);

    // -----------------------------------------------------------------
    // Инвариант 4: телефон собственника
    // -----------------------------------------------------------------
    const owner = await db.prepare(
      'select contact_id from object_ownerships where object_id = ?',
    ).bind(obj.id).first<{ contact_id: string }>();

    check('инв.4: посторонний контакт не видит',
      owner ? !(await canSeeContact(owner.contact_id)) : false);

    await loginAs(db, anna);
    check('инв.4: приведший контакт видит',
      owner ? await canSeeContact(owner.contact_id) : false);

    // -----------------------------------------------------------------
    // Контакты: один человек — одна запись
    // -----------------------------------------------------------------
    const ivan = await createContact({ name: 'Иван', phone: '0555 10 20 30' });
    check('контакт заводится с телефоном', ivan.name === 'Иван');

    const sameNumber = await findContactByPhone('+996555102030');
    check('поиск по другому написанию находит ту же запись',
      sameNumber.found && sameNumber.contact_id === ivan.id);

    await throws('второй контакт с тем же номером отклонён',
      () => createContact({ name: 'Иван ещё раз', phone: '+996 555 10 20 30' }),
      Conflict);

    // -----------------------------------------------------------------
    // Поиск дубликатов: правило имени
    // -----------------------------------------------------------------
    // Чистое правило — без базы. Здесь дешевле всего перечислить случаи.
    const sameName: Array<[string, string]> = [
      ['Орозов Нурлан', 'орозов нурлан'],
      // Главный случай: lower() в SQLite кириллицу НЕ приводит, поэтому
      // прежнее сравнение в запросе этих двоих дубликатами не считало.
      ['ОРОЗОВ НУРЛАН', 'Орозов Нурлан'],
      ['Орозов  Нурлан ', 'Орозов Нурлан'],
      ['Орозов Нурлан', 'Орозов Н.'],
      ['Орозов Н.', 'Орозов Нурлан Азаматович'],
      ['Этажи', 'ЭТАЖИ'],
    ];
    for (const [a, b] of sameName) {
      check(`«${a}» и «${b}» — одно лицо`, looksLikeSameName(a, b));
      check(`и наоборот: «${b}» и «${a}»`, looksLikeSameName(b, a));
    }

    const otherName: Array<[string, string]> = [
      ['Орозов Нурлан', 'Орозов Азамат'],
      ['Орозов Нурлан', 'Асанов Нурлан'],
      // Однофамильцев больше, чем тёзок, а объединение необратимо:
      // присоединённая запись удаляется. Лучше не предложить, чем склеить.
      ['Орозов', 'Орозов Нурлан'],
      ['Орозов Нурлан Азаматович', 'Орозов Нурлан Асанович'],
      ['', 'Орозов Нурлан'],
    ];
    for (const [a, b] of otherName) {
      check(`«${a}» и «${b}» — разные`, !looksLikeSameName(a, b));
      check(`и наоборот тоже разные: «${b}» и «${a}»`, !looksLikeSameName(b, a));
    }

    // Две пустые строки равны друг другу, и без отдельной проверки на
    // пустоту правило сочло бы их одним лицом. В базе имя пустым быть не
    // может (есть ограничение), но правило отвечает и на то, что в базу
    // ещё не попало — например, на ввод в форме.
    check('две пустые строки — не одно лицо', !looksLikeSameName('', ''));
    check('и пробелы с точками тоже', !looksLikeSameName('  ', ' . '));

    check('приведение имени схлопывает регистр, пробелы и точки',
      nameKey('  ОРОЗОВ   Н. ') === 'орозов н', `получилось «${nameKey('  ОРОЗОВ   Н. ')}»`);

    // А теперь то же через базу: кандидаты для конкретной записи.
    const capsDupe = await createContact({ name: 'ИВАН', phone: '0555 10 20 31' });
    const initials = await createContact({ name: 'Иван И.', phone: '0555 10 20 32' });
    await createContact({ name: 'Пётр Петров', phone: '0555 10 20 33' });

    const candidates = await duplicatesOf(ivan.id);
    const ids = candidates.map((c) => c.other_id);
    check('капсом записанный тот же человек попадает в кандидаты',
      ids.includes(capsDupe.id));
    check('а однофамилец с другим именем — нет',
      !candidates.some((c) => c.other_name === 'Пётр Петров'));
    // «Иван» — одно слово, «Иван И.» — два: по правилу это НЕ совпадение.
    check('и «Иван» с «Иван И.» не склеиваются',
      !ids.includes(initials.id));

    // Чужие записи в кандидаты не идут даже при полном совпадении имени.
    await loginAs(db, boris);
    const hisIvan = await createContact({ name: 'Иван', phone: '0555 10 20 34' });
    await loginAs(db, anna);
    check('чужой контакт с тем же именем в кандидаты не попадает',
      !(await duplicatesOf(ivan.id)).some((c) => c.other_id === hisIvan.id));

    // Список пар — то же правило, что у подсказки на карточке. Разные
    // правила означали бы, что в одном месте дубликат есть, в другом нет.
    const pairs = await contactDuplicates();
    check('список пар видит «Иван» и «ИВАН»',
      pairs.some((pr) =>
        (pr.a_id === ivan.id && pr.b_id === capsDupe.id)
        || (pr.a_id === capsDupe.id && pr.b_id === ivan.id)));
    check('и не выдумывает пару с «Пётр Петров»',
      !pairs.some((pr) => pr.a_name === 'Пётр Петров' || pr.b_name === 'Пётр Петров'));

    // Пара, которую видно ТОЛЬКО по правилу инициалов. Без неё проверка
    // проходила бы и на простом сравнении строк в нижнем регистре —
    // toLowerCase() в JS, в отличие от lower() в SQLite, кириллицу
    // приводит, и капсом записанную пару поймало бы и оно. Проверено
    // мутацией: подмени правило на такое сравнение — падает эта строка.
    const full = await createContact({
      name: 'Токтогулов Азамат', phone: '0555 10 20 36',
    });
    const short = await createContact({
      name: 'Токтогулов А.', phone: '0555 10 20 37',
    });
    const withInitials = await contactDuplicates();
    check('список пар видит «Токтогулов Азамат» и «Токтогулов А.»',
      withInitials.some((pr) =>
        (pr.a_id === full.id && pr.b_id === short.id)
        || (pr.a_id === short.id && pr.b_id === full.id)));

    // -----------------------------------------------------------------
    // Объединение: порядок шагов и потеря данных
    // -----------------------------------------------------------------
    // Главный случай — запись БЕЗ связей с объектами. При неправильном
    // порядке RESTRICT промолчит, и потребности исчезнут без единой ошибки.
    const dupe = await createContact({ name: 'Иван Иванов', phone: '0555 40 50 60' });

    // Обе записи — собственники ОДНОГО объекта в ОДНОЙ роли. Роль входит
    // в ключ связи, поэтому при объединении лишняя связь снимается
    // навсегда. Это единственное, что объединение действительно теряет, и
    // в журнале должно остаться, ЧТО именно снято, а не только сколько.
    await setObjectOwnership(obj.id, ivan.id, 'owner');
    await setObjectOwnership(obj.id, dupe.id, 'owner');
    await db.prepare(
      `insert into requirements (id, contact_id, deal_type, agent_id, status,
                                 created_at, updated_at)
       values (?, ?, 'sale', ?, 'new', ?, ?)`,
    ).bind(crypto.randomUUID(), dupe.id, anna, iso(), iso()).run();

    const report = await mergeContacts(ivan.id, dupe.id);
    const reqAfter = await db.prepare(
      'select count(*) as n from requirements where contact_id = ?',
    ).bind(ivan.id).first<{ n: number }>();
    const gone = await db.prepare('select count(*) as n from requirements')
      .first<{ n: number }>();

    // Присоединённая запись удаляется без возможности вернуть, и журнал —
    // единственное место, где её содержимое остаётся. До этого там лежало
    // ОДНО ИМЯ, хотя README обещал содержимое: по имени запись не собрать.
    const mergedAudit = await db.prepare(
      `select diff from audit_log
        where entity_type = 'contacts' and entity_id = ? and action = 'delete'
        order by id desc limit 1`,
    ).bind(dupe.id).first<{ diff: string }>();
    const buried = JSON.parse(mergedAudit?.diff ?? '{}') as Record<string, unknown>;

    check('журнал хранит имя удалённой записи', buried.name === 'Иван Иванов');
    check('и её вид', buried.kind === 'person');
    check('и владельца', buried.owner_agent_id === anna);
    check('и дату появления', typeof buried.created_at === 'string');
    check('и куда её влили', buried.merged_into === ivan.id);
    // Телефонов в журнале быть не должно: они не удаляются, а переезжают.
    check('а телефонов в журнале нет', !('phones' in buried) && !('phone' in buried));

    const dropped = buried.dropped_ownerships as Array<{ object_id: string; role: string }>;
    check('и снятая связь собственности выписана целиком',
      Array.isArray(dropped) && dropped.length === 1
      && dropped[0]?.object_id === obj.id && dropped[0]?.role === 'owner',
      JSON.stringify(dropped));
    check('а отчёт об объединении её посчитал', report.ownerships_dropped === 1,
      `снято ${report.ownerships_dropped}`);

    check('объединение переносит потребность, а не теряет её',
      (reqAfter?.n ?? 0) === 1 && (gone?.n ?? 0) === 1,
      `у остающейся ${reqAfter?.n}, всего ${gone?.n}`);
    check('объединение переносит телефоны', report.phones === 1);

    const phones = await contactPhones(ivan.id);
    check('после объединения оба номера у одной записи', phones.length === 2);
    check('основной номер ровно один',
      phones.filter((p) => p.is_primary === 1).length === 1);

    // Чужие записи объединять нельзя.
    const hers = await createContact({ name: 'Клиент Анны', phone: '0777 11 11 11' });
    await loginAs(db, boris);
    const his = await createContact({ name: 'Клиент Бориса', phone: '0777 22 22 22' });
    await throws('объединять чужую запись нельзя',
      () => mergeContacts(his.id, hers.id), Forbidden);

    // -----------------------------------------------------------------
    // Поиск по имени и по тексту: та же ловушка lower()
    // -----------------------------------------------------------------
    // Предыдущий блок закончился входом Бориса, а контакты здесь — Анны.
    await loginAs(db, anna);

    // Ищем строчными то, что записано с большой буквы. На lower() в
    // запросе это не работало: кириллицу он не приводит.
    const foundLower = await contactList('пётр');
    check('поиск контакта строчными находит запись с заглавной',
      foundLower.rows.some((c) => c.name === 'Пётр Петров'),
      `нашлось ${foundLower.rows.length}`);

    const foundCaps = await contactList('ПЁТР');
    check('и заглавными тоже находит',
      foundCaps.rows.some((c) => c.name === 'Пётр Петров'));

    check('а чужого по имени поиск не выдаёт',
      !(await contactList('иван')).rows.some((c) => c.id === hisIvan.id));

    // Текст потребности: ищем «Тёплый», записано «ТЁПЛЫЙ балкон».
    // На отдельном контакте, а не на ivan: его объединяют ниже, и лишняя
    // потребность сбила бы проверку переноса.
    const searchClient = await createContact({
      name: 'Поисковый Клиент', phone: '0555 10 20 35',
    });
    const searchNeed = await createRequirement({
      contact_id: searchClient.id, deal_type: 'sale',
      requirements_text: 'ТЁПЛЫЙ балкон и Чүй рядом',
    });
    const needFound = await requirementList({ q: 'тёплый' });
    check('поиск по тексту потребности не зависит от регистра',
      needFound.rows.some((r) => r.id === searchNeed.id),
      `нашлось ${needFound.rows.length}`);

    // Кыргызская буква сводится к русской — как у адресов объектов.
    check('и «чуй» находит «Чүй»',
      (await requirementList({ q: 'чуй' })).rows.some((r) => r.id === searchNeed.id));

    // Правка текста переносит и поисковую колонку: иначе потребность
    // находилась бы по прежнему тексту и не находилась по новому.
    await updateRequirement(searchNeed.id, { requirements_text: 'ХОЛОДНАЯ лоджия' });
    check('после правки находится по новому тексту',
      (await requirementList({ q: 'холодная' })).rows.some((r) => r.id === searchNeed.id));

    // -----------------------------------------------------------------
    // ПОД ЧТО ИЩУТ ПОМЕЩЕНИЕ: вид деятельности и требования
    // -----------------------------------------------------------------
    // Ради этого поля всё и заводилось: через месяц появляется
    // помещение, и агент ищет «цветочный», а не код retail.
    const flower = await createRequirement({
      client_name: 'Цветочница', deal_type: 'rent', kinds: ['commercial'],
      activity: 'Цветочный магазин', subkinds: ['retail'],
      needs: ['first_floor', 'window', 'water'],
    });
    check('потребность находится по виду деятельности',
      (await requirementList({ q: 'цветочный' })).rows.some((r) => r.id === flower.id));

    // Подпись отмеченного вида тоже ищется: в базе лежит retail, а
    // спрашивают «магазин».
    check('и по подписи отмеченного вида помещения',
      (await requirementList({ q: 'магазин' })).rows.some((r) => r.id === flower.id));

    check('и по требованию к помещению',
      (await requirementList({ q: 'витрина' })).rows.some((r) => r.id === flower.id));

    // Правка одного поля не должна стирать из поиска остальные: строка
    // пересчитывается от слитых значений, а не от пришедших.
    await updateRequirement(flower.id, { activity: 'Кофейня навынос' });
    check('правка вида деятельности не теряет требования из поиска',
      (await requirementList({ q: 'витрина' })).rows.some((r) => r.id === flower.id));
    check('и находится по новому виду деятельности',
      (await requirementList({ q: 'кофейня' })).rows.some((r) => r.id === flower.id));

    // Чужой код не ложится в базу молча — иначе подбор по нему не нашёл
    // бы ничего и не сказал почему.
    const strange = await createRequirement({
      client_name: 'Странный Код', deal_type: 'rent',
      subkinds: ['retail', 'нетакого'], needs: ['нетакого'],
    });
    check('неизвестный код вида помещения отброшен',
      (await getRequirement(strange.id))?.subkinds.join() === 'retail',
      String((await getRequirement(strange.id))?.subkinds));
    check('и неизвестное требование тоже',
      (await getRequirement(strange.id))?.needs.length === 0);

    // -----------------------------------------------------------------
    // ПО КАКОМУ ОБЪЯВЛЕНИЮ ПОЗВОНИЛИ
    // -----------------------------------------------------------------
    const calledAbout = await createObject({
      kind: 'commercial', deal_type: 'rent', address: 'Исанова 8',
      price_minor: 90_000, owner_name: 'Хозяин Исанова', owner_phone: '0700 44 55 66',
    });
    const byAd = await createRequirement({
      client_name: 'Позвонил По Объявлению', deal_type: 'rent',
      source_object_id: calledAbout.id,
    });
    check('объявление записалось в потребность',
      (await getRequirement(byAd.id))?.source_object_id === calledAbout.id);

    // Внешний ключ в D1 включён: несуществующий id уронил бы всё
    // сохранение, и агент потерял бы заполненную форму.
    const ghost = await createRequirement({
      client_name: 'Объект Исчез', deal_type: 'rent',
      source_object_id: 'нет-такого-объекта',
    });
    check('несуществующее объявление не ложится, но заявка сохраняется',
      (await getRequirement(ghost.id))?.source_object_id === null);

    await updateRequirement(byAd.id, { source_object_id: null });
    check('связь с объявлением снимается',
      (await getRequirement(byAd.id))?.source_object_id === null);

    // -----------------------------------------------------------------
    // Поиск лида по человеку: имя, номер — и граница инварианта 4
    // -----------------------------------------------------------------
    check('лид находится по имени клиента',
      (await requirementList({ q: 'поисковый' })).rows.some((r) => r.id === searchNeed.id));

    check('и по номеру телефона клиента',
      (await requirementList({ q: '0555 10 20 35' })).rows.some((r) => r.id === searchNeed.id));

    check('номер находится и записанный слитно',
      (await requirementList({ q: '102035' })).rows.some((r) => r.id === searchNeed.id));

    // Тот же номер в списке контактов: колонка хранит девять цифр без
    // кода страны, а набирают с нулём и пробелами.
    check('контакт находится по номеру, набранному с нулём и пробелами',
      (await contactList('0555 10 20 35')).rows.some((c) => c.id === searchClient.id));

    /* Клиент, заведённый ВМЕСТЕ с потребностью, а не отдельной
       карточкой. Три пути создания контакта идут мимо contacts.ts —
       из объекта, из потребности и из заявки с сайта, — и все три не
       заполняли search_text. Поиск идёт по ней, так что клиент,
       заведённый одним из этих путей, по собственному имени не
       находился ни в лидах, ни в контактах. */
    const bornWithNeed = await createRequirement({
      client_name: 'Рождённая Заявкой', deal_type: 'rent',
    });
    check('клиент, заведённый вместе с потребностью, ищется по имени',
      (await requirementList({ q: 'рождённая' })).rows.some((r) => r.id === bornWithNeed.id));
    check('и находится в списке контактов',
      (await contactList('рождённая')).rows.some((c) => c.name === 'Рождённая Заявкой'));

    /* Дата появления заявки. У перенесённых из Битрикса created_at —
       день импорта, один на все 1343 строки, поэтому настоящая дата
       живёт отдельной колонкой. У заведённой здесь её нет, и ответом
       служит created_at: null тут значит «заявка наша», а не «дата
       неизвестна». */
    const bornRow = (await requirementList({ q: 'рождённая' })).rows
      .find((r) => r.id === bornWithNeed.id);
    check('у заявки, заведённой здесь, своей даты происхождения нет',
      bornRow !== undefined && bornRow.origin_at === null);

    // Направление должно работать у каждой колонки, которую предлагает
    // поле порядка. «По изменению» раньше было запасным порядком, и dir
    // к нему не применялся: выбор «по возрастанию» молча не менял ничего.
    const свежие = (await requirementList({ sort: 'updated', dir: 'desc', perPage: 5 })).rows;
    const старые = (await requirementList({ sort: 'updated', dir: 'asc', perPage: 5 })).rows;
    check('порядок по изменению разворачивается направлением',
      свежие.length > 1 && старые.length > 1 && свежие[0].id !== старые[0].id);

    /* ЭТАПЫ СПРОСА подробнее статуса. Этап и статус ставятся вместе:
       всё, что смотрит на статус, обязано видеть верное значение. */
    const stagedRent = await createRequirement({
      contact_id: searchClient.id, deal_type: 'rent', requirements_text: 'этапы аренды',
    });
    const stagedSale = await createRequirement({
      contact_id: searchClient.id, deal_type: 'sale', requirements_text: 'этапы покупки',
    });

    const kp = await setRequirementStage(stagedRent.id, 'kp_sent');
    check('«КП отправлено» ставит этап и базовый статус «квалифицирована»',
      kp.stage === 'kp_sent' && kp.status === 'qualified');
    check('доска видит заявку в колонке «КП отправлено», а не «Квалифицирована»',
      (await requirementList({ deal: 'rent', stage: 'kp_sent', perPage: 200 })).rows
        .some((r) => r.id === stagedRent.id)
      && !(await requirementList({ deal: 'rent', stage: 'qualified', perPage: 200 })).rows
        .some((r) => r.id === stagedRent.id));
    check('счётчик колонок различает этапы одного статуса',
      ((await requirementStageCounts('rent')).kp_sent ?? 0) >= 1);

    // Этапы у воронок разные, и чужой не ставится. «В ожидании» есть
    // только у аренды; у покупки своего последнего этапа нет с тех пор,
    // как убрали приехавший из Битрикса «Royalololo».
    await throws('«В ожидании» у покупки не ставится',
      () => setRequirementStage(stagedSale.id, 'waiting'), Invalid);
    await throws('и убранный «Royalololo» больше не ставится нигде',
      () => setRequirementStage(stagedSale.id, 'royal'), Invalid);
    const saleShowings = await setRequirementStage(stagedSale.id, 'showings');
    check('а «Показы» у покупки ставятся, со статусом «показы»',
      saleShowings.stage === 'showings' && saleShowings.status === 'in_showings');
    await throws('«в сделке» доской не ставится (инвариант 2)',
      () => setRequirementStage(stagedSale.id, 'in_deal'), Invalid);

    /* ИСХОД СТАВИТСЯ ЩЕЛЧКОМ, как и обычный этап.
     *
     * Раньше здесь стоял отказ на всё завершающее: исход требовал
     * причины, а щелчком её не спросишь. Теперь причина и есть название
     * этапа, и завершать можно с доски и с карточки — иначе исход
     * отмечают через «Редактировать» по заявке за раз и при пяти
     * тысячах заявок не отмечают вовсе. */
    const won = await setRequirementStage(stagedRent.id, 'closed');
    check('«Успешная сделка» ставится щелчком и даёт статус «закрыта»',
      won.stage === 'closed' && won.status === 'closed',
      `${won.stage} / ${won.status}`);
    // Это не провал, и причины у него нет: закрыли мы.
    check('у успешной сделки причины нет', won.closed_reason === null,
      String(won.closed_reason));

    const lost = await setRequirementStage(stagedRent.id, 'lost');
    check('«Проигранная сделка» ставится щелчком и даёт статус «отвал»',
      lost.stage === 'lost' && lost.status === 'lost',
      `${lost.stage} / ${lost.status}`);

    /* ОТЧЕГО ПРОИГРАЛИ — ОТБОР, А НЕ ЭТАП.
     *
     * «Нашли сами» стояло на полосе отдельной кнопкой рядом с
     * «Проигранной сделкой» и читалось как другое состояние, хотя в
     * базе это одно: заявка проиграна. Руками теперь выбирают из двух,
     * а 195 перенесённых «нашли сами» никуда не делись и достаются
     * отбором: это ответ на вопрос «сколько клиентов ушло мимо нас». */
    await throws('«нашли сами» руками не ставится — исходов два',
      () => setRequirementStage(stagedRent.id, 'self_found'), Invalid);

    await db.prepare(
      `update requirements set stage = 'self_found', status = 'lost',
                               closed_reason = 'нашли сами' where id = ?`,
    ).bind(stagedRent.id).run();
    check('отбор находит заявку по причине «нашли сами»',
      (await requirementList({ status: 'self_found', perPage: 200 })).rows
        .some((r) => r.id === stagedRent.id));
    // А на доске она в общей колонке проигранных: отдельной у неё нет.
    check('на доске «нашли сами» лежит в проигранных',
      (await requirementList({ stage: 'lost', perPage: 200 })).rows
        .some((r) => r.id === stagedRent.id));

    /* ИМЯ КЛИЕНТА ПРАВИТСЯ ИЗ ЗАЯВКИ.
     *
     * Заявка со звонка заводится сама, и клиент у неё зовётся «Звонок
     * +996707070730»: имени в разговоре ещё не было. Агент
     * перезванивает, узнаёт — и называть человека должен там, где он на
     * него смотрит. Раньше раздел «Клиент» показывался только при
     * заведении, и приходилось искать карточку контакта.
     */
    {
      await db.prepare('update contacts set name = ? where id = ?')
        .bind('Звонок +996707070730', stagedRent.contact_id).run();

      await updateRequirement(stagedRent.id, { client_name: 'Гульназ' });
      const named = await db.prepare('select name from contacts where id = ?')
        .bind(stagedRent.contact_id).first<{ name: string }>();
      check('имя клиента ставится из правки заявки', named?.name === 'Гульназ',
        String(named?.name));

      // Поиск обязан найти человека по НОВОМУ имени: search_text пишет
      // тот же updateContact, и мимо него имя писать нельзя.
      const found = await db.prepare(
        "select id from contacts where search_text like '%гульназ%'").all<{ id: string }>();
      check('контакт находится поиском по новому имени',
        (found.results ?? []).some((r) => r.id === stagedRent.contact_id));

      // Пустое поле НЕ СТИРАЕТ имя: оно приходит пустым и тогда, когда
      // контакт агенту не показан, а у контакта имя обязательно.
      await updateRequirement(stagedRent.id, { client_name: '' });
      const still = await db.prepare('select name from contacts where id = ?')
        .bind(stagedRent.contact_id).first<{ name: string }>();
      check('пустое имя не стирает клиента', still?.name === 'Гульназ',
        String(still?.name));
    }

    const reopened = await setRequirementStage(stagedRent.id, 'showings');
    check('заявку можно вернуть в работу тем же щелчком',
      reopened.stage === 'showings' && reopened.status === 'in_showings');
    // Причина живёт ровно столько, сколько исход: иначе карточка
    // объясняла бы провал, которого больше нет.
    check('возврат в работу убирает причину', reopened.closed_reason === null,
      String(reopened.closed_reason));

    // Статус сменили мимо этапа — этап сбрасывается, колонка следует
    // из статуса, а не застревает на «Принимают решение».
    await setRequirementStage(stagedRent.id, 'deciding');
    const reset = await updateRequirement(stagedRent.id, { status: 'new' });
    check('смена статуса мимо этапа сбрасывает этап',
      reset.stage === null
      && (await requirementList({ deal: 'rent', stage: 'new', perPage: 200 })).rows
        .some((r) => r.id === stagedRent.id));

    /* То же у объектов — для колонок, которым курс не нужен: дата заведения и площадь.
       Проверка про цену живёт ниже, рядом с курсом: без него сравнивать
       доллары с сомами нечем. */
    const дешёвый = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'Порядок, меньший',
      price_minor: 10_000_00, currency: 'USD', area: 30,
    });
    const дорогой = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'Порядок, больший',
      price_minor: 90_000_00, currency: 'USD', area: 300,
    });
    const этиДва = new Set([дешёвый.id, дорогой.id]);
    for (const col of ['created', 'area'] as const) {
      const сверху = async (dir: 'asc' | 'desc') =>
        (await objectList({ sort: col, dir, perPage: 200 })).rows
          .find((o) => этиДва.has(o.id))?.id;
      check(`порядок объектов по «${col}» разворачивается направлением`,
        (await сверху('desc')) !== (await сверху('asc')));
    }

    // Двух цифр нет почти ни в одном номере: если бы они шли в условие,
    // поиск отдавал бы всех, у кого телефон вообще есть.
    check('две цифры не превращают поиск в список всех с телефоном',
      !(await requirementList({ q: '55' })).rows.some((r) => r.id === searchNeed.id));

    // Инвариант 4 целиком: имя в строке Борису скрыто, и находиться по
    // номеру лид тоже не должен — иначе поиск обходил бы запрет.
    await loginAs(db, boris);
    check('чужого клиента по его номеру не найти',
      !(await requirementList({ q: '0555 10 20 35' })).rows.some((r) => r.id === searchNeed.id));
    check('и по имени тоже не найти',
      !(await requirementList({ q: 'поисковый' })).rows.some((r) => r.id === searchNeed.id));
    await loginAs(db, anna);

    /* Номер уже в базе. Раньше отказывал индекс, и агент читал «Не
       получилось» — без причины и без подсказки. */
    const samePhone = async () => {
      try {
        await createRequirement({
          deal_type: 'rent', client_name: 'Второй Такой Же', client_phone: '+996 555 10 20 35',
        });
        return 'завелась';
      } catch (e) { return (e as Error).message; }
    };
    const ownAnswer = await samePhone();
    check('занятый номер: своему агенту названо, чей он',
      ownAnswer.includes('уже записан') && ownAnswer.includes('Гульназ'), ownAnswer);
    await loginAs(db, boris);
    const foreignAnswer = await samePhone();
    check('занятый номер: чужому имя клиента не названо',
      foreignAnswer.includes('уже есть у коллеги') && !foreignAnswer.includes('Гульназ'),
      foreignAnswer);
    await loginAs(db, anna);
    const annaClient = searchNeed.contact_id;
    const secondNeed = await createRequirement({ deal_type: 'sale', contact_id: annaClient });
    check('знакомому клиенту вторая потребность заводится',
      secondNeed.contact_id === annaClient && (await knownClient(annaClient))?.name === 'Гульназ');
    await loginAs(db, boris);
    let foreignNeed = 'завелась';
    try {
      await createRequirement({ deal_type: 'sale', contact_id: annaClient });
    } catch (e) { foreignNeed = (e as Error).message; }
    check('чужого закрытого клиента по ссылке не подставить',
      foreignNeed === 'Клиент не найден' && (await knownClient(annaClient)) === null, foreignNeed);
    await loginAs(db, anna);
    /* «Не заполнено» считает то же, что пишет карточка. */
    const live = (await requirementList({ perPage: 200 })).rows
      .filter((r) => r.status !== 'closed' && r.status !== 'lost');
    const byRule = (word: string | null) => live
      .filter((r) => (word ? missingTerms(r).includes(word) : missingTerms(r).length > 0))
      .map((r) => r.id).sort().join();
    const byQuery = async (gap: string) => (await requirementList({ gap, perPage: 200 })).rows
      .map((r) => r.id).sort().join();
    check('отбор «не заполнено» совпадает с тем, что пишет карточка',
      byRule(null) !== '' && byRule('бюджет') !== byRule('тип')
        && await byQuery('any') === byRule(null)
        && await byQuery('budget') === byRule('бюджет')
        && await byQuery('zone') === byRule('район')
        && await byQuery('area') === byRule('площадь')
        && await byQuery('kind') === byRule('тип'));
    const gapUrl = parseFilters({ gap: 'budget', src: 'me', page: '2' });
    check('«не заполнено» и «мои» держатся на следующей странице',
      pageHref('/x', gapUrl, 3) === '/x?gap=budget&src=me&page=3'
        && parseFilters({ gap: 'чушь' }).gap === null);

    /* CSV и экран — один отбор. Каждое условие обязано что-то отсечь,
       иначе совпадение ничего не доказывает. */
    const csvRows = async (qs: string) => {
      const res = await exportRequirements(
        new Request(`https://x/cabinet/requirements/export?${qs}`));
      // Перевод строки внутри кавычек — не новая запись.
      return (await res.text()).replace(/"(?:[^"]|"")*"/g, '""').trim().split(/\r?\n/).length - 1;
    };
    // Одна запись, не похожая на остальные: чужая, на 900 м², в сомах.
    const oddNeed = secondNeed.id;
    const asWas = await db.prepare(
      `select agent_id, area_min, budget_max_minor, budget_currency, kinds
         from requirements where id = ?`).bind(oddNeed).first<Record<string, unknown>>();
    const setOdd = (v: Record<string, unknown>) => db.prepare(
      `update requirements set agent_id = ?, area_min = ?, budget_max_minor = ?,
              budget_currency = ?, kinds = ? where id = ?`)
      .bind(v.agent_id, v.area_min, v.budget_max_minor, v.budget_currency, v.kinds, oddNeed).run();
    await setOdd({ agent_id: boris, area_min: 900, budget_max_minor: 100,
      budget_currency: 'KGS', kinds: '["land"]' });
    const everything = (await requirementList({ perPage: 5000 })).total;
    const wrong: string[] = [];
    for (const qs of ['bmin=5&cur=KGS', 'amax=50', 'rooms=2', 'kind=none', 'kind=land',
      'stage=new', 'gap=kind', 'src=me']) {
      const shown = (await requirementList({
        ...requirementQuery(parseFilters(Object.fromEntries(new URLSearchParams(qs)))),
        perPage: 5000,
      })).total;
      const filed = await csvRows(qs);
      if (filed !== shown || shown >= everything) wrong.push(`${qs}: ${filed}/${shown}/${everything}`);
    }
    await setOdd(asWas!);
    check(`CSV потребностей отбирает то же, что экран ${wrong.join('; ')}`, wrong.length === 0);
    const staged = parseFilters({ stage: 'showing', deal: 'rent' });
    check('этап держится при листании, сортировке и в CSV',
      [pageHref('/x', staged, 2), sortHref('/x', staged, 'budget'), exportHref('/x', staged)]
        .every((h) => h.includes('stage=showing')));

    /* Тёзка: в его карточке — только его потребности. */
    const twin = await createRequirement({
      deal_type: 'rent', client_name: 'Гульназ', client_phone: '0555 41 42 43',
    });
    const twinNeeds = (await requirementList({ contactId: twin.contact_id })).rows;
    const annaNeeds = (await requirementList({ contactId: annaClient, perPage: 200 })).rows;
    check('карточка клиента не смешивает тёзок',
      twinNeeds.length === 1 && twinNeeds[0].id === twin.id
        && annaNeeds.some((r) => r.id === secondNeed.id)
        && annaNeeds.every((r) => r.id !== twin.id));
    await mergeContacts(annaClient, twin.contact_id);
    check('и второй клиент не завёлся',
      (await requirementList({ q: 'Второй Такой Же' })).rows.length === 0);

    /* Номер бывает и в самом тексте заявки: так сделку назвала АТС. Из
       этого списка живут доска, таблица и выгрузка. */
    const textNeed = await createRequirement({
      deal_type: 'rent', contact_id: searchNeed.contact_id,
      requirements_text: 'витражная мастерская, +996 555 313 233 - Входящий звонок',
    });
    const textSeen = async () => (await requirementList({ q: 'витражная' })).rows
      .find((r) => r.id === textNeed.id)?.requirements_text ?? '';
    check('своему агенту номер в тексте заявки виден',
      (await textSeen()).includes('+996 555 313 233'));
    await loginAs(db, boris);
    const textHidden = await textSeen();
    check('чужому номер в тексте скрыт, а слова клиента остаются',
      textHidden.includes('витражная') && textHidden.includes('номер скрыт')
        && !/313.?233/.test(textHidden), textHidden);
    await loginAs(db, anna);
    check('в самой записи номер цел: скрыт он только при показе',
      (await requirementCard(textNeed.id))?.requirements_text?.includes('+996 555 313 233') === true);

    /* Карточка объекта и инвариант 4. В списке собственник чужого
       объекта был скрыт, а карточка отдавала его имя любому, кто её
       открыл: щелчок по строке обходил запрет. */
    const annaFlat = await createObject({
      kind: 'flat', deal_type: 'rent', address: 'Карточка, собственник Анны',
      price_minor: 500_00, owner_name: 'Хозяин Анны', owner_phone: '0555 77 66 55',
    });
    const annaView = await objectCard(annaFlat.id);
    check('своему агенту карточка показывает собственника и телефон',
      annaView?.owner_name === 'Хозяин Анны' && annaView?.owner_phone != null);
    await loginAs(db, boris);
    const borisView = await objectCard(annaFlat.id);
    check('чужому — ни имени, ни телефона',
      borisView?.owner_name === null && borisView?.owner_phone === null
      && borisView?.owner_contact_id === null);
    check('но видно, что собственник есть, а не «не привязан»',
      borisView?.has_owner === 1);
    await loginAs(db, anna);

    /* Все люди объекта, а не один собственник. Контактное лицо —
       отдельная строка со своим телефоном; чужому агенту каждый контакт
       приходит строкой «скрыт», а не пропадает: иначе он завёл бы его
       второй раз. */
    const tszh = await createContact({ name: 'Председатель ТСЖ', phone: '0555 12 12 12' });
    await setObjectOwnership(annaFlat.id, tszh.id, 'contact_person');
    const annaPeople = await objectPeople(annaFlat.id);
    check('карточка объекта видит всех его людей',
      annaPeople.length === 2
      && annaPeople[0].role === 'owner'
      && annaPeople.some((m) => m.role === 'contact_person' && m.phone !== null));
    await loginAs(db, boris);
    const borisPeople = await objectPeople(annaFlat.id);
    check('чужому — те же две строки, но без имён и телефонов',
      borisPeople.length === 2 && borisPeople.every((m) => m.name === null && m.phone === null));
    await loginAs(db, anna);

    /* Добавить человека к объекту с его карточки. У объектов с house.kg
       номера собственника нет нигде, и вносить его приходится руками. */
    const noOwner = await createObject({
      kind: 'house', deal_type: 'sale', address: 'Карточка, без собственника',
      price_minor: 100_000_00,
    });
    const firstOwner = await addObjectContact(noOwner.id, {
      name: 'Собственник с карточки', phone: '0700 31 31 31', role: 'owner',
    });
    check('новый номер — новый контакт, привязан собственником',
      firstOwner.created
      && (await objectPeople(noOwner.id)).some((m) => m.contact_id === firstOwner.contact_id && m.role === 'owner'));

    const noOwner2 = await createObject({
      kind: 'house', deal_type: 'sale', address: 'Карточка, второй объект того же человека',
      price_minor: 120_000_00,
    });
    const againOwner = await addObjectContact(noOwner2.id, {
      name: 'как угодно', phone: '+996 700 313 131', role: 'owner',
    });
    check('тот же номер второй записи не заводит — привязывает существующий',
      !againOwner.created && againOwner.contact_id === firstOwner.contact_id);

    await loginAs(db, boris);
    await throws('к чужому объекту добавить человека нельзя',
      () => addObjectContact(noOwner.id, { name: 'Посторонний', phone: '0700 32 32 32', role: 'owner' }),
      Forbidden);
    const borisFlat = await createObject({
      kind: 'flat', deal_type: 'rent', address: 'Карточка, объект Бориса', price_minor: 400_00,
    });
    await throws('номер, который записан у коллеги, не открывается и не привязывается',
      () => addObjectContact(borisFlat.id, { name: 'Тот же', phone: '0700 31 31 31', role: 'owner' }),
      Conflict);
    await loginAs(db, anna);

    // -----------------------------------------------------------------
    // Числовые условия: бюджет пересечением, комнаты элементом массива
    // -----------------------------------------------------------------
    const budgetNeed = await createRequirement({
      contact_id: searchClient.id, deal_type: 'sale',
      budget_min_minor: 50_000_00, budget_max_minor: 60_000_00,
      budget_currency: 'USD', rooms: [2], area_min: 40, area_max: 60,
    });

    check('бюджет ищется пересечением: 55 000 попадает в 50–60 тысяч',
      (await requirementList({ budgetFrom: 55_000, budgetTo: 55_000, cur: 'USD' }))
        .rows.some((r) => r.id === budgetNeed.id));

    check('а 70 000 в этот отрезок не попадает',
      !(await requirementList({ budgetFrom: 70_000, cur: 'USD' }))
        .rows.some((r) => r.id === budgetNeed.id));

    check('валюта в условии обязательна: те же числа в сомах не находят',
      !(await requirementList({ budgetFrom: 55_000, budgetTo: 55_000, cur: 'KGS' }))
        .rows.some((r) => r.id === budgetNeed.id));

    check('площадь ищется пересечением отрезков',
      (await requirementList({ areaFrom: 50, areaTo: 50 }))
        .rows.some((r) => r.id === budgetNeed.id));

    check('комнаты сверяются элементом массива',
      (await requirementList({ rooms: 2 })).rows.some((r) => r.id === budgetNeed.id));

    check('и чужое число комнат не отдают',
      !(await requirementList({ rooms: 3 })).rows.some((r) => r.id === budgetNeed.id));

    // Вид недвижимости. «Жилая» — группа из четырёх видов, а пустой
    // массив значит «вида нет» и обязан отличаться от «любой»: заявок
    // без вида в боевой базе 612 из 1343.
    const commercialNeed = await createRequirement({
      contact_id: searchClient.id, deal_type: 'rent', kinds: ['commercial'],
    });
    const flatNeed = await createRequirement({
      contact_id: searchClient.id, deal_type: 'rent', kinds: ['flat'],
    });
    const noKindNeed = await createRequirement({
      contact_id: searchClient.id, deal_type: 'rent',
    });

    check('вид «коммерческая» отдаёт только коммерческую',
      (await requirementList({ kinds: ['commercial'] })).rows
        .some((r) => r.id === commercialNeed.id)
      && !(await requirementList({ kinds: ['commercial'] })).rows
        .some((r) => r.id === flatNeed.id));

    check('«жилая» — группа: квартира в неё попадает, коммерческая нет',
      (await requirementList({ kinds: ['flat', 'room', 'house', 'townhouse'] })).rows
        .some((r) => r.id === flatNeed.id)
      && !(await requirementList({ kinds: ['flat', 'room', 'house', 'townhouse'] })).rows
        .some((r) => r.id === commercialNeed.id));

    check('«не указан» — это пустой массив, а не отсутствие условия',
      (await requirementList({ kinds: [] })).rows.some((r) => r.id === noKindNeed.id)
      && !(await requirementList({ kinds: [] })).rows.some((r) => r.id === flatNeed.id));
    check('и по прежнему уже не находится',
      !(await requirementList({ q: 'тёплый' })).rows.some((r) => r.id === searchNeed.id));

    // То же для имени контакта.
    await updateContact(capsDupe.id, { name: 'СИДОРОВ Пётр' });
    check('переименованный контакт находится по новому имени',
      (await contactList('сидоров')).rows.some((c) => c.id === capsDupe.id));
    check('и по прежнему имени больше нет',
      !(await contactList('иван')).rows.some((c) => c.id === capsDupe.id));

    // Порядок списка: SQLite сравнивает побайтно, и для кириллицы это
    // значит, что все заглавные идут перед всеми строчными. Проверено
    // запросом к боевой базе: «Абрамов, Орозов, Яковлев, абрамов,
    // яковлев». Значит контакт, записанный строчными, уезжал в конец.
    // Пара выбрана так, чтобы побайтный порядок РАСХОДИЛСЯ с алфавитным:
    // строчная «а» это U+0430, заглавная «Я» — U+042F, то есть побайтно
    // «Яковлев» идёт ПЕРЕД «абрамов», хотя по алфавиту наоборот. Пара
    // «Абрамов»/«яблоков» для этого не годится: там оба порядка совпадают,
    // и проверка проходила бы на сломанной сортировке — проверено
    // мутацией, она так и прошла.
    await createContact({ name: 'абрамов Клиент', phone: '0555 10 20 38' });
    await createContact({ name: 'Яковлев Клиент', phone: '0555 10 20 39' });

    // «Только мои» и «есть в работе»: тот же счёт, что в строках списка.
    const everyone = (await contactList(null, null, 'desc', 1, null, 5000)).rows;
    const contactIds = (l: Array<{ id: string }>) => l.map((c) => c.id).sort().join();
    const picks = async (only: { mine?: boolean; open?: boolean }) =>
      contactIds((await contactList(null, null, 'desc', 1, null, 5000, only)).rows);
    check('отбор контактов «только мои» и «есть в работе» совпадает со строками',
      await picks({ mine: true }) === contactIds(everyone.filter((c) => c.mine))
        && await picks({ open: true }) === contactIds(everyone.filter((c) => c.open_requirements > 0))
        && await picks({ mine: true, open: true })
          === contactIds(everyone.filter((c) => c.mine && c.open_requirements > 0)),
      `ВСЕГО/МОИ/В РАБОТЕ ${everyone.length}/${everyone.filter((c) => c.mine).length}/${everyone.filter((c) => c.open_requirements > 0).length}`);
    check('отбор контактов держится при листании и в CSV',
      pageHref('/x', parseFilters({ src: 'me', open: '1' }), 2) === '/x?open=1&src=me&page=2');

    const order = (await contactList(null, 'name', 'asc')).rows.map((c) => c.name);
    const abramov = order.indexOf('абрамов Клиент');
    const yakovlev = order.indexOf('Яковлев Клиент');
    check('строчный «абрамов» идёт раньше заглавного «Яковлева»',
      abramov >= 0 && yakovlev >= 0 && abramov < yakovlev,
      `порядок: ${order.join(' | ')}`);

    // И наоборот — иначе проверка проходила бы на любом устойчивом
    // порядке, хоть бы и на обратном.
    const desc = (await contactList(null, 'name', 'desc')).rows.map((c) => c.name);
    check('а в обратном порядке — позже',
      desc.indexOf('Яковлев Клиент') < desc.indexOf('абрамов Клиент'),
      `порядок: ${desc.join(' | ')}`);

    // -----------------------------------------------------------------
    // Курс Нацбанка: разбор ответа
    // -----------------------------------------------------------------
    // Ответ взят с www.nbkr.kg/XML/daily.xml как есть, вместе с
    // объявлением кодировки и запятой в числе.
    const nbkr = `<?xml version="1.0" encoding="windows-1251" ?>
<CurrencyRates Name="Daily Exchange Rates" Date="28.11.2026">
<Currency ISOCode="USD">
<Nominal>1</Nominal>
<Value>87,4500</Value>
</Currency>
<Currency ISOCode="KZT">
<Nominal>100</Nominal>
<Value>19,0900</Value>
</Currency>
</CurrencyRates>`;

    const snap = parseNbkr(nbkr);
    check('курс разобран', Boolean(snap));
    check('дата приведена к ISO', snap?.asOf === '2026-11-28', String(snap?.asOf));

    // ГЛАВНОЕ. Разделитель у Нацбанка — ЗАПЯТАЯ, и parseFloat('87,4500')
    // молча возвращает 87. Курс занизился бы в сто раз, цены в сомах
    // вышли бы втрое меньше правды, и поймать это можно только глазами.
    const usd = snap?.rates.find((r) => r.code === 'USD');
    check('запятая прочитана как десятичный разделитель',
      usd?.somPerUnit === 87.45, String(usd?.somPerUnit));

    // Значение относится к Nominal единицам, а не к одной.
    const kzt = snap?.rates.find((r) => r.code === 'KZT');
    check('номинал учтён: 100 тенге по 19,09 — это 0,1909 за тенге',
      Math.abs((kzt?.somPerUnit ?? 0) - 0.1909) < 1e-9, String(kzt?.somPerUnit));

    check('мусор вместо ответа — пусто, а не ноль', parseNbkr('не xml') === null);
    check('ответ без даты не принимается',
      parseNbkr('<CurrencyRates><Currency ISOCode="USD"><Nominal>1</Nominal>'
        + '<Value>87,45</Value></Currency></CurrencyRates>') === null);

    // Пересчёт.
    check('доллары в сомы', convert(100, 'USD', 'KGS', 87.45) === 8745);
    check('сомы в доллары',
      Math.abs((convert(8745, 'KGS', 'USD', 87.45) ?? 0) - 100) < 1e-9);
    check('своя валюта возвращается как есть', convert(100, 'USD', 'USD', 87.45) === 100);
    // Без курса пересчёта нет. Это не «примерно столько» — это неправда.
    check('без курса пересчёта нет', convert(100, 'USD', 'KGS', null) === null);
    check('нулевой курс не принимается', convert(100, 'USD', 'KGS', 0) === null);
    check('третья валюта без курса — пусто', convert(100, 'EUR', 'KGS', 87.45) === null);

    // -----------------------------------------------------------------
    // WhatsApp: кнопка ведёт в переписку с готовым сообщением
    // -----------------------------------------------------------------
    const LABELS = { call: 'Позвонить', whatsapp: 'WhatsApp', telegram: 'Telegram' };
    const withWa = { phone: '0700 11 22 33', whatsapp: 1, telegram_user: null };

    const wa = contactLinks(withWa, LABELS,
      'Добрый день! Объект: Чүй 120, 55 000 $.\nhttps://liberterra.kg/ru/objects/abc')
      .find((l) => l.kind === 'whatsapp');

    check('ссылка ведёт на wa.me с международным номером',
      wa?.href.startsWith('https://wa.me/996700112233?text=') === true, String(wa?.href));

    // Текст обязан быть закодирован: пробелы, перенос строки и ссылка
    // внутри параметра иначе обрежут сообщение по первому же знаку,
    // который браузер прочтёт как служебный.
    check('пробелы закодированы', wa?.href.includes('%20') === true);
    check('перенос строки закодирован', wa?.href.includes('%0A') === true);
    check('в ссылке нет сырых пробелов', !/ /.test(wa?.href ?? ' '));
    check('и текст восстанавливается обратно',
      decodeURIComponent((wa?.href ?? '').split('text=')[1] ?? '')
        .includes('Чүй 120, 55 000 $'));

    // Без текста — обычная ссылка, без хвоста.
    const bare = contactLinks(withWa, LABELS).find((l) => l.kind === 'whatsapp');
    check('без сообщения ссылка остаётся чистой',
      bare?.href === 'https://wa.me/996700112233', String(bare?.href));
    check('пустое сообщение хвоста не добавляет',
      contactLinks(withWa, LABELS, '   ').find((l) => l.kind === 'whatsapp')?.href
        === 'https://wa.me/996700112233');

    // Агент не отметил WhatsApp — кнопки нет, сколько ни передавай текст.
    check('без отметки кнопки WhatsApp нет',
      !contactLinks({ phone: '0700 11 22 33', whatsapp: 0, telegram_user: null },
        LABELS, 'текст').some((l) => l.kind === 'whatsapp'));

    check('номер приводится к международному виду',
      phoneDigits('0700 11 22 33') === '996700112233');
    // Номера собственников из Битрикса лежат девятью цифрами: «222991985».
    // Ссылка tel:222991985 с телефона не дозванивается.
    check('девять цифр из Битрикса звонятся через +996',
      telHref('222991985') === 'tel:+996222991985', String(telHref('222991985')));
    check('и читаются по-человечески',
      phoneText('222991985') === '+996 222 99 19 85', String(phoneText('222991985')));
    check('местный номер с нулём — тоже +996',
      telHref('0555 12 34 56') === 'tel:+996555123456');
    check('российский номер не превращается в кыргызский',
      telHref('79607876980') === 'tel:+79607876980');
    check('пустой номер ссылки не даёт', telHref(null) === undefined && telHref('12') === undefined);
    {
      const fmt = await createContact({ name: 'Формат номера', phone: '0709 11 22 99' });
      const saved = await contactPhones(fmt.id);
      check('новый номер хранится с кодом страны: +996709112299',
        saved[0]?.phone === '+996709112299', String(saved[0]?.phone));
    }

    // -----------------------------------------------------------------
    // Порог рынка: заявку ниже самого дешёвого объявления не принимаем
    // -----------------------------------------------------------------
    // Считается по ОБЪЯВЛЕНИЯМ РЫНКА, а не по нашему каталогу. Раньше по
    // каталогу — и это ровно столько же, сколько не работало: объектов в
    // нём четыре при отсечке в пять, порога не было ни по какому срезу.
    await loginAs(db, anna);

    let adNo = 0;
    const addAd = (p: {
      kind?: string; deal?: 'rent' | 'sale'; city?: string;
      rooms?: number | null; period?: 'month' | 'day' | null;
      kgs?: number | null; usd?: number | null;
    }) => db.prepare(
      `insert into market_listings
         (id, source, source_id, url, deal_type, kind, city, rooms,
          price_kgs_minor, price_usd_minor, rent_period,
          first_seen_at, last_seen_at)
       values (?, 'house.kg', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      `ad-${++adNo}`, `src-${adNo}`, `https://example.invalid/${adNo}`,
      p.deal ?? 'rent', p.kind ?? 'flat', p.city ?? 'Бишкек',
      p.rooms ?? null, p.kgs ?? null, p.usd ?? null,
      p.period === undefined ? 'month' : p.period,
      '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z',
    ).run();

    // Пять однокомнатных по 30 000–50 000 сом. Пять — ровно столько,
    // сколько нужно, чтобы порог вообще появился.
    for (const kgs of [30_000_00, 35_000_00, 40_000_00, 45_000_00, 50_000_00]) {
      await addAd({ rooms: 1, kgs });
    }

    const floor = await priceFloor({
      deal: 'rent', kind: 'flat', city: 'Бишкек', rooms: 1,
      rentPeriod: 'month', currency: 'KGS',
    });
    check('порог равен самой дешёвой цене, а не средней',
      floor?.floor_minor === 30_000_00, String(floor?.floor_minor));
    check('и видно, по скольки объявлениям он посчитан',
      floor?.based_on === 5, String(floor?.based_on));
    check('валюта порога — валюта бюджета', floor?.currency === 'KGS');

    // Комнатность. Ради неё всё и затевалось: порог без неё считался бы
    // по самой дешёвой однушке и трёшку пропускал бы любую.
    for (const kgs of [70_000_00, 75_000_00, 80_000_00, 85_000_00, 90_000_00]) {
      await addAd({ rooms: 3, kgs });
    }
    const floor3 = await priceFloor({
      deal: 'rent', kind: 'flat', city: 'Бишкек', rooms: 3,
      rentPeriod: 'month', currency: 'KGS',
    });
    check('у трёхкомнатных порог свой, а не общий с однушками',
      floor3?.floor_minor === 70_000_00, String(floor3?.floor_minor));
    check('и посчитан только по ним', floor3?.based_on === 5, String(floor3?.based_on));

    // Период аренды. Однокомнатная посуточно стоит 3000 сом: смешай их с
    // помесячными — и помесячная заявка перестанет проверяться вовсе.
    for (const kgs of [3_000_00, 3_200_00, 3_400_00, 3_600_00, 3_800_00]) {
      await addAd({ rooms: 1, kgs, period: 'day' });
    }
    check('посуточные не роняют помесячный порог',
      (await priceFloor({
        deal: 'rent', kind: 'flat', city: 'Бишкек', rooms: 1,
        rentPeriod: 'month', currency: 'KGS',
      }))?.floor_minor === 30_000_00);
    check('а у посуточных порог свой',
      (await priceFloor({
        deal: 'rent', kind: 'flat', city: 'Бишкек', rooms: 1,
        rentPeriod: 'day', currency: 'KGS',
      }))?.floor_minor === 3_000_00);

    // Город. Бишкекские цены не должны запрещать заявку в другом городе.
    check('в городе без объявлений порога нет',
      (await priceFloor({
        deal: 'rent', kind: 'flat', city: 'Ош', rooms: 1,
        rentPeriod: 'month', currency: 'KGS',
      })) === null);

    // Валюта. Объявления в сомах не дают порога долларовому бюджету:
    // пересчитывать нечем, а запрет по чужой валюте был бы ложным.
    check('сомовые объявления не дают порога долларовому бюджету',
      (await priceFloor({
        deal: 'rent', kind: 'flat', city: 'Бишкек', rooms: 1,
        rentPeriod: 'month', currency: 'USD',
      })) === null);

    // Мало данных — порога нет. Запрет по незнанию хуже отсутствия
    // запрета: в этом срезе рынок нам неизвестен.
    //
    // ТРИ объявления, а не ноль: на нуле проверка прошла бы и без отсечки
    // по числу — порога там нет просто потому, что нечего считать.
    for (const kgs of [60_000_00, 70_000_00, 80_000_00]) {
      await addAd({ rooms: 4, kgs });
    }
    check('по трём объявлениям порога нет — выборка слишком мала',
      (await priceFloor({
        deal: 'rent', kind: 'flat', city: 'Бишкек', rooms: 4,
        rentPeriod: 'month', currency: 'KGS',
      })) === null);
    check('и такая заявка проходит',
      Boolean(await submitRequest({
        phone: '0555 77 66 52', deal: 'rent', housing_type: 'flat',
        rooms: 4, budget_minor: 1_000_00, budget_currency: 'KGS',
      })));

    check('и по виду жилья, которого на рынке нет',
      (await priceFloor({
        deal: 'rent', kind: 'garage', city: 'Бишкек', rooms: 1,
        rentPeriod: 'month', currency: 'KGS',
      })) === null);

    // Вид жилья берётся из ТОГО ЖЕ поля, что и запись в заявку.
    //
    // Форма не шлёт housing_type — она шлёт подробный space_type, а
    // огрубление выводится из него. Порог же читал housing_type, то есть
    // всегда null: фильтра по виду жилья не было, и однокомнатная
    // КВАРТИРА мерялась заодно комнатами в подселении. На живых данных
    // это 10 512 сом вместо 30 000, и заявка за 25 000 проходила.
    //
    // Комнаты здесь дешевле квартир — иначе проверка прошла бы и со
    // сломанным фильтром.
    for (const kgs of [8_000_00, 9_000_00, 10_000_00, 11_000_00, 12_000_00]) {
      await addAd({ kind: 'room', rooms: 1, kgs });
    }
    let byRoom: unknown = null;
    try {
      await submitRequest({
        phone: '0555 77 66 57', deal: 'rent', space_type: 'flat',
        rooms: 1, budget_minor: 20_000_00, budget_currency: 'KGS',
      });
    } catch (e) { byRoom = e; }
    check('заявка на КВАРТИРУ не меряется ценой комнаты',
      (byRoom as BudgetTooLow)?.floor === 30_000,
      String((byRoom as BudgetTooLow)?.floor));

    // И наоборот: заявка на комнату мерится комнатами, а не квартирами.
    check('а заявка на комнату проходит по своей цене',
      Boolean(await submitRequest({
        phone: '0555 77 66 58', deal: 'rent', space_type: 'room',
        rooms: 1, budget_minor: 15_000_00, budget_currency: 'KGS',
      })));

    // Город заявки. Район ищется В ПРЕДЕЛАХ города: справочник уникален
    // по паре (город, имя), и одно и то же название встречается в разных
    // городах. Без этого заявка на «Джал» в Оше получила бы бишкекский
    // district_id и уехала бы к агентам не того города.
    {
      const inBishkek = await submitRequest({
        phone: '0555 41 00 01', deal: 'buy', housing_type: 'flat',
        city: 'Бишкек', district: 'Джал',
      });
      const b = await db.prepare(
        'select city, district_id, district_other from requests where id = ?',
      ).bind(inBishkek).first<{ city: string; district_id: string | null; district_other: string | null }>();
      check('район из справочника города ложится в district_id',
        b?.district_id !== null && b?.district_other === null, JSON.stringify(b));
      check('и город заявки сохраняется', b?.city === 'Бишкек', b?.city);

      const elsewhere = await submitRequest({
        phone: '0555 41 00 02', deal: 'buy', housing_type: 'flat',
        city: 'Ош', district: 'Джал',
      });
      const o = await db.prepare(
        'select city, district_id, district_other from requests where id = ?',
      ).bind(elsewhere).first<{ city: string; district_id: string | null; district_other: string | null }>();
      check('то же название в другом городе НЕ берёт чужой district_id',
        o?.district_id === null, JSON.stringify(o));
      check('а ложится своим вариантом', o?.district_other === 'Джал',
        o?.district_other ?? undefined);
      check('и город у неё свой', o?.city === 'Ош', o?.city);

      const noCity = await submitRequest({
        phone: '0555 41 00 03', deal: 'buy', housing_type: 'flat',
        district: 'Джал',
      });
      const n = await db.prepare('select city from requests where id = ?')
        .bind(noCity).first<{ city: string }>();
      check('заявка без города считается бишкекской', n?.city === 'Бишкек', n?.city);
    }

    // Заявка ниже порога не принимается, и отказ несёт ЧИСЛА: форме нужен
    // порог и число объявлений, а не фраза, из которой их не достать.
    // Однокомнатная за 20 000 при пороге 30 000 — тот самый случай, ради
    // которого порог и считается по комнатности.
    let low: unknown = null;
    try {
      await submitRequest({
        phone: '0555 77 66 55', deal: 'rent', housing_type: 'flat',
        rooms: 1, district: 'Джал', budget_minor: 20_000_00, budget_currency: 'KGS',
      });
    } catch (e) { low = e; }

    check('заявка с бюджетом ниже рынка отклонена', low instanceof BudgetTooLow);
    check('и в отказе есть сам порог',
      (low as BudgetTooLow)?.floor === 30_000, String((low as BudgetTooLow)?.floor));
    check('и число объявлений, на которых он стоит',
      (low as BudgetTooLow)?.basedOn === 5, String((low as BudgetTooLow)?.basedOn));

    // Заявка без комнатности меряется всем рынком этого вида: человек не
    // назвал комнат — значит подойдёт любая, и запрещать можно только то,
    // чего нет совсем. Порог тот же, а объявлений под ним больше.
    let anyRooms: unknown = null;
    try {
      await submitRequest({
        phone: '0555 77 66 56', deal: 'rent', housing_type: 'flat',
        district: 'Джал', budget_minor: 20_000_00, budget_currency: 'KGS',
      });
    } catch (e) { anyRooms = e; }
    check('без комнатности порог берётся по всем квартирам',
      (anyRooms as BudgetTooLow)?.floor === 30_000,
      String((anyRooms as BudgetTooLow)?.floor));
    check('и объявлений под ним больше, чем у одной комнатности',
      (anyRooms as BudgetTooLow)?.basedOn === 13,
      String((anyRooms as BudgetTooLow)?.basedOn));

    // А ровно по порогу — принимается: «дешевле нет» не значит «нет».
    // Через try: если порог начнёт отсекать и равные, исключение оборвало
    // бы прогон раньше этой строки, и красный прогон сказал бы «что-то
    // упало» вместо «порог отсекает лишнее».
    let atFloor: string | null = null;
    let atFloorWhy: string | null = null;
    try {
      atFloor = await submitRequest({
        phone: '0555 77 66 54', deal: 'rent', housing_type: 'flat',
        district: 'Джал', budget_minor: 30_000_00, budget_currency: 'KGS',
      });
    } catch (e) { atFloorWhy = e instanceof Error ? e.message : String(e); }
    check('заявка ровно по порогу принимается', Boolean(atFloor), atFloorWhy ?? '');

    // Бюджет в другой валюте порогом не отсекается: сравнивать 200
    // долларов с 30 000 сомов как числа нельзя, а курса у витрины может и
    // не быть. Лучше принять заявку, чем отказать по неверному сравнению.
    let otherMoney: string | null = null;
    let otherWhy: string | null = null;
    try {
      otherMoney = await submitRequest({
        phone: '0555 77 66 53', deal: 'rent', housing_type: 'flat',
        district: 'Джал', budget_minor: 200_00, budget_currency: 'USD',
      });
    } catch (e) { otherWhy = e instanceof Error ? e.message : String(e); }
    check('бюджет в другой валюте порогом не отсекается',
      Boolean(otherMoney), otherWhy ?? '');

    // Объявления рынка убираются: иначе их порог отсекал бы заявки
    // следующих разделов, где речь не о деньгах вовсе.
    await db.prepare(`delete from market_listings where source_id like 'src-%'`).run();

    // -----------------------------------------------------------------
    // Администратор убирает свободные заявки в архив
    // -----------------------------------------------------------------
    {
      const cleaner = await seedAgent(db, 'archive-admin', 'admin');
      const helper = await seedAgent(db, 'archive-agent', 'agent');
      const stale = await submitRequest({ phone: '0555 41 00 01', deal: 'rent' });
      const taken = await submitRequest({ phone: '0555 41 00 02', deal: 'rent' });
      const rowOf = (id: string) => db.prepare(
        'select status, agent_id, archive_reason from requests where id = ?',
      ).bind(id).first<{ status: string; agent_id: string | null; archive_reason: string | null }>();

      await loginAs(db, helper);
      await throws('агент свободную заявку не закрывает',
        () => archiveRequest(stale, 'overdue'), Forbidden);
      await takeRequest(taken);

      await loginAs(db, cleaner);
      const freeBefore = (await requestCounts()).free;
      await archiveRequest(stale, 'found_self');
      const gone = await rowOf(stale);
      check('закрытая админом заявка ушла в архив с причиной',
        gone?.status === 'expired' && gone.archive_reason === 'found_self', JSON.stringify(gone));
      check('и ни на кого не записана', gone?.agent_id === null);
      check('счётчик свободных уменьшился', (await requestCounts()).free === freeBefore - 1);
      check('она видна среди закрытых',
        (await requestFeed('closed')).rows.some((r) => r.id === stale));
      check('и бот о ней не напоминает',
        !((await unclaimedRequests(0, new Date(Date.now() + 1000)))?.request_ids ?? []).includes(stale));

      await throws('взятую заявку из-под агента не убрать',
        () => archiveRequest(taken, 'overdue'), Conflict);
      check('она осталась у агента', (await rowOf(taken))?.agent_id === helper);
      await throws('без известной причины не закрыть',
        () => archiveRequest(stale, 'toString' as never), Invalid);

      await loginAs(db, helper);
      await throws('агент из архива не возвращает', () => restoreRequest(stale), Forbidden);
      await loginAs(db, cleaner);
      await restoreRequest(stale);
      const back = await rowOf(stale);
      check('возврат из архива делает заявку свободной',
        back?.status === 'new' && back.archive_reason === null, JSON.stringify(back));
      await throws('взятую возвратом не отнять', () => restoreRequest(taken), Conflict);

      await db.prepare('delete from requests where id in (?, ?)').bind(stale, taken).run();
      // Вместе с журналом: иначе сторож сочтёт их пропавшими.
      await db.prepare('delete from audit_log where entity_id in (?, ?)').bind(stale, taken).run();
      await db.prepare(`update agents set status = 'blocked' where id in (?, ?)`).bind(cleaner, helper).run();
      await loginAs(db, anna);
    }

    // -----------------------------------------------------------------
    // Застоявшаяся заявка: бот пишет агенту, который её взял
    // -----------------------------------------------------------------
    await loginAs(db, anna);
    // Без привязанного Telegram доставлять нечем, и агент в выборку не
    // попадает вовсе. Привязываем на время этой проверки и снимаем в
    // конце — ниже на этом стоит отдельная строка.
    await db.prepare('update agents set telegram_id = ? where id = ?')
      .bind(700100200, anna).run();

    const idleReq = await submitRequest({
      phone: '0555 33 22 11', name: 'Айбек', deal: 'rent', housing_type: 'flat',
      district: 'Джал', budget_minor: 15_000_00, budget_currency: 'KGS',
    });
    await takeRequest(idleReq);

    // Только что взятая заявка напоминания не даёт: сутки ещё не прошли.
    check('свежая заявка в напоминания не идёт',
      !(await idleRequests()).some((n) => n.request_id === idleReq));

    // Отматываем взятие на двое суток назад.
    await db.prepare('update requests set taken_at = ? where id = ?')
      .bind(new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString(), idleReq).run();

    const nudges = await idleRequests();
    const mine3 = nudges.find((n) => n.request_id === idleReq);
    check('застоявшаяся заявка даёт напоминание', Boolean(mine3));
    check('и оно адресовано тому, кто её взял', mine3?.agent_id === anna);
    check('в тексте есть клиент', mine3?.body.includes('Айбек') === true, mine3?.body);
    check('и бюджет', mine3?.body.includes('15000') === true, mine3?.body);

    // Напоминание уходит ОДИН раз: отметка ставится после доставки.
    await markRequestNudged(idleReq);
    check('после отметки напоминание не повторяется',
      !(await idleRequests()).some((n) => n.request_id === idleReq));

    // Если в каталоге есть подходящее — напоминать не о чем.
    //
    // Объект заводится ЗДЕСЬ, а не предполагается: первая версия
    // проверки опиралась на то, что в каталоге «наверняка что-то есть»
    // — и упала, потому что подходящего там не было. Проверка, стоящая
    // на допущении о чужих данных, проверяет не то, что обещает.
    const forHim = await createObject({
      kind: 'flat', deal_type: 'rent', address: 'Подходящая 1',
      zone: 'Центр', price_minor: 500_00, currency: 'USD',
    });
    await createMandate({ object_id: forHim.id, kind: 'non_exclusive' });
    await publishObject(forHim.id);

    const matchable = await submitRequest({
      phone: '0555 33 22 10', deal: 'rent', housing_type: 'flat',
      district: 'Центр', budget_minor: 1_000_00, budget_currency: 'USD',
    });
    await takeRequest(matchable);
    await db.prepare('update requests set taken_at = ? where id = ?')
      .bind(new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString(), matchable).run();
    check('по заявке с подходящим вариантом напоминания нет',
      !(await idleRequests()).some((n) => n.request_id === matchable),
      'в каталоге есть аренда в Центре дешевле 1000 $');

    await db.prepare('delete from mandates where object_id = ?').bind(forHim.id).run();
    await db.prepare('delete from objects where id = ?').bind(forHim.id).run();

    // Агенту без Telegram доставить нечем — в список он не попадает вовсе,
    // а не попадает и падает при отправке.
    await db.prepare('update agents set telegram_id = null where id = ?').bind(anna).run();
    const noTg = await submitRequest({
      phone: '0555 33 22 12', deal: 'rent', housing_type: 'flat',
      district: 'Джал', budget_minor: 15_000_00, budget_currency: 'KGS',
    });
    await takeRequest(noTg);
    await db.prepare('update requests set taken_at = ? where id = ?')
      .bind(new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString(), noTg).run();
    check('агенту без Telegram напоминание не собирается',
      !(await idleRequests()).some((n) => n.request_id === noTg));

    // -----------------------------------------------------------------
    // Непринятая заявка: одно сообщение всем, и не ночью
    // -----------------------------------------------------------------
    await db.prepare('update agents set telegram_id = ? where id = ?')
      .bind(700100200, anna).run();
    // Чистим поле: предыдущие блоки оставили заявки в разных состояниях.
    await db.prepare(`update requests set unclaimed_notified_at = ?`).bind(iso()).run();

    const noon = new Date('2026-11-27T06:00:00.000Z');   // 12:00 в Бишкеке
    const night = new Date('2026-11-27T20:00:00.000Z');  // 02:00 в Бишкеке

    const waiting1 = await submitRequest({
      phone: '0555 10 10 01', deal: 'rent', housing_type: 'flat',
      district: 'Джал', budget_minor: 40_000_00, budget_currency: 'KGS',
    });
    const waiting2 = await submitRequest({
      phone: '0555 10 10 02', deal: 'buy', housing_type: 'house',
    });
    await db.prepare(
      `update requests set created_at = ?, unclaimed_notified_at = null where id in (?, ?)`,
    ).bind(new Date(noon.getTime() - 3 * 3600 * 1000).toISOString(),
           waiting1, waiting2).run();

    const digest = await unclaimedRequests(2 * 3600 * 1000, noon);
    check('непринятые заявки собираются в ОДНО сообщение', Boolean(digest));
    check('и в нём обе', digest?.request_ids.length === 2,
      String(digest?.request_ids.length));
    check('получатель — агент с привязанным Telegram',
      digest?.recipients.some((r) => r.agent_id === anna) === true);
    check('в тексте видно, сколько заявка ждёт',
      digest?.body.includes('ждёт 3 ч') === true, digest?.body);

    // Ночью бот молчит — и НЕ отмечает заявки: иначе утром о них никто не
    // узнает. Это важнее самой тишины.
    check('ночью напоминания нет',
      (await unclaimedRequests(2 * 3600 * 1000, night)) === null);
    check('и заявки при этом не отмечены как отработанные',
      (await unclaimedRequests(2 * 3600 * 1000, noon))?.request_ids.length === 2);

    // Свежая заявка не торопит: два часа ещё не прошло.
    const justNow = await submitRequest({ phone: '0555 10 10 03', deal: 'rent' });
    await db.prepare('update requests set unclaimed_notified_at = null where id = ?')
      .bind(justNow).run();
    check('заявка моложе двух часов в сводку не идёт',
      !(await unclaimedRequests(2 * 3600 * 1000, noon))?.request_ids.includes(justNow));

    // Взятая заявка — не непринятая.
    await takeRequest(waiting1);
    check('взятая заявка из сводки уходит',
      !(await unclaimedRequests(2 * 3600 * 1000, noon))?.request_ids.includes(waiting1));

    // Отметка гасит повтор.
    await markUnclaimedNudged([waiting2]);
    check('после отметки сводки нет',
      (await unclaimedRequests(2 * 3600 * 1000, noon)) === null);

    // Возвращаем как было: ниже стоит проверка «без привязанного Telegram
    // статус „нечем доставить"», и привязка, оставленная здесь, ломает её.
    await db.prepare('update agents set telegram_id = null where id = ?').bind(anna).run();

    // -----------------------------------------------------------------
    // Что ищут: словарь подробнее, срок аренды в днях
    // -----------------------------------------------------------------
    // Огрубление выводится ИЗ подробного типа. Иначе два поля разойдутся,
    // и заявка на кабинет окажется заявкой на квартиру.
    check('кабинет огрубляется до коммерческой', coarseOf('cabinet') === 'commercial');
    check('рабочее место — тоже', coarseOf('desk') === 'commercial');
    check('квартира остаётся квартирой', coarseOf('flat') === 'flat');
    check('выдуманный тип не огрубляется в чужой', coarseOf('дом-мечты') === null);
    check('у каждого вида есть группа',
      SPACE_TYPES.every((t) => ['housing', 'commercial', 'workplace'].includes(t.group)));

    const office = await submitRequest({
      phone: '0555 20 20 01', deal: 'rent', space_type: 'cabinet',
      term_days_min: 90, term_days_max: 180,
    });
    const officeRow = await db.prepare(
      'select space_type, housing_type, term_days_min, term_days_max from requests where id = ?',
    ).bind(office).first<{
      space_type: string; housing_type: string;
      term_days_min: number; term_days_max: number;
    }>();

    check('подробный тип сохранён как есть', officeRow?.space_type === 'cabinet');
    check('а огрублённый выведен из него',
      officeRow?.housing_type === 'commercial', String(officeRow?.housing_type));
    check('срок сохранён в днях',
      officeRow?.term_days_min === 90 && officeRow?.term_days_max === 180);

    // Перепутанные местами границы — опечатка, а не повод терять заявку.
    const swapped = await submitRequest({
      phone: '0555 20 20 02', deal: 'rent', space_type: 'flat',
      term_days_min: 180, term_days_max: 30,
    });
    const swappedRow = await db.prepare(
      'select term_days_min, term_days_max from requests where id = ?',
    ).bind(swapped).first<{ term_days_min: number; term_days_max: number }>();
    check('перепутанные границы срока меняются местами',
      swappedRow?.term_days_min === 30 && swappedRow?.term_days_max === 180,
      `${swappedRow?.term_days_min}–${swappedRow?.term_days_max}`);

    // У покупки срока не бывает: пришёл — значит мусор из формы.
    const bought = await submitRequest({
      phone: '0555 20 20 03', deal: 'buy', space_type: 'house',
      term_days_min: 30, term_days_max: 90,
    });
    const boughtRow = await db.prepare(
      'select term_days_min, term_days_max from requests where id = ?',
    ).bind(bought).first<{ term_days_min: number | null; term_days_max: number | null }>();
    check('у покупки срок не сохраняется',
      boughtRow?.term_days_min === null && boughtRow?.term_days_max === null);

    // Выдуманный тип не подменяет огрубление чужим значением.
    const weird = await submitRequest({
      phone: '0555 20 20 04', deal: 'rent', space_type: 'нечто',
    });
    // Этаж в заявке — пожелание, а не номер: человек ищет жильё, а не
    // называет адрес. «Не важно» в базу не пишем: пусто и «не важно» —
    // одно и то же, а две записи одного значения однажды разойдутся.
    const floorWish = await submitRequest({
      phone: '0555 20 20 05', deal: 'rent', space_type: 'flat',
      floor_pref: 'not_first_last',
    });
    check('пожелание по этажу сохраняется',
      (await db.prepare('select floor_pref from requests where id = ?')
        .bind(floorWish).first<{ floor_pref: string | null }>())?.floor_pref
        === 'not_first_last');

    const floorAny = await submitRequest({
      phone: '0555 20 20 06', deal: 'rent', space_type: 'flat',
      floor_pref: 'any',
    });
    check('«не важно» в базу не пишется',
      (await db.prepare('select floor_pref from requests where id = ?')
        .bind(floorAny).first<{ floor_pref: string | null }>())?.floor_pref === null);

    const floorJunk = await submitRequest({
      phone: '0555 20 20 07', deal: 'rent', space_type: 'flat',
      floor_pref: 'тринадцатый',
    });
    check('чужое значение не роняет заявку и не сохраняется',
      (await db.prepare('select floor_pref from requests where id = ?')
        .bind(floorJunk).first<{ floor_pref: string | null }>())?.floor_pref === null);

    check('выдуманный тип не сохраняется',
      (await db.prepare('select space_type from requests where id = ?')
        .bind(weird).first<{ space_type: string | null }>())?.space_type === null);

    check('курса в пустой базе нет', (await usdRate()) === null);
    check('и витрина его тоже не выдумывает', (await catalogRate()) === null);

    // Курс записывается и читается витриной вместе с датой: без даты
    // пересчёт нечестен — человек вправе знать, насколько он свежий.
    await db.prepare(
      `insert into fx_rates (code, som_per_unit, as_of, fetched_at)
       values ('USD', 87.45, '2026-11-28', ?)`,
    ).bind(iso()).run();
    check('витрина отдаёт курс', (await catalogRate())?.som_per_unit === 87.45);
    check('и дату, на которую он объявлен',
      (await catalogRate())?.as_of === '2026-11-28');

    /* ПОРЯДОК ПО ЦЕНЕ НЕ СКЛАДЫВАЕТ ДОЛЛАРЫ С СОМАМИ. Ровно эта ошибка
       и была видна в списке: объект за 800 USD шёл «дороже» сомовых,
       потому что 800 больше двухсот тысяч как число. Курс здесь уже
       заведён выше — 87,45, — и сравнивать есть чем. */
    const вДолларах = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'Порядок, 800 долларов',
      price_minor: 800_00, currency: 'USD',
    });
    const вСомах = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'Порядок, 200 823 сома',
      price_minor: 200_823_00, currency: 'KGS',
    });
    const этаПара = new Set([вДолларах.id, вСомах.id]);
    const поЦене = async (dir: 'asc' | 'desc') =>
      (await objectList({ sort: 'price', dir, perPage: 200 })).rows
        .find((o) => этаПара.has(o.id))?.id;

    check('вниз первым идёт сомовый: 200 823 сома дороже 800 долларов',
      (await поЦене('desc')) === вСомах.id);
    check('а вверх — долларовый', (await поЦене('asc')) === вДолларах.id);

    // Нацбанк недоступен — прежний курс остаётся. Это главное свойство:
    // сайт показывает вчерашний курс с его датой, а не ноль и не падение.
    // Недоступность Нацбанка здесь ПОДСТАВЛЕНА, а не взята из того, что
    // в прогоне нет сети. Пока сети не было, проверка проходила сама
    // собой — и однажды контейнер до nbkr.kg дозвонился: настоящий курс
    // переписал подставленный, и набор упал на ровном месте. Проверка,
    // которая держится на недоступности чужого сайта, проверяет не код, а
    // погоду.
    const online = globalThis.fetch;
    globalThis.fetch = (async () => { throw new Error('Нацбанк недоступен'); }) as typeof fetch;
    const kept = await refreshRates();
    globalThis.fetch = online;

    check('недоступный Нацбанк ничего не записывает', kept === 0);
    check('неудачное подтягивание не трогает прежний курс',
      (await usdRate())?.som_per_unit === 87.45, `записано ${kept}`);

    // -----------------------------------------------------------------
    // Отбор и порядок по цене считают в выбранной валюте
    // -----------------------------------------------------------------
    // Два объекта: дешёвый в долларах и дорогой в сомах. Как ЧИСЛА они
    // идут в обратном порядке — 2 000 меньше 80 000, — и именно на этом
    // ломался фильтр, пока он сравнивал сырые числа.
    await loginAs(db, anna);
    const inUsd = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'Долларовая 1',
      price_minor: 2_000_00, currency: 'USD',
    });
    const inSom = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'Сомовая 1',
      price_minor: 80_000_00, currency: 'KGS',
    });
    for (const id of [inUsd.id, inSom.id]) {
      await createMandate({ object_id: id, kind: 'non_exclusive' });
      await publishObject(id);
    }

    const RATE = 87.45;  // 2 000 $ = 174 900 сом, то есть дороже 80 000 сом

    // Сверяем по идентификаторам, а не по адресам: наружу каталог адресов
    // больше не отдаёт — там ориентир, и у этих объектов он один и тот же.
    const cheapFirst = (await catalogPage({
      deal: 'sale', sort: 'cheap', money: 'KGS', rate: RATE, pageSize: 60,
    })).items.map((i) => i.id);
    check('сомовый объект дешевле долларового, и порядок это знает',
      cheapFirst.indexOf(inSom.id) < cheapFirst.indexOf(inUsd.id),
      cheapFirst.join(' | '));

    // А без курса порядок прежний, по сырым числам: 2 000 < 80 000.
    const noRate = (await catalogPage({
      deal: 'sale', sort: 'cheap', pageSize: 60,
    })).items.map((i) => i.id);
    check('без курса сравниваются сырые числа, как было',
      noRate.indexOf(inUsd.id) < noRate.indexOf(inSom.id),
      noRate.join(' | '));

    // Отбор: «до 100 000 сомов» должен взять сомовый и отбросить
    // долларовый, который в сомах стоит 174 900.
    const upTo = (await catalogPage({
      deal: 'sale', priceMax: 100_000, money: 'KGS', rate: RATE, pageSize: 60,
    })).items.map((i) => i.id);
    check('«до 100 000 сомов» берёт сомовый объект', upTo.includes(inSom.id));
    check('и отбрасывает долларовый — он в сомах дороже',
      !upTo.includes(inUsd.id), upTo.join(' | '));

    // «До 3 000 долларов» — наоборот: долларовый проходит, сомовый
    // (915 долларов) тоже; а «до 500 долларов» не берёт ни одного.
    const upToUsd = (await catalogPage({
      deal: 'sale', priceMax: 3_000, money: 'USD', rate: RATE, pageSize: 60,
    })).items.map((i) => i.id);
    check('«до 3 000 долларов» берёт оба',
      upToUsd.includes(inUsd.id) && upToUsd.includes(inSom.id),
      upToUsd.join(' | '));

    const tiny = (await catalogPage({
      deal: 'sale', priceMax: 500, money: 'USD', rate: RATE, pageSize: 60,
    })).items.map((i) => i.id);
    check('«до 500 долларов» не берёт ни одного',
      !tiny.includes(inUsd.id) && !tiny.includes(inSom.id),
      tiny.join(' | '));

    // Прибираем: дальше считаются объекты, и два лишних собьют счётчики.
    for (const id of [inUsd.id, inSom.id]) {
      await db.prepare('delete from mandates where object_id = ?').bind(id).run();
      await db.prepare('delete from objects where id = ?').bind(id).run();
    }

    // -----------------------------------------------------------------
    // Выгрузка в CSV: файл не должен исполняться в Excel
    // -----------------------------------------------------------------
    // Значение, начинающееся с =, +, - или @, Excel и LibreOffice считают
    // формулой. Заметка агента «=HYPERLINK(...)» стала бы в файле ссылкой,
    // по которой кто-то щёлкнет. Защита была, проверки на неё — не было.
    for (const dangerous of ['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '\r=1']) {
      const csv = toCsv(['Заметка'], [[dangerous]]);
      check(`значение «${JSON.stringify(dangerous)}» обезврежено апострофом`,
        csv.includes(`'${dangerous}`) || csv.includes(`"'${dangerous}`),
        csv);
    }

    const plain = toCsv(['Имя'], [['Орозов Нурлан']]);
    check('обычное значение апострофом не портится',
      plain.includes('Орозов Нурлан') && !plain.includes("'Орозов"), plain);

    // Метка порядка байтов и переводы строк: без них Excel в русской
    // локали открывает файл кракозябрами и одной колонкой.
    const shaped = toCsv(['А', 'Б'], [['1', '2']]);
    check('файл начинается с метки порядка байтов', shaped.charCodeAt(0) === 0xfeff);
    check('строки разделены CRLF', shaped.includes('\r\n'));
    check('колонки разделены точкой с запятой', shaped.includes('А;Б'));

    // Кавычки и разделители внутри значения.
    const tricky = toCsv(['Заметка'], [['он сказал "да"; потом ушёл']]);
    check('кавычки удваиваются и значение берётся в кавычки',
      tricky.includes('"он сказал ""да""; потом ушёл"'), tricky);

    const breaks = toCsv(['Заметка'], [['первая\nвторая']]);
    check('перенос строки внутри значения не разрывает строку файла',
      breaks.includes('"первая\nвторая"'), breaks);

    // Строго: пустая строка целиком, а не «где-то есть переводы строк».
    const empties = toCsv(['А', 'Б'], [[null, undefined]]);
    check('пустые значения дают пустые ячейки, а не «null»',
      empties === '\ufeffА;Б\r\n;\r\n', JSON.stringify(empties));

    // И сама выгрузка: она обязана видеть ровно то же, что список.
    await loginAs(db, anna);
    const exported = await (await exportContacts(
      new Request('https://liberterra.kg/cabinet/contacts/export'),
    )).text();
    check('в выгрузке есть свой контакт', exported.includes('Пётр Петров'));
    check('а чужого в выгрузке нет', !exported.includes('Клиент Бориса'));

    // База переросла прежний предел в 5000: файл обязан быть полным.
    await db.prepare(
      `with recursive n(i) as (select 1 union all select i + 1 from n where i < 5200)
       insert into contacts (id, kind, name, search_text, owner_agent_id, created_at, updated_at)
       select 'bulk-' || i, 'person', 'Массовый ' || i, 'массовый ' || i, ?,
              '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z' from n`,
    ).bind(anna).run();
    const bulk = await (await exportContacts(
      new Request('https://liberterra.kg/cabinet/contacts/export?q=массовый'),
    )).text();
    await db.prepare(`delete from contacts where id like 'bulk-%'`).run();
    check('в файл попадает больше пяти тысяч строк',
      bulk.split('Массовый ').length - 1 === 5200, String(bulk.split('Массовый ').length - 1));
    const year = { 'cache-control': 'public, max-age=31536000, immutable' };
    check('файл сборки хранится год, а его отсутствие браузер не запоминает',
      assetReply(new Response('css', { headers: year })).headers.get('cache-control') === year['cache-control']
        && assetReply(new Response(null, { status: 404, headers: year })).headers.get('cache-control') === 'no-store');
    check('список длиннее предела — отказ словами, а не обрезанный файл',
      tooLong({ rows: [1], total: 1 }) === null
        && tooLong({ rows: [1], total: 2 })?.status === 400);

    resetCookies();
    const refused = await exportContacts(
      new Request('https://liberterra.kg/cabinet/contacts/export'),
    );
    check('без входа выгрузка отказывает, а не падает пятисотой',
      refused.status === 403, `статус ${refused.status}`);

    // Следующий блок рассчитывает на вход Бориса — возвращаем как было.
    await loginAs(db, boris);

    // -----------------------------------------------------------------
    // Передача записи вместе с доступом к телефону
    // -----------------------------------------------------------------
    check('до передачи чужой телефон не виден',
      (await contactPhones(hers.id)).length === 0);

    await loginAs(db, anna);
    await transferContact(hers.id, boris);
    check('после передачи прежний владелец телефон не видит',
      (await contactPhones(hers.id)).length === 0);

    await loginAs(db, boris);
    check('после передачи новый владелец телефон видит',
      (await contactPhones(hers.id)).length === 1);

    // -----------------------------------------------------------------
    // Ещё контакты в заявке
    // -----------------------------------------------------------------
    {
      await loginAs(db, anna);
      const boss = await createContact({ name: 'Директор Кореи', phone: '0701 10 10 10', company: 'КОИКА' });
      const reqId = crypto.randomUUID();
      const seedReq = (id: string, contact: string, agent: string) => db.prepare(
        `insert into requirements (id, contact_id, deal_type, agent_id, status, created_at, updated_at)
         values (?, ?, 'rent', ?, 'new', ?, ?)`,
      ).bind(id, contact, agent, iso(), iso()).run();
      await seedReq(reqId, boss.id, anna);

      const acc = await addRequirementContact(reqId, { name: 'Бухгалтер Ли', phone: '0701 20 20 20', role: 'бухгалтер' });
      const list = await requirementPeople(reqId);
      check('контакт добавлен в заявку с должностью и телефоном',
        acc.created && list.length === 1 && list[0].name === 'Бухгалтер Ли'
        && list[0].role === 'бухгалтер' && list[0].phone === '+996701202020', JSON.stringify(list));
      check('компания взята у клиента', (await getContact(acc.contact_id))?.company === 'КОИКА');
      const twice = await addRequirementContact(reqId, { name: 'x', phone: '+996701202020' });
      check('тот же номер второй записи не заводит и должность не стирает',
        !twice.created && (await requirementPeople(reqId))[0].role === 'бухгалтер'
        && (await requirementPeople(reqId)).length === 1);
      await throws('сам клиент вторым контактом не становится',
        () => addRequirementContact(reqId, { name: '', phone: '0701 10 10 10' }), Conflict);
      await throws('без имени и номера не добавить', () => addRequirementContact(reqId, { name: ' ' }), Invalid);
      await throws('обрывок номера не принимается',
        () => addRequirementContact(reqId, { name: 'Кто-то', phone: '0701' }), Invalid);
      check('заявка видна с карточки бухгалтера',
        (await requirementList({ contactId: acc.contact_id })).rows.some((r) => r.id === reqId));
      check('и находится по его номеру',
        (await requirementList({ q: '701202020' })).rows.some((r) => r.id === reqId));

      await loginAs(db, boris);
      const seen = await requirementPeople(reqId);
      check('чужому агенту контакт закрыт целиком',
        seen.length === 1 && seen[0].contact_id === null && seen[0].name === null
        && seen[0].phone === null && seen[0].owner_name !== null, JSON.stringify(seen));
      check('и по номеру заявку он не находит',
        !(await requirementList({ q: '701202020' })).rows.some((r) => r.id === reqId));
      await throws('чужую заявку не дополнить', () => addRequirementContact(reqId, { name: 'Чужой' }), Forbidden);
      await throws('и из чужой не убрать', () => removeRequirementContact(reqId, acc.contact_id), Forbidden);
      const reqB = crypto.randomUUID();
      const bc = await createContact({ name: 'Клиент Бориса Б', phone: '0701 30 30 30' });
      await seedReq(reqB, bc.id, boris);
      await throws('закрытый контакт коллеги к своей заявке не привязать',
        () => addRequirementContact(reqB, { name: '', phone: '0701 20 20 20' }), Conflict);

      const chief2 = await seedAgent(db, 'Админ контактов');
      await db.prepare("update agents set role = 'admin' where id = ?").bind(chief2).run();
      await loginAs(db, chief2);
      const byAdmin = await addRequirementContact(reqId, { name: 'Завхоз Пак', phone: '0701 40 40 40' });
      await loginAs(db, anna);
      check('добавленный админом виден агенту заявки',
        (await requirementPeople(reqId)).some((m) => m.phone === '+996701404040'));

      // Объединение: участие переезжает, а не пропадает.
      const dup = await createContact({ name: 'Ли', phone: '0701 50 50 50' });
      await mergeContacts(dup.id, acc.contact_id);
      check('объединение не теряет участие в заявке',
        (await requirementPeople(reqId)).some((m) => m.contact_id === dup.id && m.role === 'бухгалтер'));

      // Передача: бухгалтер едет с заявкой, а тот, у кого своя заявка, — нет.
      await seedReq(crypto.randomUUID(), byAdmin.contact_id, anna);
      const moved = await transferContact(boss.id, boris);
      check('вместе с клиентом переехал один человек', moved.people === 1, JSON.stringify(moved));
      await loginAs(db, boris);
      const after = await requirementPeople(reqId);
      check('новый агент видит бухгалтера, а завхоз со своей заявкой остался у прежнего',
        after.find((m) => m.role === 'бухгалтер')?.phone != null
        && after.filter((m) => m.contact_id === null).length === 1, JSON.stringify(after));
      await removeRequirementContact(reqId, dup.id);
      check('убран из заявки, а контакт остался',
        (await requirementPeople(reqId)).length === 1 && (await getContact(dup.id)) !== null);

      await db.prepare('delete from requirements where contact_id in (?, ?, ?)').bind(boss.id, bc.id, byAdmin.contact_id).run();
      const orphans = await db.prepare('select count(*) as n from requirement_contacts').first<{ n: number }>();
      check('с заявкой уходят и связи', orphans?.n === 0);
      await db.prepare('delete from contacts where id in (?, ?, ?, ?)').bind(boss.id, bc.id, byAdmin.contact_id, dup.id).run();
      await db.prepare("update agents set status = 'blocked', role = 'agent' where id = ?").bind(chief2).run();
      await loginAs(db, boris);
    }

    // -----------------------------------------------------------------
    // Доли собственности: сумма не выходит за единицу
    // -----------------------------------------------------------------
    await loginAs(db, anna);
    const shared = await createObject({
      kind: 'house', deal_type: 'sale', address: 'Ала-Тоо 7', price_minor: 10_000_000,
    });
    const second = await createContact({ name: 'Второй собственник', phone: '0555 99 88 77' });
    await setObjectOwnership(shared.id, ivan.id, 'owner', 0.6);
    await throws('сумма долей за единицу не выходит',
      () => setObjectOwnership(shared.id, second.id, 'co_owner', 0.6), Conflict);
    await setObjectOwnership(shared.id, second.id, 'co_owner', 0.4);
    check('сумма ровно в единицу принимается', true);

    await removeObjectOwnership(shared.id, ivan.id, 'owner');
    const left = await db.prepare(
      'select count(*) as n from object_ownerships where object_id = ?',
    ).bind(shared.id).first<{ n: number }>();
    check('связь собственности снимается, когда сделки нет', (left?.n ?? 0) === 1,
      `осталось связей: ${left?.n}`);

    // -----------------------------------------------------------------
    // Инварианты 2 и 3: сделка только из подбора, комиссия не захватывается
    // -----------------------------------------------------------------
    await loginAs(db, anna);
    const forSale = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'Токтогула 15',
      price_minor: 40_000_000, owner_name: 'Хозяин', owner_phone: '0700 55 44 33',
    });
    const saleMandate = await createMandate({ object_id: forSale.id, kind: 'exclusive' });
    await publishObject(forSale.id);

    // Потребность ведёт Борис: по инварианту 3 доля closing достаётся ему,
    // кто бы подбор ни создал.
    await loginAs(db, boris);
    const need = await createRequirement({
      deal_type: 'sale', client_name: 'Покупатель', client_phone: '0701 10 10 10',
      budget_max_minor: 45_000_000,
    });

    await loginAs(db, anna);
    const match = await createMatch(forSale.id, need.id);
    check('подбор в карточке объекта знает валюту бюджета',
      (await objectMatches(forSale.id)).find((m) => m.match_id === match.id)?.budget_currency
        === (await requirementCard(need.id))?.budget_currency);
    check('инв.3: closing-агент берётся из потребности, а не из того, кто нажал',
      match.closing_agent_id === boris,
      `вышло ${match.closing_agent_id === anna ? 'Анна' : match.closing_agent_id}`);

    await throws('инв.2: «в сделке» руками не ставится',
      () => setMatchStatus(match.id, 'in_deal'), Conflict);

    const deal = await createDealFromMatch(match.id);
    check('инв.2: сделка заводится из подбора', deal.match_id === match.id);
    check('инв.2: объект и потребность взяты из подбора',
      deal.object_id === forSale.id && deal.requirement_id === need.id);
    check('инв.3: listing-агент взят из мандата',
      deal.listing_agent_id === saleMandate.listing_agent_id);
    check('инв.3: closing-агент взят из подбора',
      deal.closing_agent_id === boris);

    const matchNow = await db.prepare('select status from matches where id = ?')
      .bind(match.id).first<{ status: string }>();
    check('инв.2: подбор перешёл в сделку', matchNow?.status === 'in_deal');

    // До закрытия суммы индикативны и в базе не лежат.
    const before = await indicativeCommission(deal.id);
    const storedBefore = await getDeal(deal.id);
    check('инв.3: до закрытия комиссия не зафиксирована',
      storedBefore?.commission_total_minor === null);
    check('инв.3: до закрытия комиссия считается от цены объекта',
      before.total === 800_000, `вышло ${before.total}`);

    await setDealStatus(deal.id, 'documents');

    // Посторонний закрыть сделку не может.
    const vera = await seedAgent(db, 'vera');
    await loginAs(db, vera);
    await throws('закрыть сделку может только её сторона',
      () => closeDeal(deal.id, 38_000_000), Forbidden);

    await loginAs(db, anna);
    const closed = await closeDeal(deal.id, 38_000_001);
    check('инв.3: комиссия считается от финальной цены',
      closed.commission_total_minor === 760_000, `вышло ${closed.commission_total_minor}`);
    check('инв.3: доли складываются ровно в итог',
      (closed.listing_share_minor ?? 0) + (closed.closing_share_minor ?? 0)
        === closed.commission_total_minor);

    const mandateAfter = await db.prepare('select status from mandates where id = ?')
      .bind(saleMandate.id).first<{ status: string }>();
    const needAfter = await db.prepare('select status from requirements where id = ?')
      .bind(need.id).first<{ status: string }>();
    check('инв.2: закрытие закрывает мандат',
      mandateAfter?.status === 'closed_by_deal', `статус ${mandateAfter?.status}`);
    check('инв.2: закрытие закрывает потребность',
      needAfter?.status === 'closed', `статус ${needAfter?.status}`);

    await throws('закрытую сделку второй раз не закрыть',
      () => closeDeal(deal.id, 1), Conflict);

    // Срыв: мандат и потребность НЕ закрываются, работа продолжается.
    const obj2 = await createObject({
      kind: 'flat', deal_type: 'rent', address: 'Жибек Жолу 3', price_minor: 3_000_000,
    });
    await createMandate({ object_id: obj2.id, kind: 'non_exclusive' });
    const need2 = await createRequirement({ deal_type: 'rent', client_name: 'Арендатор' });
    const match2 = await createMatch(obj2.id, need2.id);
    const deal2 = await createDealFromMatch(match2.id);
    const failed = await failDeal(deal2.id, 'клиент передумал');
    const need2After = await db.prepare('select status from requirements where id = ?')
      .bind(need2.id).first<{ status: string }>();

    check('срыв не закрывает потребность', need2After?.status === 'qualified',
      `статус ${need2After?.status}`);
    check('срыв требует причины', failed.failure_reason === 'клиент передумал');

    // -----------------------------------------------------------------
    // КП: подборы в одну ссылку, ответ клиента возвращается в подбор
    // -----------------------------------------------------------------
    {
      const kpObject = await createObject({
        kind: 'flat', deal_type: 'rent', address: 'Токтогула 100',
        landmark: 'Токтогула / Исанова', price_minor: 4_000_000,
      });
      await createMandate({ object_id: kpObject.id, kind: 'non_exclusive' });
      await publishObject(kpObject.id);
      const kpNeed = await createRequirement({
        deal_type: 'rent', client_name: 'Клиент КП', client_phone: '0700 55 55 55',
      });
      const kpMatch = await createMatch(kpObject.id, kpNeed.id);

      const offer = await createOffer(kpNeed.id, 'Посмотрите, пожалуйста');
      check('КП собирается из подборов заявки', offer.requirement_id === kpNeed.id);
      check('токен длинный и не угадывается', offer.token.length >= 32);

      const view = await offerByToken(offer.token);
      check('КП открывается по токену без входа', view?.items.length === 1);
      check('и показывает ОРИЕНТИР, а не адрес',
        view?.items[0].object.address === 'Токтогула / Исанова',
        String(view?.items[0].object.address));
      check('чужой токен ничего не открывает',
        (await offerByToken('а'.repeat(40))) === null);

      // Ответ клиента идёт БЕЗ сессии — у него её и нет.
      await reactToOffer(offer.token, view!.items[0].item_id, 'liked');
      const liked = await db.prepare('select status from matches where id = ?')
        .bind(kpMatch.id).first<{ status: string }>();
      check('«нравится» возвращается в подбор статусом',
        liked?.status === 'interested', `статус ${liked?.status}`);

      await reactToOffer(offer.token, view!.items[0].item_id, 'rejected');
      const no = await db.prepare(
        'select status, rejection_reason from matches where id = ?',
      ).bind(kpMatch.id).first<{ status: string; rejection_reason: string | null }>();
      check('«не подходит» тоже, и с причиной',
        no?.status === 'rejected' && (no?.rejection_reason ?? '').includes('КП'),
        `${no?.status} / ${no?.rejection_reason}`);

      await throws('по чужому токену ответ не принимается',
        () => reactToOffer('б'.repeat(40), view!.items[0].item_id, 'liked'), NotFound);

      await markOfferOpened(offer.token);
      const opened = (await offersOf(kpNeed.id))[0];
      check('открытие КП отмечается', opened.opened_count >= 1 && opened.opened_at !== null);
      check('и ответы клиента видны агенту сводкой', opened.rejected === 1);

      // Отклонённый подбор во второе КП не попадает: клиент его уже отверг.
      await throws('нечего показать — КП не собирается',
        () => createOffer(kpNeed.id), Invalid);

      /* ОТБОР ГАЛОЧКАМИ: КП собирается из отмеченного, а не из всех
         подборов заявки. Старые подборы у заявки есть почти всегда, и
         молча доложить их в свежее КП значило бы отправить клиенту то,
         чего агент не выбирал. */
      const kpSecond = await createObject({
        kind: 'flat', deal_type: 'rent', address: 'Байтик Баатыра 5',
        price_minor: 3_000_000,
      });
      await createMandate({ object_id: kpSecond.id, kind: 'non_exclusive' });
      await publishObject(kpSecond.id);
      const kpThird = await createObject({
        kind: 'flat', deal_type: 'rent', address: 'Жибек Жолу 7',
        price_minor: 3_500_000,
      });
      await createMandate({ object_id: kpThird.id, kind: 'non_exclusive' });
      await publishObject(kpThird.id);
      await createMatch(kpSecond.id, kpNeed.id);
      await createMatch(kpThird.id, kpNeed.id);

      const picked = await createOffer(kpNeed.id, null, [kpSecond.id]);
      const pickedView = await offerByToken(picked.token);
      check('в КП уехал только отмеченный объект',
        pickedView?.items.length === 1, `объектов ${pickedView?.items.length}`);

      // Черновик в КП не уходит, и молча из отмеченного не пропадает.
      const kpDraft = await createObject({
        kind: 'flat', deal_type: 'rent', address: 'Черновиковая 1',
        price_minor: 2_000_000,
      });
      await throws('отмеченный черновик не собирается в КП молча',
        () => createOffer(kpNeed.id, null, [kpThird.id, kpDraft.id]), Invalid);
    }

    // -----------------------------------------------------------------
    // Напоминания: очередь идемпотентна
    // -----------------------------------------------------------------
    const soon = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const task = await createActivity({
      kind: 'task', entity_type: 'object', entity_id: forSale.id,
      body: 'позвонить собственнику', due_at: soon,
    });

    const firstRun = await enqueueDueReminders();
    const secondRun = await enqueueDueReminders();
    const queued = await db.prepare(
      'select count(*) as n from notifications where activity_id = ?',
    ).bind(task.id).first<{ n: number }>();

    check('напоминание ставится в очередь', firstRun >= 1, `поставлено ${firstRun}`);
    check('повторный прогон расписания не плодит дублей',
      (queued?.n ?? 0) === 1, `записей по задаче: ${queued?.n}`);
    check('второй прогон не добавил ничего', secondRun === 0, `добавлено ${secondRun}`);

    /* УТРЕННЯЯ СВОДКА: каждому агенту свои дела, одним сообщением.
       Пять задач раньше означали пять сообщений подряд, а пять подряд
       читаются как одно и не читаются вовсе. */
    {
      const sv = await seedAgent(db, 'Сводкина');
      await db.prepare('update agents set telegram_id = 777111 where id = ?')
        .bind(sv).run();
      /* Время задаётся, а не берётся из часов. Сводка собирает дела до
         конца бишкекского дня, и «через два часа», запущенное вечером,
         уезжало на завтра: проверка падала в зависимости от того, в
         котором часу её позвали. Полдень — середина дня, и оба дела
         ложатся по разные стороны от него в один день. */
      const noon = new Date(`${bishkekDay(new Date())}T12:00:00+06:00`);
      const soon = new Date(noon.getTime() + 2 * 3600 * 1000).toISOString();
      const late = new Date(noon.getTime() - 2 * 3600 * 1000).toISOString();
      await db.prepare(
        `insert into activities (id, kind, entity_type, entity_id, agent_id, body,
                                 due_at, done, is_shared, created_at, updated_at)
         values (?, 'task', 'object', ?, ?, ?, ?, 0, 1, ?, ?)`,
      ).bind(crypto.randomUUID(), forSale.id, sv, 'позвонить собственнику',
        soon, iso(), iso()).run();
      await db.prepare(
        `insert into activities (id, kind, entity_type, entity_id, agent_id, body,
                                 due_at, done, is_shared, created_at, updated_at)
         values (?, 'task', 'object', ?, ?, ?, ?, 0, 1, ?, ?)`,
      ).bind(crypto.randomUUID(), forSale.id, sv, 'снять замеры',
        late, iso(), iso()).run();

      const digests = await dailyDigests(noon);
      const mine = digests.find((d) => d.agent_id === sv);
      check('сводка собирается одна на агента', Boolean(mine));
      check('и в ней оба дела',
        (mine?.body ?? '').includes('позвонить собственнику')
        && (mine?.body ?? '').includes('снять замеры'), mine?.body);
      check('просроченное выделено отдельно',
        (mine?.body ?? '').includes('Просрочено (1)'), mine?.body);
      check('и есть ссылка на карточку',
        (mine?.body ?? '').includes('/cabinet/objects/'), mine?.body);

      // Второй раз за день сводку не шлют: расписание может сработать
      // дважды, а список своих дел дважды подряд — это шум.
      await markDigestSent([sv]);
      check('повторная сводка за тот же день не собирается',
        !(await dailyDigests(noon)).some((d) => d.agent_id === sv));

      // Агенту без бота отправлять некуда, и собирать нечего.
      const noBot = await seedAgent(db, 'Безбота');
      await db.prepare(
        `insert into activities (id, kind, entity_type, entity_id, agent_id, body,
                                 due_at, done, is_shared, created_at, updated_at)
         values (?, 'task', 'object', ?, ?, ?, ?, 0, 1, ?, ?)`,
      ).bind(crypto.randomUUID(), forSale.id, noBot, 'без бота', soon, iso(), iso()).run();
      check('агенту без Telegram сводка не собирается',
        !(await dailyDigests(noon)).some((d) => d.agent_id === noBot));

      /* НЕРАЗОБРАННЫЕ ЗВОНКИ в той же сводке. У звонка нет срока, и в
         просроченном он не всплывёт, сколько бы ни ждал. */
      const kl = await seedAgent(db, 'Звонкова');
      await db.prepare('update agents set telegram_id = 777222 where id = ?').bind(kl).run();
      const ring = (agent: string, digits: string, opts: {
        direction?: string; answered?: number; ago?: number; handled?: boolean;
      } = {}) => {
        const when = new Date(noon.getTime() - (opts.ago ?? 1) * 86_400_000).toISOString();
        return db.prepare(
          `insert into calls (id, external_id, direction, client_phone, client_phone_normalized,
                              agent_id, answered, started_at, created_at, updated_at, handled_at)
           values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(crypto.randomUUID(), crypto.randomUUID(), opts.direction ?? 'in',
          // В базе номер лежит без кода страны — как его пишет normalizePhone.
          `+${digits}`, digits.slice(3), agent, opts.answered ?? 0, when, when, when,
          opts.handled ? when : null).run();
      };
      const digestOf = async (id: string) =>
        (await dailyDigests(noon)).find((d) => d.agent_id === id)?.body ?? '';

      check('нет ни звонков, ни дел — нет и сводки', (await digestOf(kl)) === '');

      await ring(kl, '996770000001', { ago: 3 });
      await ring(kl, '996770000001', { ago: 2 });
      await ring(kl, '996770000002', { answered: 1 });
      await ring(kl, '996770000003', { handled: true });
      await ring(sv, '996770000004');
      const known = await createContact({ name: 'Знакомый', phone: '+996770000005', roles: ['client'] });
      await ring(kl, '996770000005');

      const calls = await digestOf(kl);
      check('звонки приходят и тому, у кого дел нет', calls.includes('Неразобранные звонки (2)'), calls);
      check('два звонка с одного номера — одна строка',
        calls.split('+996 770 00 00 01').length === 2 && calls.includes('2 звонка'), calls);
      check('пропущенный назван пропущенным, и давность видна',
        calls.includes('без ответа: 1') && calls.includes('ждёт 3 дня'), calls);
      check('не дозвонившийся стоит выше того, с кем говорили',
        calls.indexOf('00 00 01') < calls.indexOf('00 00 02'), calls);
      check('разобранный, чужой и знакомый номер в сводку не идут',
        !/00 0[345]/.test(calls), `${known.id} ${calls}`);
      check('и есть ссылка на разбор', calls.includes('/cabinet/funnels?f=calls'), calls);

      /* ДЛИНА. Telegram отказывает сообщению длиннее 4096 знаков целиком:
         агент со 170 просроченными не получил ни одной сводки. */
      for (let i = 0; i < 60; i++) await ring(kl, `99677100${1000 + i}`);
      for (let i = 0; i < 180; i++) {
        await db.prepare(
          `insert into activities (id, kind, entity_type, entity_id, agent_id, body,
                                   due_at, done, is_shared, created_at, updated_at)
           values (?, 'task', 'object', ?, ?, ?, ?, 0, 1, ?, ?)`,
        ).bind(crypto.randomUUID(), forSale.id, kl, `дело ${i} ${'очень длинный текст '.repeat(30)}`,
          i < 160 ? late : soon, iso(), iso()).run();
      }
      const long = await digestOf(kl);
      check('длинная сводка помещается в сообщение Telegram',
        // Сверяем с настоящим пределом Telegram: к урезанному тексту ещё
        // приписываются ссылка и просьба отметиться, и запас в сто знаков
        // то сходился, то нет — смотря по дате.
        long.length > DIGEST_MAX / 2 && long.length <= 4096, String(long.length));
      check('и честно называет полные числа',
        long.includes('Неразобранные звонки (62)') && long.includes('…и ещё 57')
        && long.includes('Сегодня (20)'), long);

      /* ПРОЧИТАЛ ЛИ. Галочек Telegram боту не показывает — отмечает агент. */
      const today = bishkekDay();
      const rowOf = async (name: string) =>
        (await teamDigest(today)).split('\n').find((l) => l.startsWith(name)) ?? '';

      await markDigestFailed([{ agent_id: kl, error: 'Telegram ответил 400' }]);
      check('недоставленная сводка видна администратору', (await rowOf('Звонкова')).includes('не дошла'),
        await teamDigest(today));
      check('и повторный прогон её не считает отправленной',
        (await dailyDigests(noon)).some((d) => d.agent_id === kl));
      await markDigestSent([kl]);
      check('доставлена, но не отмечена', (await rowOf('Звонкова')).includes('ещё не отметил'));
      check('чужой Telegram отметку не ставит', (await markDigestRead(999999, today)) === null);
      const read = await markDigestRead(777222, today);
      const again = await markDigestRead(777222, today);
      check('первое нажатие отмечает, второе время не сдвигает',
        read?.first === true && again?.first === false && again.at === read.at);
      check('администратор видит, что прочитано', (await rowOf('Звонкова')).includes('прочитал в'));
      // Строка разная до и после срока её задачи: сначала дел нет, потом
      // просрочено. Сказано должно быть в обеих.
      check('без Telegram — так и сказано',
        (await teamDigest(today)).split('\n')
          .some((l) => l.includes('Безбота') && l.includes('Telegram не привязан')),
        await teamDigest(today));

      await db.prepare(
        `update calls set handled_at = ?, handled_by = ?, handled_as = 'skip'
          where client_phone_normalized = '770000001'`,
      ).bind(iso(), kl).run();
      const team = await teamDigest(today);
      check('разобранное сегодня посчитано', /Звонкова[^]*?сегодня: 1 звонок/.test(team), team);
      check('номеров клиентов в сводке по команде нет', !/77000|\+996/.test(team), team);
      const klDay = (await teamDay(today)).people.find((p) => p.id === kl);
      check('дашборд и бот берут одни числа',
        klDay?.callsToday === 1 && klDay.state.text.startsWith('прочитал')
        && team.includes(`ждёт: ${klDay.calls} `), JSON.stringify(klDay));

      // Нажал раньше, чем дошла отметка об отправке, — прочтение не теряется.
      await db.prepare('delete from digest_sent where agent_id = ?').bind(kl).run();
      await markDigestRead(777222, today);
      await markDigestSent([kl]);
      check('быстрое нажатие не теряется', (await rowOf('Звонкова')).includes('прочитал в'));

      /* НАПОМНИТЬ ПОЗЖЕ. */
      await db.prepare('delete from digest_sent where agent_id = ?').bind(kl).run();
      await markDigestSent([kl]);
      const inHour = new Date(Date.now() + 3600_000).toISOString();
      check('чужой Telegram ничего не откладывает',
        (await remindDigestAt(999999, today, inHour)) === false);
      check('агент отложил', (await remindDigestAt(777222, today, inHour)) === true);
      check('и администратор это видит', (await rowOf('Звонкова')).includes('отложил до'),
        await rowOf('Звонкова'));
      check('раньше срока не напоминаем', (await takeDueReminders()).length === 0);
      const later = new Date(Date.now() + 2 * 3600_000).toISOString();
      const due = await takeDueReminders(later);
      check('в срок — напоминаем ему одному',
        due.length === 1 && due[0].agent_id === kl && Number(due[0].telegram_id) === 777222,
        JSON.stringify(due));
      check('и ровно один раз', (await takeDueReminders(later)).length === 0);
      const repeat = await dailyDigests(noon, kl);
      check('напоминание собирается, хотя утренняя сводка уже ушла',
        repeat.length === 1 && repeat[0].agent_id === kl && repeat[0].body.includes('Напоминаю'));
      check('после напоминания отметки всё ещё нет',
        (await rowOf('Звонкова')).includes('напомнили в'), await rowOf('Звонкова'));
      await remindDigestAt(777222, today, inHour);
      await markDigestRead(777222, today);
      check('прочитал, но напоминание осталось',
        (await digestMarks(777222, today))?.remind_at === inHour
        && (await rowOf('Звонкова')).includes('просил напомнить'), await rowOf('Звонкова'));

      const d = '2026-12-29';
      const nine = new Date('2026-12-29T09:10:00+06:00');
      const says = (t: string) => parseTime(t, d, nine);
      check('время понимается, как его пишут',
        ['14:30', '14.30', '14 30', '1430', 'в 14:30'].every((t) => says(t) === '2026-12-29T08:30:00.000Z')
        && says('9') === '2026-12-29T03:00:00.000Z'
        && says('в 15 часов') === '2026-12-29T09:00:00.000Z'
        && says('через 2 часа') === '2026-12-29T05:10:00.000Z'
        && says('через час') === '2026-12-29T04:10:00.000Z'
        && says('через 40 минут') === '2026-12-29T03:50:00.000Z'
        && says('через полчаса') === '2026-12-29T03:40:00.000Z');
      check('непонятное не угадывается',
        ['потом', '25:00', '14:75', 'завтра в 9', '', '+996700123456'].every((t) => says(t) === null));
      check('прошедшее время и чужой день отклоняются',
        timeProblem(says('9') as string, d, nine)?.includes('прошло') === true
        && timeProblem(says('через 20 часов') as string, d, nine)?.includes('только сегодня') === true
        && timeProblem(says('14:30') as string, d, new Date('2026-12-30T09:10:00+06:00'))?.includes('прошлый') === true
        && timeProblem(says('14:30') as string, d, nine) === null);
      check('вопрос узнаётся по ответу, и повторный тоже',
        askedDay(askTime(d)) === d && askedDay(`Не понял время.\n${askTime(d)}`) === d
        && askedDay('Во сколько встреча?') === null);
      const menu = laterButtons(d, nine);
      check('готовые времена — впереди и разбираются обратно',
        menu[0].map((b) => b.text).join() === '10:15,12:00,14:00,16:00'
        && menu.flat().every((b) => digestAction(b.data) !== null), JSON.stringify(menu));
      check('поздно вечером остаётся только своё время',
        laterButtons(d, new Date('2026-12-29T23:20:00+06:00')).length === 1);

      await keepTeamDigest(777222, today, 5);
      check('не администратору сводка по команде не обновляется',
        !(await teamDigestMessages(today)).some((m) => m.chat_id === 777222));
      await db.prepare('delete from team_digest').run();

      // Прибрать за собой: дальше прогон считает звонки и просроченное.
      await db.prepare("delete from calls where client_phone_normalized like '7700000%' or client_phone_normalized like '77100%'").run();
      await db.prepare('delete from activities where agent_id = ?').bind(kl).run();
    }

    /* КОМИССИЯ НА ЗАЯВКЕ. Сделка отдельной сущностью у агентства не
       прижилась — ноль заведённых при 274 закрытых заявках, — поэтому
       заработок записывают там, где работу закрывают. */
    {
      const feeNeed = await createRequirement({
        client_name: 'Комиссионный', deal_type: 'rent',
      });

      // По открытой заявке комиссии нет: это обещание, а не заработок,
      // и в отчёте за месяц их потом не различить.
      await throws('по открытой заявке комиссия не пишется',
        () => setRequirementFee(feeNeed.id, 300, 'USD'), Invalid);

      await setRequirementStage(feeNeed.id, 'closed');
      const closedNow = await getRequirement(feeNeed.id);
      check('закрытие проставляет дату закрытия',
        Boolean(closedNow?.closed_at), String(closedNow?.closed_at));

      const paid = await setRequirementFee(feeNeed.id, 300, 'USD');
      check('комиссия записалась в копейках',
        paid.fee_minor === 30000 && paid.fee_currency === 'USD',
        `${paid.fee_minor} ${paid.fee_currency}`);

      // Ноль — это «сделка была, не заработали», а не «не указано».
      const free = await setRequirementFee(feeNeed.id, 0, 'USD');
      check('ноль разрешён и это не пусто', free.fee_minor === 0);

      await throws('отрицательная комиссия не принимается',
        () => setRequirementFee(feeNeed.id, -5, 'USD'), Invalid);
      await throws('валюта только сомы или доллары',
        () => setRequirementFee(feeNeed.id, 10, 'EUR'), Invalid);

      /* Возврат в работу снимает и комиссию, и дату: иначе в сводке за
         месяц остался бы заработок за сделку, которой не случилось, и
         заметить это можно было бы только вручную. */
      await setRequirementFee(feeNeed.id, 300, 'USD');
      await setRequirementStage(feeNeed.id, 'showings');
      const back = await getRequirement(feeNeed.id);
      check('возврат в работу стирает комиссию',
        back?.fee_minor === null && back?.fee_currency === null);
      check('и дату закрытия', back?.closed_at === null);

      /* Ради чего всё: записанная комиссия должна попасть в заработок
         на дашборде. Пока её считали только из сделок, дашборд
         показывал ноль при работающем агентстве. */
      await setRequirementStage(feeNeed.id, 'closed');
      await setRequirementFee(feeNeed.id, 250, 'USD');
      const dash = await dashboard('team', 'month');
      check('комиссия с заявки попала в факт дашборда',
        dash.fee.fact >= 250, `факт ${dash.fee.fact}`);

      /* Круг звонков. В «Откуда приходят» считаются только входящие —
         запрос теперь отдаёт и исходящие, и без отбора они молча
         попали бы в источники обращений. */
      check('источник «звонки» совпадает со входящими на круге',
        dash.sources[2].n === dash.dial.totalIn,
        `источник ${dash.sources[2].n}, круг ${dash.dial.totalIn}`);
      /* Здесь спрашивает обычный агент. Команду он попросил, но видеть
         чужие звонки ему нельзя, даже когда своих нет. */
      check('агенту круг чужих звонков не показан',
        !dash.isAdmin && dash.mode === 'mine' && dash.dial.whose === 'mine',
        `режим ${dash.mode}, круг ${dash.dial.whose}`);

      /* Выработку по агентам отдельно не проверяем: она складывается
         из того же массива, что и факт, но видна только админу, а
         заводить второго админа ради проверки нельзя — на нём стоят
         правила «последнего админа не разжаловать». */
    }

    // Ссылка на карточку: напоминают тогда, когда времени нет, и искать
    // задачу в кабинете руками — ровно то время, которого нет.
    const remindBody = await db.prepare(
      'select body from notifications where activity_id = ?',
    ).bind(task.id).first<{ body: string }>();
    check('в напоминании есть ссылка на карточку',
      (remindBody?.body ?? '').includes('/cabinet/'), remindBody?.body);

    // Агент без Telegram получает запись «нечем доставить», а не тишину.
    const noChannel = await db.prepare(
      `select status from notifications where activity_id = ?`,
    ).bind(task.id).first<{ status: string }>();
    check('без привязанного Telegram статус «нечем доставить»',
      noChannel?.status === 'no_channel', `статус ${noChannel?.status}`);

    // Выполненная задача гасит своё напоминание.
    await db.prepare(`update notifications set status = 'pending' where activity_id = ?`)
      .bind(task.id).run();
    await setActivityDone(task.id, true);
    const cancelled = await db.prepare(
      'select status from notifications where activity_id = ?',
    ).bind(task.id).first<{ status: string }>();
    check('выполненная задача гасит напоминание',
      cancelled?.status === 'cancelled', `статус ${cancelled?.status}`);

    // Выдача на отправку не отдаёт одно и то же дважды.
    await db.prepare(`update notifications set status = 'pending', attempts = 0
                       where activity_id = ?`).bind(task.id).run();
    const batch1 = await claimNotifications();
    const batch2 = await claimNotifications();
    check('взятое на отправку второй раз не выдаётся',
      batch1.length === 1 && batch2.length === 0,
      `первая партия ${batch1.length}, вторая ${batch2.length}`);

    await markNotification(batch1[0].id, false, 'канал недоступен');
    const retried = await db.prepare(
      'select status, attempts from notifications where activity_id = ?',
    ).bind(task.id).first<{ status: string; attempts: number }>();
    check('неудача возвращает в очередь и считает попытку',
      retried?.status === 'pending' && retried?.attempts === 1,
      `статус ${retried?.status}, попыток ${retried?.attempts}`);

    // -----------------------------------------------------------------
    // Заявки с сайта: единственная запись от неизвестного
    // -----------------------------------------------------------------
    await loginAs(db, anna);
    const forLeads = await createObject({
      kind: 'flat', deal_type: 'rent', address: 'Манаса 40', price_minor: 2_500_000,
    });
    await createMandate({ object_id: forLeads.id, kind: 'non_exclusive' });
    await publishObject(forLeads.id);

    const draft = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'Черновик 1', price_minor: 1_000_000,
    });

    const leadId = await submitLead({
      object_id: forLeads.id, name: 'Азамат', phone: '0555 00 11 22',
      message: 'когда можно посмотреть?',
    });
    check('заявка принимается по опубликованному объекту', Boolean(leadId));

    await throws('по черновику заявка не принимается',
      () => submitLead({ object_id: draft.id, name: 'Х', phone: '0555 00 11 23' }),
      NotFound);
    await throws('по несуществующему объекту — тот же ответ, что по черновику',
      () => submitLead({ object_id: crypto.randomUUID(), name: 'Х', phone: '0555 00 11 24' }),
      NotFound);

    // Повтор той же пары за сутки отдаёт прежнюю заявку: человек нажал
    // дважды, агент не должен звонить дважды.
    const again2 = await submitLead({
      object_id: forLeads.id, name: 'Азамат', phone: '+996555001122',
    });
    check('повтор за сутки возвращает прежнюю заявку', again2 === leadId);

    // Приманка: отвечаем как при успехе, но в базу ничего не идёт.
    const leadsBefore = await db.prepare('select count(*) as n from leads').first<{ n: number }>();
    await submitLead({
      object_id: forLeads.id, name: 'Бот', phone: '0700 99 99 99', trap: 'я бот',
    });
    const leadsAfter = await db.prepare('select count(*) as n from leads').first<{ n: number }>();
    check('заполненная приманка не пишет в базу',
      leadsBefore?.n === leadsAfter?.n,
      `было ${leadsBefore?.n}, стало ${leadsAfter?.n}`);

    await throws('телефон не похож на номер — отказ',
      () => submitLead({ object_id: forLeads.id, name: 'Х', phone: '12' }), Invalid);
    await throws('пустое имя — отказ',
      () => submitLead({ object_id: forLeads.id, name: '  ', phone: '0555 77 88 99' }),
      Invalid);

    // По заявке заведена задача тому, кто ведёт объект.
    const leadRow = await db.prepare('select * from leads where id = ?')
      .bind(leadId).first<{ activity_id: string | null; status: string }>();
    check('по заявке заведена задача', leadRow?.activity_id !== null);

    const mine = await listLeads();
    check('агент видит заявки по своим объектам', mine.some((l) => l.id === leadId));

    await loginAs(db, vera);
    const hers2 = await listLeads();
    check('посторонний агент чужих заявок не видит',
      !hers2.some((l) => l.id === leadId));
    await throws('посторонний не ведёт чужую заявку',
      () => setLeadStatus(leadId, 'done'), Forbidden);

    await loginAs(db, anna);
    await setLeadStatus(leadId, 'done');
    const doneTask = await db.prepare('select done from activities where id = ?')
      .bind(leadRow?.activity_id ?? '').first<{ done: number }>();
    check('отработанная заявка закрывает свою задачу', doneTask?.done === 1);

    // -----------------------------------------------------------------
    // Агенты: повысить себя нельзя
    // -----------------------------------------------------------------
    const newcomer = await ensureAgentByEmail('novichok@example.kg', 'Новичок');
    check('новый агент рождается в ожидании', newcomer.status === 'pending');

    const again3 = await ensureAgentByEmail('novichok@example.kg');
    check('инв.6: повторный вход не плодит вторую запись', again3.id === newcomer.id);

    await throws('агент не может одобрить сам себя',
      () => approveAgent(newcomer.id), Forbidden);
    await throws('агент не может выдать себе админа',
      () => setAgentRole(anna, 'admin'), Forbidden);

    // Правка профиля трогает только имя и телефон. Проверяем не тем, что
    // честный вызов ничего лишнего не сломал, а тем, что НЕЧЕСТНЫЙ не
    // проходит: подсовываем роль и статус прямо в правку профиля — ровно
    // так эта дыра и выглядела на Postgres, где политика «правь свои
    // строки» означала «правь любую колонку своих строк».
    await updateProfile({
      full_name: 'Анна Петрова',
      phone: '0700 12 34 56',
      role: 'admin',
      status: 'approved',
      email: 'other@example.kg',
    } as unknown as { full_name: string });

    const annaRow = await getAgent(anna);
    check('правка профиля меняет имя', annaRow?.full_name === 'Анна Петрова');
    check('через правку профиля роль не выдаётся',
      annaRow?.role === 'agent', `роль стала ${annaRow?.role}`);
    check('через правку профиля статус не меняется',
      annaRow?.status === 'approved', `статус стал ${annaRow?.status}`);
    check('через правку профиля почта не подменяется',
      annaRow?.email === 'anna@example.kg', `почта стала ${annaRow?.email}`);

    // -----------------------------------------------------------------
    // Ожидающий одобрения правит свою карточку
    // -----------------------------------------------------------------
    // Это не послабление, а починка. Страница ожидания показывает форму
    // профиля и прямо зовёт заполнить её, не дожидаясь одобрения: админ
    // видит в списке заявок одну строку и по почте не поймёт, кто её
    // подал. Но форма звала requireAgent и потому не работала НИКОГДА —
    // ожидающий получал «Требуется одобренный агент».
    //
    // Нашлось живым входом с настоящей почты: ни один тест сюда не
    // заглядывал.
    await loginAs(db, newcomer.id);

    await updateProfile({ full_name: 'Пётр Новичков', phone: '0555 11 22 33' });
    const pendingRow = await getAgent(newcomer.id);
    check('ожидающий вписывает своё имя',
      pendingRow?.full_name === 'Пётр Новичков');
    check('ожидающий остаётся ожидающим',
      pendingRow?.status === 'pending', `статус стал ${pendingRow?.status}`);

    // Мессенджеры — со слов агента, и записываются ровно так, как
    // сказано: проверить номер в WhatsApp или Telegram нельзя.
    await updateProfile({ whatsapp: true, telegram_user: '@petr_novich' });
    const withMess = await getAgent(newcomer.id);
    check('WhatsApp отмечается', withMess?.whatsapp === 1);
    check('ник Telegram чистится от «@» и ссылки',
      withMess?.telegram_user === 'petr_novich');

    await updateProfile({ telegram_user: 'https://t.me/petr_novich' });
    check('адрес целиком тоже приводится к нику',
      (await getAgent(newcomer.id))?.telegram_user === 'petr_novich');

    await throws('ник с пробелом и кириллицей не проходит',
      () => updateProfile({ telegram_user: 'Пётр Новичков' }), Invalid);

    await updateProfile({ telegram_user: '' });
    check('пустой ник снимает кнопку Telegram',
      (await getAgent(newcomer.id))?.telegram_user === null);

    // Instagram разбирается так же: в поле вписывают ссылку целиком, ник
    // с собакой или адрес с хвостом — в базе должен лежать один ник.
    await updateProfile({ instagram: 'https://www.instagram.com/mirbek.kg/?hl=ru' });
    check('из ссылки на Instagram остаётся один ник',
      (await getAgent(newcomer.id))?.instagram === 'mirbek.kg');

    await updateProfile({ instagram: '@mirbek_kg' });
    check('собака в нике Instagram не сохраняется',
      (await getAgent(newcomer.id))?.instagram === 'mirbek_kg');

    await throws('кириллица в нике Instagram не проходит',
      () => updateProfile({ instagram: 'Мирбек' }), Invalid);

    await updateProfile({ instagram: '' });
    check('пустой Instagram стирает ник, а не пишет пустую строку',
      (await getAgent(newcomer.id))?.instagram === null);

    await setMyOrganization('Этажи');
    check('ожидающий заявляет агентство',
      (await getAgent(newcomer.id))?.org_confirmed === 0);

    // Послабление РОВНО на свою карточку: в саму CRM ожидающего не пускают.
    await throws('ожидающему CRM по-прежнему закрыта',
      () => objectList({}), Forbidden);

    // Заблокированному закрыта и своя карточка: доступ отозван целиком.
    await db.prepare(`update agents set status = 'blocked' where id = ?`)
      .bind(newcomer.id).run();
    await throws('заблокированный свою карточку не правит',
      () => updateProfile({ full_name: 'Кто-то ещё' }), Forbidden);
    await db.prepare(`update agents set status = 'pending' where id = ?`)
      .bind(newcomer.id).run();

    // Без входа — никакой карточки. Проверка отдельная, потому что
    // мутация «requireSelf пускает всех подряд» её не роняла: ни один
    // тест не пробовал править профиль анонимно, и ошибка прошла бы в
    // продакшен обращением к пустому агенту.
    resetCookies();
    await throws('без входа своя карточка не правится',
      () => updateProfile({ full_name: 'Никто' }), Forbidden);

    await loginAs(db, anna);

    // Админ может всё это, и последнего админа не разжаловать.
    await db.prepare(`update agents set role = 'admin' where id = ?`).bind(anna).run();
    await loginAs(db, anna);
    // Администратор видит всех, поэтому «только мои» обязано отсечь чужих.
    const adminAll = (await contactList(null, null, 'desc', 1, null, 5000)).rows;
    const adminMine = (await contactList(null, null, 'desc', 1, null, 5000, { mine: true })).rows;
    check('«только мои» у администратора отсекает чужие контакты',
      adminMine.length > 0 && adminMine.length < adminAll.length
        && adminMine.every((c) => c.mine)
        && adminMine.length === adminAll.filter((c) => c.mine).length,
      `${adminMine.length}/${adminAll.length}`);
    const approved = await approveAgent(newcomer.id);
    check('админ одобряет агента', approved.status === 'approved');

    await throws('последнего админа не разжаловать',
      () => setAgentRole(anna, 'agent'), Conflict);
    await throws('последнего админа не заблокировать',
      () => blockAgent(anna), Conflict);

    // Блокировка выбрасывает чужие сессии.
    await blockAgent(boris);
    const borisSessions = await db.prepare(
      'select count(*) as n from sessions where agent_id = ?',
    ).bind(boris).first<{ n: number }>();
    check('блокировка снимает сессии агента', (borisSessions?.n ?? 0) === 0);

    // -----------------------------------------------------------------
    // Агентство: агент заявляет, админ подтверждает
    // -----------------------------------------------------------------
    await loginAs(db, vera);
    const claimed = await setMyOrganization('Этажи');
    check('агент заявляет агентство', claimed.organization_id !== null);
    check('заявленное агентство не подтверждено', claimed.org_confirmed === 0);

    await throws('подтвердить своё агентство агент не может',
      () => confirmAgentOrganization(vera, true), Forbidden);

    // Название уникально по нормализованному виду.
    await loginAs(db, anna);
    await setMyOrganization('ЭТАЖИ  ');
    const annaOrg = await getAgent(anna);
    check('«Этажи» и «ЭТАЖИ» — одно агентство',
      annaOrg?.organization_id === claimed.organization_id);

    const orgCount = await db.prepare('select count(*) as n from organizations')
      .first<{ n: number }>();
    check('второго агентства с тем же названием не завелось',
      (orgCount?.n ?? 0) === 1, `агентств: ${orgCount?.n}`);

    const confirmed2 = await confirmAgentOrganization(vera, true);
    check('админ подтверждает агентство', confirmed2.org_confirmed === 1);

    await loginAs(db, vera);
    const quit = await clearMyOrganization();
    check('уйти из агентства агент может сам',
      quit.organization_id === null && quit.org_confirmed === 0);

    await loginAs(db, anna);

    // -----------------------------------------------------------------
    // Вход по ссылке на почту
    // -----------------------------------------------------------------
    resetCookies();
    outbox.length = 0;

    await requestLogin({
      email: ' Novichok@Example.KG ', origin: 'https://liberterra.kg',
      redirect_to: '/cabinet/objects',
    });
    check('письмо со ссылкой отправлено', outbox.length === 1);
    check('адрес приведён к нижнему регистру и обрезан',
      outbox[0]?.to === 'novichok@example.kg', `ушло на ${outbox[0]?.to}`);

    const linkToken = tokenFromLastLetter();
    check('в письме есть токен', Boolean(linkToken));

    // В базе лежит ХЭШ, а не сам токен: утечка таблицы не даёт войти.
    const stored = await db.prepare('select token_hash from login_tokens where email = ?')
      .bind('novichok@example.kg').first<{ token_hash: string }>();
    check('в базе лежит не сам токен, а его хэш',
      Boolean(stored) && stored?.token_hash !== linkToken);

    const entered = await completeLogin(linkToken ?? '');
    check('вход по ссылке заводит сессию', entered.agent.email === 'novichok@example.kg');
    check('возврат идёт на запрошенную страницу',
      entered.redirect_to === '/cabinet/objects');

    const who = await sessionAgent();
    check('после входа сессия видна', who?.id === entered.agent.id);

    await throws('ссылка срабатывает ровно один раз',
      () => completeLogin(linkToken ?? ''), Forbidden);
    await throws('выдуманная ссылка не пускает',
      () => completeLogin('deadbeef'), Forbidden);

    // Истёкшая ссылка отвечает так же, как использованная.
    await requestLogin({ email: 'novichok@example.kg', origin: 'https://liberterra.kg' });
    const expiring = tokenFromLastLetter();
    await db.prepare('update login_tokens set expires_at = ? where used_at is null')
      .bind('2000-01-01T00:00:00.000Z').run();
    await throws('протухшая ссылка не пускает',
      () => completeLogin(expiring ?? ''), Forbidden);

    // Открытое перенаправление: ссылка из письма не уводит на чужой сайт.
    await requestLogin({
      email: 'novichok@example.kg', origin: 'https://liberterra.kg',
      redirect_to: '//evil.example.com/hack',
    });
    const safeToken = tokenFromLastLetter();
    const safeEntry = await completeLogin(safeToken ?? '');
    check('ссылка не уводит на чужой сайт',
      safeEntry.redirect_to === '/cabinet', `повела на ${safeEntry.redirect_to}`);

    // Непроверенный агент в кабинет не попадает, хотя сессия у него есть.
    await db.prepare(`update agents set status = 'pending' where email = ?`)
      .bind('novichok@example.kg').run();
    check('сессия есть и у неодобренного', (await sessionAgent()) !== null);
    check('но кабинет ему закрыт', (await currentAgent()) === null);

    // Заблокированного не пускают вовсе.
    await db.prepare(`update agents set status = 'blocked' where email = ?`)
      .bind('novichok@example.kg').run();
    await requestLogin({ email: 'novichok@example.kg', origin: 'https://liberterra.kg' });
    await throws('заблокированного не пускают',
      () => completeLogin(tokenFromLastLetter() ?? ''), Forbidden);

    // Частота: перебор и заваливание чужого ящика.
    outbox.length = 0;
    await db.prepare('delete from login_tokens').run();
    for (let i = 0; i < 5; i++) {
      await requestLogin({ email: 'flood@example.kg', origin: 'https://liberterra.kg' });
    }
    await throws('шестая попытка входа за час отклонена',
      () => requestLogin({ email: 'flood@example.kg', origin: 'https://liberterra.kg' }),
      Invalid);
    check('писем ушло ровно пять', outbox.length === 5, `ушло ${outbox.length}`);

    await throws('это не похоже на почту — отказ',
      () => requestLogin({ email: 'не почта', origin: 'https://liberterra.kg' }), Invalid);

    // Выход снимает сессию и в браузере, и в базе.
    await db.prepare(`update agents set status = 'approved' where email = ?`)
      .bind('novichok@example.kg').run();
    await requestLogin({ email: 'novichok@example.kg', origin: 'https://liberterra.kg' });
    const last = await completeLogin(tokenFromLastLetter() ?? '');
    const before2 = await db.prepare('select count(*) as n from sessions where agent_id = ?')
      .bind(last.agent.id).first<{ n: number }>();
    await endSession();
    const after2 = await db.prepare('select count(*) as n from sessions where agent_id = ?')
      .bind(last.agent.id).first<{ n: number }>();
    // Выход снимает ровно ОДНУ сессию — ту, из которой вышли. Выходить на
    // одном устройстве и терять вход на остальных человек не ожидает, а
    // «выйти везде» — отдельное действие, и его здесь нет.
    check('выход снимает ровно одну сессию',
      (before2?.n ?? 0) - (after2?.n ?? 0) === 1,
      `было ${before2?.n}, стало ${after2?.n}`);
    check('прочие сессии агента остались', (after2?.n ?? 0) > 0);
    check('после выхода агента нет', (await sessionAgent()) === null);

    await loginAs(db, anna);

    // -----------------------------------------------------------------
    // Приглашение агента ссылкой: письмо на бесплатном плане не дойдёт
    // -----------------------------------------------------------------
    outbox.length = 0;

    const invite = await inviteAgent({
      email: '  Nurlan@Example.KG ', full_name: 'Нурлан Орозов',
      origin: 'https://liberterra.kg/',
    });

    check('адрес приведён к нижнему регистру и обрезан',
      invite.email === 'nurlan@example.kg', `получилось ${invite.email}`);
    check('это новый человек, а не повторная выдача', invite.existed === false);
    check('имя записано сразу, а не почта вместо имени',
      invite.full_name === 'Нурлан Орозов', invite.full_name);

    // Приглашение И ЕСТЬ одобрение. Админ сам вписал почту и имя — решение
    // он принял; требовать после этого второго нажатия значит просить его
    // согласиться с самим собой, а человек всё это время сидит перед
    // запертым кабинетом.
    check('приглашённый одобрен сразу, а не ждёт второго нажатия',
      (await db.prepare('select status from agents where email = ?')
        .bind('nurlan@example.kg').first<{ status: string }>())?.status === 'approved');
    check('и выдача говорит об этом админу', invite.approved_now === true);

    // В журнале видно, каким путём открыт доступ: по приглашению или
    // кнопкой из чата. Пути разные, и различать их потом важно.
    const inviteApproval = await db.prepare(
      `select diff from audit_log where entity_type = 'agents' and action = 'update'
        order by id desc limit 1`,
    ).first<{ diff: string }>();
    check('в журнале помечено, что одобрено приглашением',
      String(inviteApproval?.diff ?? '').includes('"via"')
      && String(inviteApproval?.diff ?? '').includes('invite'));

    // Пришедший САМ со страницы входа одобряется только админом: дверь
    // открыта любому, и это единственный фильтр.
    const selfMade = await ensureAgentByEmail('sam@example.kg');
    check('пришедший сам остаётся ожидающим', selfMade.status === 'pending');

    // Письма тут нет и не должно быть: весь смысл в том, что доставку
    // берёт на себя админ. Если письмо вдруг уйдёт — значит кто-то вернул
    // отправку, и приглашение станет бессмысленным.
    check('письма не отправлялось', outbox.length === 0, `ушло ${outbox.length}`);

    check('ссылка абсолютная и без двойного слэша',
      invite.link.startsWith('https://liberterra.kg/auth/enter?token='),
      invite.link.replace(/token=.*/, 'token=…'));

    const inviteToken = invite.link.split('token=')[1] ?? '';
    const inviteStored = await db
      .prepare('select token_hash, issued_by_agent_id from login_tokens where email = ?')
      .bind('nurlan@example.kg')
      .first<{ token_hash: string; issued_by_agent_id: string | null }>();
    check('в базе лежит не сама ссылка, а хэш токена',
      Boolean(inviteStored) && inviteStored?.token_hash !== inviteToken);
    check('в базе записано, кто выдал', inviteStored?.issued_by_agent_id === anna);

    const inviteAudit = await db
      .prepare(`select actor_agent_id from audit_log
                 where entity_type = 'agent_invite' order by id desc limit 1`)
      .first<{ actor_agent_id: string | null }>();
    check('выдача записана в журнал с именем выдавшего',
      inviteAudit?.actor_agent_id === anna);

    // Приглашённый числится агентом ещё ДО того, как войдёт, — и доступ у
    // него уже открыт. Раньше он тут ждал одобрения, и это требовало от
    // админа второго нажатия по человеку, которого он сам же позвал.
    const invited = await db.prepare('select id, status from agents where email = ?')
      .bind('nurlan@example.kg').first<{ id: string; status: string }>();
    check('учётная запись заведена сразу', Boolean(invited));
    check('и доступ открыт тем же действием', invited?.status === 'approved');

    // Срок суточный, а не как у обычного входа: ссылку пересылают.
    const inviteTtl = await db
      .prepare(`select created_at, expires_at from login_tokens
                 where email = ? order by created_at desc limit 1`)
      .bind('nurlan@example.kg').first<{ created_at: string; expires_at: string }>();
    const inviteHours = inviteTtl
      ? (Date.parse(inviteTtl.expires_at) - Date.parse(inviteTtl.created_at)) / 3_600_000
      : 0;
    // Округление, а не точное равенство: created_at и expires_at ставятся
    // на соседних миллисекундах, и разница выходит 24.0000003 — проверка
    // на === проходила случайно и однажды упала бы без причины.
    check('ссылка живёт сутки, а не пятнадцать минут',
      Math.round(inviteHours) === 24, `получилось ${inviteHours} ч`);

    // Самое важное: по ссылке действительно входят, и ровно один раз.
    resetCookies();
    const byInvite = await completeLogin(inviteToken);
    check('по приглашению входят', byInvite.agent.email === 'nurlan@example.kg');
    await throws('и только один раз', () => completeLogin(inviteToken), Forbidden);

    await loginAs(db, anna);
    const reinvite = await inviteAgent({
      email: 'nurlan@example.kg', origin: 'https://liberterra.kg',
    });
    check('повторная выдача видит, что человек уже есть', reinvite.existed === true);
    check('повторная выдача уже одобренному ничего не меняет',
      reinvite.approved_now === false);
    check('и имя не затирается пустым',
      (await db.prepare('select full_name from agents where email = ?')
        .bind('nurlan@example.kg').first<{ full_name: string }>())?.full_name
        === 'Нурлан Орозов');

    // Заблокированному отказ — здесь, а не на входе: иначе админ отправит
    // ссылку, а человек увидит «доступ закрыт» и решит, что его только что
    // отключили.
    await db.prepare(`update agents set status = 'blocked' where email = ?`)
      .bind('nurlan@example.kg').run();
    await throws('заблокированному ссылку не выдают',
      () => inviteAgent({
        email: 'nurlan@example.kg', full_name: 'Переименованный',
        origin: 'https://liberterra.kg',
      }),
      Forbidden);
    // Отказ не должен оставлять следа. Заведение агента заодно обновляет
    // имя, и если проверять блокировку ПОСЛЕ него, отклонённое приглашение
    // всё равно переименовывало бы человека.
    check('и отказ не переименовал его по пути',
      (await db.prepare('select full_name from agents where email = ?')
        .bind('nurlan@example.kg').first<{ full_name: string }>())?.full_name
        === 'Нурлан Орозов');
    check('и лишней ссылки в базе не осталось',
      ((await db.prepare(`select count(*) as n from login_tokens
                           where email = ? and used_at is null`)
        .bind('nurlan@example.kg').first<{ n: number }>())?.n ?? -1) === 1);
    await db.prepare(`update agents set status = 'approved' where email = ?`)
      .bind('nurlan@example.kg').run();

    await throws('это не похоже на почту — отказ',
      () => inviteAgent({ email: 'не почта', origin: 'https://liberterra.kg' }), Invalid);

    // Выдаёт ТОЛЬКО админ: ссылка даёт вход в чужую учётную запись.
    await loginAs(db, vera);
    await throws('обычный агент приглашений не выдаёт',
      () => inviteAgent({ email: 'kto@example.kg', origin: 'https://liberterra.kg' }),
      Forbidden);
    resetCookies();
    await throws('и анонимно тоже',
      () => inviteAgent({ email: 'kto@example.kg', origin: 'https://liberterra.kg' }),
      Forbidden);

    // Приглашения НЕ съедают часовой предел самостоятельного входа.
    // Иначе пять выдач подряд закрывали бы агенту вход на час, то есть
    // предел бил бы по тому, кого защищает.
    await loginAs(db, anna);
    await db.prepare('delete from login_tokens').run();
    for (let i = 0; i < 6; i++) {
      await inviteAgent({ email: 'mnogo@example.kg', origin: 'https://liberterra.kg' });
    }
    outbox.length = 0;
    // Через try, а не напрямую: если предел снова начнёт считать выдачи,
    // requestLogin бросит исключение и оборвёт весь прогон раньше этой
    // проверки — красный прогон был бы, но сказал бы «что-то упало», а не
    // «приглашения съедают предел входа».
    let floodedByInvites: string | null = null;
    try {
      await requestLogin({ email: 'mnogo@example.kg', origin: 'https://liberterra.kg' });
    } catch (e) {
      floodedByInvites = e instanceof Error ? e.message : String(e);
    }
    check('после шести приглашений агент всё равно войдёт сам',
      floodedByInvites === null && outbox.length === 1,
      floodedByInvites ?? `писем ушло ${outbox.length}`);

    // А собственный предел при этом остался на месте: иначе проверка выше
    // прошла бы и на сломанном счётчике.
    await db.prepare('delete from login_tokens').run();
    for (let i = 0; i < 5; i++) {
      await requestLogin({ email: 'mnogo@example.kg', origin: 'https://liberterra.kg' });
    }
    await throws('а шестая попытка входа за час по-прежнему отклонена',
      () => requestLogin({ email: 'mnogo@example.kg', origin: 'https://liberterra.kg' }),
      Invalid);

    await loginAs(db, anna);

    // -----------------------------------------------------------------
    // Задачу можно поставить коллеге и передать коллеге
    // -----------------------------------------------------------------
    const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    const colleagues = await approvedColleagues();
    check('список коллег отдаёт одобренных', colleagues.some((c) => c.id === vera));
    check('и не предлагает передать самому себе',
      !colleagues.some((c) => c.id === anna));

    // Маленькие списки сортируются в коде, через localeCompare. Имена
    // подменяются на ту же расходящуюся пару и возвращаются обратно:
    // настоящие имена агентов нужны другим проверкам.
    await loginAs(db, anna);
    const originals = await db.prepare(
      `select id, full_name from agents where id in (?, ?)`,
    ).bind(vera, newcomer.id).all<{ id: string; full_name: string }>();

    await db.prepare('update agents set full_name = ? where id = ?')
      .bind('Ядрин Коллега', vera).run();
    await db.prepare('update agents set full_name = ? where id = ?')
      .bind('абаев Коллега', newcomer.id).run();

    const names = (await approvedColleagues()).map((c) => c.full_name);
    check('в списке коллег строчный «абаев» идёт раньше заглавного «Ядрина»',
      names.indexOf('абаев Коллега') >= 0 && names.indexOf('Ядрин Коллега') >= 0
      && names.indexOf('абаев Коллега') < names.indexOf('Ядрин Коллега'),
      names.join(' | '));

    // Сопоставимое имя агента пишется в ТРЁХ местах, и на каждое своя
    // проверка: иначе одно из трёх однажды отстанет, и список будет
    // сортироваться по прежнему имени, а показывать новое.
    const sortOf = async (id: string) => (await db
      .prepare('select full_name, name_sort from agents where id = ?')
      .bind(id).first<{ full_name: string; name_sort: string }>());

    // Путь 1: заведение агента.
    const freshAgent = await ensureAgentByEmail('sortirovka@example.kg', 'ЯДРИН Сорт');
    check('у нового агента сопоставимое имя заполнено',
      (await sortOf(freshAgent.id))?.name_sort === 'ядрин сорт',
      String((await sortOf(freshAgent.id))?.name_sort));

    // Путь 1б: строка, заведённая ДО появления колонки. Такие в базе
    // есть — колонка пришла с пустым значением по умолчанию, и пустое
    // сортируется первым. Чинится при следующем входе, без переноса
    // данных и без ручной правки боевой базы.
    await db.prepare(`update agents set name_sort = '' where id = ?`)
      .bind(freshAgent.id).run();
    await ensureAgentByEmail('sortirovka@example.kg', 'ЯДРИН Сорт');
    check('пустое сопоставимое имя починилось при входе',
      (await sortOf(freshAgent.id))?.name_sort === 'ядрин сорт',
      String((await sortOf(freshAgent.id))?.name_sort));
    check('а само имя при этом не тронуто',
      (await sortOf(freshAgent.id))?.full_name === 'ЯДРИН Сорт');

    // Путь 2: переименование при входе.
    await ensureAgentByEmail('sortirovka@example.kg', 'АБАЕВ Сорт');
    check('и после переименования при входе — тоже',
      (await sortOf(freshAgent.id))?.name_sort === 'абаев сорт',
      String((await sortOf(freshAgent.id))?.name_sort));

    // Путь 3: правка профиля самим агентом.
    await db.prepare(`update agents set status = 'approved' where id = ?`)
      .bind(freshAgent.id).run();
    await loginAs(db, freshAgent.id);
    await updateProfile({ full_name: 'ВОРОНОВ Сорт' });
    check('и после правки профиля — тоже',
      (await sortOf(freshAgent.id))?.name_sort === 'воронов сорт',
      String((await sortOf(freshAgent.id))?.name_sort));

    // А теперь сам порядок: строчный агент не должен уезжать в конец.
    // Переименовываются ТЕ, КТО ведёт потребности в списке, — Анна и
    // Борис. Переименование кого-то другого проверку не затронуло бы, и
    // она проходила бы на пустой выдаче: так и случилось в первой версии.
    await loginAs(db, anna);
    const leading = await db.prepare(
      'select id, full_name, name_sort from agents where id in (?, ?)',
    ).bind(anna, boris).all<{ id: string; full_name: string; name_sort: string }>();

    // Пара снова выбрана так, чтобы побайтный порядок РАСХОДИЛСЯ с
    // алфавитным: строчная «а» это U+0430, заглавная «Я» — U+042F. Пара
    // «Абаев»/«ядрин» для этого не годится, там порядки совпадают — на
    // ней мутация «сортировать по ag.full_name» прошла молча.
    await db.prepare('update agents set full_name = ?, name_sort = ? where id = ?')
      .bind('абаев Ведущий', 'абаев ведущий', anna).run();
    await db.prepare('update agents set full_name = ?, name_sort = ? where id = ?')
      .bind('Ядрин Ведущий', 'ядрин ведущий', boris).run();

    const byAgent = (await requirementList({ sort: 'agent', dir: 'asc' }))
      .rows.map((r) => r.agent_name);
    const abaev = byAgent.indexOf('абаев Ведущий');
    const yadrin = byAgent.indexOf('Ядрин Ведущий');
    // Строго: без требования, чтобы ОБА были в списке, проверка проходила
    // бы и на пустой выдаче — то есть не проверяла бы ничего.
    check('оба ведущих есть в списке — значит проверка не пустая',
      abaev >= 0 && yadrin >= 0, `порядок: ${byAgent.join(' | ')}`);
    check('и строчный «абаев» идёт раньше заглавного «Ядрина»',
      abaev >= 0 && yadrin >= 0 && abaev < yadrin,
      `порядок: ${byAgent.join(' | ')}`);

    // То же для списка объектов: там колонка «ведёт» это отдельный
    // подзапрос, и свой порядок у него тоже свой — без проверки мутация
    // «сортировать по responsible_name» проходила бы молча.
    //
    // Объект Бориса нужен именно здесь: до этого места все объекты ведёт
    // Анна, и список был из одного имени — проверка проходила бы на
    // пустом сравнении.
    // Статус Бориса к этому месту уже менялся предыдущими блоками, и
    // неодобренный агент объект не заведёт. Возвращаем как было сразу
    // после — иначе сломается то, что идёт дальше.
    const borisStatus = await db.prepare('select status from agents where id = ?')
      .bind(boris).first<{ status: string }>();
    await db.prepare(`update agents set status = 'approved' where id = ?`)
      .bind(boris).run();

    await loginAs(db, boris);
    const borisObject = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'Сортировочная 1',
      price_minor: 3_300_000,
    });
    await createMandate({ object_id: borisObject.id, kind: 'non_exclusive' });

    await db.prepare('update agents set status = ? where id = ?')
      .bind(borisStatus?.status ?? 'approved', boris).run();
    await loginAs(db, anna);

    const byLeader = (await objectList({ sort: 'agent', dir: 'asc' }))
      .rows.map((o) => o.responsible_name);
    const abaevObj = byLeader.indexOf('абаев Ведущий');
    const yadrinObj = byLeader.indexOf('Ядрин Ведущий');
    check('оба ведущих есть в списке объектов — проверка не пустая',
      abaevObj >= 0 && yadrinObj >= 0, `порядок: ${byLeader.join(' | ')}`);
    check('и в объектах строчный «абаев» идёт раньше',
      abaevObj >= 0 && yadrinObj >= 0 && abaevObj < yadrinObj,
      `порядок: ${byLeader.join(' | ')}`);

    for (const row of [...originals.results, ...leading.results]) {
      await db.prepare('update agents set full_name = ?, name_sort = ? where id = ?')
        .bind(row.full_name, row.full_name.toLowerCase(), row.id).run();
    }

    // Имя и агентство — и больше ничего. Список видит любой агент, а
    // телефоны коллег в выпадающем списке не нужны никому.
    const colleagueKeys = Object.keys(colleagues[0] ?? {}).sort().join(',');
    check('и только имя, без почты и телефона',
      colleagueKeys === 'full_name,id', colleagueKeys);

    // Постановка на коллегу: агентство так и работает.
    const forVera = await createActivity({
      kind: 'task', entity_type: 'object', entity_id: forSale.id,
      body: 'показать квартиру вместо меня', due_at: nextWeek,
      agent_id: vera,
    });
    check('задачу можно поставить на коллегу', forVera.agent_id === vera);

    /* ОТМЕТКИ КОЛЛЕГ. Агенты и раньше писали имя прямо в заметке —
       вопрос был задан, но не доставлен. Теперь отметка хранится и
       уходит в Telegram; здесь проверяется первое, отправка снаружи. */
    const markNote = await createActivity({
      kind: 'note', entity_type: 'object', entity_id: forSale.id,
      body: '@Вера, она точно на аренду?',
    });
    const toSend = await addMentions(markNote.id, [vera]);

    // В сообщении должна быть ссылка на карточку: без неё коллега
    // получает вопрос и идёт искать клиента руками.
    const linkRow = await db.prepare(
      'select body from activity_mentions where activity_id = ?',
    ).bind(markNote.id).first<{ body: string }>();
    check('в тексте отметки есть ссылка на карточку',
      (linkRow?.body ?? '').includes(`/cabinet/objects/${forSale.id}`),
      linkRow?.body);
    const markedRows = await mentionsOf([markNote.id]);
    check('коллега отмечен в записи',
      markedRows[markNote.id]?.[0]?.id === vera,
      JSON.stringify(markedRows[markNote.id]));

    // Без привязанного бота доставлять нечем — но отметка остаётся, и в
    // карточке её видно. Молчание здесь было бы хуже всего.
    check('без Telegram отправлять нечего, а отметка есть',
      toSend.length === 0 && markedRows[markNote.id]?.length === 1);
    check('и она помечена недоставленной',
      markedRows[markNote.id]?.[0]?.delivered === false);

    // Второй раз того же человека в той же записи не отмечают: иначе
    // правка текста слала бы коллеге одно и то же.
    await addMentions(markNote.id, [vera]);
    check('повторная отметка не удваивается',
      (await mentionsOf([markNote.id]))[markNote.id]?.length === 1);

    // Себя отметить нельзя: уведомление самому себе — это шум.
    const self = await createActivity({
      kind: 'note', entity_type: 'object', entity_id: forSale.id, body: 'себе',
    });
    await addMentions(self.id, [(await currentAgent())!.id]);
    check('себя отметить нельзя',
      ((await mentionsOf([self.id]))[self.id] ?? []).length === 0);

    // Неодобренного — тоже: ответа от него не дождёшься.
    const blockedMate = await seedAgent(db, 'Выставленный');
    await db.prepare("update agents set status = 'blocked' where id = ?")
      .bind(blockedMate).run();
    await throws('неодобренного коллегу отметить нельзя',
      () => addMentions(markNote.id, [blockedMate]), Invalid);

    // Ради чего всё: задача должна появиться в списке дел ТОГО, на кого
    // поставлена, а не того, кто поставил. Иначе коллега о ней не узнает.
    await loginAs(db, vera);
    // Дела разложены по вкладкам (просрочено, со сроком, без срока), и
    // задача лежит в той, куда попал её срок. Проверяем по всем сразу:
    // важно, что она у коллеги есть, а не в какой она вкладке.
    const everyTask = async () => (await Promise.all(
      (['overdue', 'due', 'nodate'] as const).map((s) => myActivities(s)),
    )).flatMap((p) => p.rows);

    check('и она появилась в списке дел коллеги',
      (await everyTask()).some((t) => t.id === forVera.id));
    await loginAs(db, anna);
    check('а в моём списке её нет',
      !(await everyTask()).some((t) => t.id === forVera.id));

    const assignAudit = await db
      .prepare(`select diff from audit_log where entity_type = 'activities'
                 and entity_id = ? order by id desc limit 1`)
      .bind(forVera.id).first<{ diff: string }>();
    check('в журнале видно, что задачу выдал один, а делает другой',
      String(assignAudit?.diff ?? '').includes(vera));

    // Выдуманный и неодобренный — отказ. Проверка значения живёт в слое
    // доступа: до сих пор agent_id никто не проверял, потому что из
    // браузера он был недоступен.
    await throws('на выдуманного агента задачу не поставить',
      () => createActivity({
        kind: 'task', entity_type: 'object', entity_id: forSale.id,
        due_at: nextWeek, agent_id: 'нет-такого',
      }), NotFound);

    await db.prepare(`update agents set status = 'blocked' where id = ?`).bind(vera).run();
    await throws('на заблокированного — тоже отказ',
      () => createActivity({
        kind: 'task', entity_type: 'object', entity_id: forSale.id,
        due_at: nextWeek, agent_id: vera,
      }), Invalid);
    check('и заблокированного нет в списке коллег',
      !(await approvedColleagues()).some((c) => c.id === vera));
    await db.prepare(`update agents set status = 'approved' where id = ?`).bind(vera).run();

    // Передача: напоминание обязано уехать за задачей.
    const myTask = await createActivity({
      kind: 'task', entity_type: 'object', entity_id: forSale.id,
      body: 'съездить на замеры', due_at: nextWeek,
    });
    check('задача по умолчанию на себе', myTask.agent_id === anna);

    await db.prepare(
      `insert into notifications (id, agent_id, activity_id, kind, status, body, created_at)
       values (?, ?, ?, 'due_soon', 'pending', 'съездить на замеры', ?)`,
    ).bind('n-reassign', anna, myTask.id, new Date().toISOString()).run();

    const moved = await reassignActivity(myTask.id, vera);
    check('задача передана', moved.agent_id === vera);

    // Вот ради чего всё: напоминание хранит агента отдельной колонкой, и
    // без переписывания очереди «позвоните клиенту» ушло бы прежнему
    // владельцу по задаче, которой у него уже нет.
    const movedNote = await db.prepare('select agent_id from notifications where id = ?')
      .bind('n-reassign').first<{ agent_id: string }>();
    check('и напоминание уехало за ней',
      movedNote?.agent_id === vera, `осталось на ${movedNote?.agent_id}`);

    // Уже отправленное напоминание не переписывается: его агент — факт о
    // прошлом, и правка была бы подделкой истории.
    await db.prepare(
      `insert into notifications (id, agent_id, activity_id, kind, status, body, created_at, sent_at)
       values (?, ?, ?, 'overdue', 'sent', 'просрочено', ?, ?)`,
    ).bind('n-sent', vera, myTask.id, new Date().toISOString(), new Date().toISOString()).run();
    await loginAs(db, vera);
    await reassignActivity(myTask.id, anna);
    const sentNote = await db.prepare('select agent_id from notifications where id = ?')
      .bind('n-sent').first<{ agent_id: string }>();
    check('отправленное напоминание осталось на прежнем агенте',
      sentNote?.agent_id === vera, `стало ${sentNote?.agent_id}`);

    // Передавать может тот, на ком задача, или админ. Иначе чужую задачу
    // можно спихнуть любому: пришёл, нашёл запись, переписал владельца.
    await loginAs(db, vera);
    await throws('чужую задачу коллега не передаёт',
      () => reassignActivity(myTask.id, vera), Forbidden);

    await loginAs(db, anna);
    const noop = await reassignActivity(myTask.id, anna);
    check('передача себе же ничего не меняет', noop.agent_id === anna);

    // -----------------------------------------------------------------
    // Задачи отдельно от заметок, и чьи они
    // -----------------------------------------------------------------
    {
      const [azat, bakyt, chief, outsider] = [
        await seedAgent(db, 'Азат Дела'), await seedAgent(db, 'Бакыт Дела'),
        await seedAgent(db, 'Шеф Дела', 'admin'), await seedAgent(db, 'Чужой Дела'),
      ];
      await db.prepare(`insert into organizations (id, name, name_normalized, created_at, updated_at)
        values ('org-tasks', 'Дела', 'дела', ?, ?)`).bind(iso(), iso()).run();
      await db.prepare(`update agents set organization_id = 'org-tasks', org_confirmed = 1
        where id in (?, ?)`).bind(azat, bakyt).run();
      const make = (kind: 'task' | 'note' | 'showing', body: string, shared = true) => createActivity({
        kind, body, entity_type: 'object', entity_id: forSale.id, is_shared: shared,
        ...(kind === 'note' ? {} : { due_at: nextWeek }),
      });
      const bodies = async (whose?: string | null) => (await Promise.all(
        (['overdue', 'due', 'nodate'] as const).map((sc) => myActivities(sc, 1, 500, whose)),
      )).flatMap((p) => p.rows.map((r) => r.body));

      await loginAs(db, bakyt);
      await make('task', 'задача Бакыта');
      await make('task', 'личная Бакыта', false);
      await loginAs(db, azat);
      await make('task', 'задача Азата');
      await make('showing', 'показ Азата');
      const memo = await make('note', 'заметка Азата');

      const own = await bodies();
      check('в задачах — задача и показ', own.includes('задача Азата') && own.includes('показ Азата'));
      check('а заметки среди задач нет', !own.includes('заметка Азата'), own.join());
      check('на карточке заметка осталась',
        (await activityFeed('object', forSale.id)).some((r) => r.id === memo.id));
      const tally = await myActivityCounts();
      check('в числах вкладок заметки тоже нет',
        tally.due === 2 && tally.nodate === 0 && tally.overdue === 0, JSON.stringify(tally));

      // Закрепить и исправить заметку.
      await loginAs(db, bakyt);
      const pinnedNote = await pinNote(memo.id, true);
      check('коллега по агентству может закрепить чужую общую заметку', pinnedNote.pinned_at !== null);
      await throws('но не исправить её', () => editNote(memo.id, 'чужие слова'), Forbidden);
      const secret = await make('note', 'личная заметка Бакыта', false);
      await loginAs(db, azat);
      check('закреплённая идёт в ленте первой',
        (await activityFeed('object', forSale.id))[0]?.id === memo.id);
      await throws('чужую личную закрепить нельзя', () => pinNote(secret.id, true), NotFound);
      await throws('пустой текст не сохраняется', () => editNote(memo.id, '  '), Invalid);
      check('без изменений заметка не помечается', (await editNote(memo.id, 'заметка Азата')).edited_at === null);
      await editNote(memo.id, ' исправил Азат ');
      const fixed = (await activityFeed('object', forSale.id)).find((r) => r.id === memo.id);
      check('автор исправил, и это видно',
        fixed?.body === 'исправил Азат' && Boolean(fixed.edited_at) && Boolean(fixed.pinned_at), JSON.stringify(fixed));
      const trail = await db.prepare(
        "select group_concat(diff) as d from audit_log where entity_type = 'activities' and entity_id = ?",
      ).bind(memo.id).first<{ d: string }>();
      check('в журнале правка есть, а прежнего текста нет',
        trail!.d.includes('edited_at') && !trail!.d.includes('заметка Азата'), trail!.d);
      const chore = await make('task', 'временная');
      await throws('задачу закрепить нельзя', () => pinNote(chore.id, true), Invalid);
      await db.prepare('delete from activities where id = ?').bind(chore.id).run();
      check('открепить можно', (await pinNote(memo.id, false)).pinned_at === null);
      await loginAs(db, chief);
      await throws('админ чужую заметку не правит', () => editNote(memo.id, 'x'), Forbidden);
      await loginAs(db, outsider);
      await throws('агенту без агентства заметка не видна', () => pinNote(memo.id, true), NotFound);
      await loginAs(db, azat);

      const mates = await bodies(bakyt);
      check('общую задачу коллеги по агентству видно', mates.includes('задача Бакыта'));
      check('а его личную — нет', !mates.includes('личная Бакыта'), mates.join());
      const everyone = await bodies('all');
      check('«все» — свои и коллеги вместе',
        everyone.includes('задача Азата') && everyone.includes('задача Бакыта'));
      const owners = await taskOwners();
      check('в выборе «чьи» первыми свои, число — без личных чужих',
        owners[0].id === azat && owners[0].open === 2
        && owners.find((o) => o.id === bakyt)?.open === 1, JSON.stringify(owners));

      await loginAs(db, outsider);
      check('агенту без агентства чужие задачи не видны',
        (await bodies(azat)).length === 0 && (await bodies('all')).length === 0);
      check('и выбирать ему не из кого, кроме себя',
        (await taskOwners()).map((o) => o.id).join() === outsider);

      await loginAs(db, chief);
      const all = await bodies('all');
      check('админ видит задачи всех, и личные тоже',
        ['задача Азата', 'показ Азата', 'задача Бакыта', 'личная Бакыта'].every((b) => all.includes(b)));
      check('но и у него в задачах нет заметок', !all.includes('заметка Азата'));
      check('по имени — только этого человека',
        (await bodies(bakyt)).sort().join() === 'задача Бакыта,личная Бакыта');

      await db.prepare("delete from activities where agent_id in (?, ?)").bind(azat, bakyt).run();
      await db.prepare("update agents set status = 'blocked', organization_id = null, org_confirmed = 0 where id in (?, ?, ?, ?)")
        .bind(azat, bakyt, chief, outsider).run();
      await db.prepare("delete from organizations where id = 'org-tasks'").run();
      await loginAs(db, anna);
    }

    await loginAs(db, anna);

    // -----------------------------------------------------------------
    // Публичный каталог: чего в витрине быть не должно
    // -----------------------------------------------------------------
    await loginAs(db, anna);
    const shown = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'Чүй 200', zone: 'Центр',
      rooms: 3, area: 78, price_minor: 7_000_000,
      owner_name: 'Собственник витрины', owner_phone: '0555 12 13 14',
    });
    await createMandate({ object_id: shown.id, kind: 'non_exclusive' });
    await publishObject(shown.id);

    const hidden = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'Тайная 1', price_minor: 1_000_000,
    });

    const page = await catalogPage({});
    const card = page.items.find((i) => i.id === shown.id);
    check('опубликованный объект в витрине есть', Boolean(card));
    check('черновика в витрине нет', !page.items.some((i) => i.id === hidden.id));

    // Состав выдачи. Это та самая проверка, которая на Postgres роняла
    // прогон при попытке добавить в витрину колонку «ведёт».
    const forbidden = [
      'created_by_agent_id', 'agent_id', 'listing_agent_id', 'closing_agent_id',
      'owner_agent_id', 'organization_id', 'commission_total_minor',
      'commission_rule', 'publication_state', 'contact_id', 'phone',
    ];
    const leaked = forbidden.filter((k) => card !== undefined && k in card);
    check('в витрине нет ни агента, ни комиссии, ни контактов',
      leaked.length === 0, `просочилось: ${leaked.join(', ')}`);

    const whole = await db.prepare('select * from objects where id = ?')
      .bind(shown.id).first<Record<string, unknown>>();
    check('а в самой таблице эти колонки есть — значит проверка не пустая',
      Boolean(whole) && 'created_by_agent_id' in (whole ?? {}));

    // Черновик по прямой ссылке — ничего, а не устаревшая цена.
    check('черновик по прямой ссылке не отдаётся',
      (await catalogObject(hidden.id)) === null);
    check('опубликованный по прямой ссылке отдаётся',
      (await catalogObject(shown.id))?.id === shown.id);

    // -----------------------------------------------------------------
    // Агент на публичной карточке
    // -----------------------------------------------------------------
    // Витрина годами не отдавала об агенте ничего. Теперь отдаёт четыре
    // поля — и ни одним больше. Проверяется прежде всего то, чего в
    // выдаче быть НЕ должно: утечка отсюда необратима, страницу видит
    // любой.

    await loginAs(db, anna);
    await updateProfile({ works_since: 2015, certificate_no: 'КР-777' });

    const shownAgent = await catalogAgent(shown.id);
    check('витрина называет агента, ведущего объект',
      shownAgent?.full_name === (await getAgent(anna))?.full_name);
    check('стаж отдаётся годом начала', shownAgent?.works_since === 2015);

    // Главное: непроверенный сертификат наружу не уходит вовсе.
    check('незаверенный сертификат витрина не отдаёт',
      shownAgent?.certificate_no === null,
      `просочилось: ${shownAgent?.certificate_no}`);

    await confirmAgentCertificate(anna, true);
    check('подтверждённый — отдаёт',
      (await catalogAgent(shown.id))?.certificate_no === 'КР-777');

    // Снял админ подтверждение — поле исчезает снова.
    await confirmAgentCertificate(anna, false);
    check('снятое подтверждение убирает номер из выдачи',
      (await catalogAgent(shown.id))?.certificate_no === null);

    // Состав выдачи. Та же проверка, что защищает объекты витрины, и по
    // той же причине: сюда легко дописать «ещё одно поле».
    const agentKeys = Object.keys((await catalogAgent(shown.id)) ?? {});
    // Из этого списка УБРАНЫ два поля, и каждое — решением владельца
    // площадки, а не упрощением. Идентификатор: он стоит в адресе
    // страницы агента, и прятать его здесь было бы непоследовательностью.
    // Телефон: покупатель пишет тому, кто ведёт объект, — прежний порядок
    // со звонком в отдел продаж этого не давал. Почта, статус и роль
    // закрыты как были: по почте в недвижимости не отвечают, а статус —
    // внутреннее дело.
    const forbiddenAgent = ['email', 'telegram_id', 'role',
      'status', 'organization_id', 'certificate_confirmed'];
    check('в выдаче агента нет ни почты, ни статуса, ни роли',
      forbiddenAgent.every((k) => !agentKeys.includes(k)),
      `просочилось: ${agentKeys.join(', ')}`);
    check('телефон агента теперь отдаётся — по нему и звонят из объявления',
      agentKeys.includes('phone') && agentKeys.includes('whatsapp')
      && agentKeys.includes('telegram_user'));
    check('а идентификатор отдаётся — на него ведёт ссылка со страницы объекта',
      (await catalogAgent(shown.id))?.id === anna);

    // А в самой таблице эти колонки есть — иначе проверка была бы пустой.
    const agentRow = await db.prepare('select * from agents where id = ?')
      .bind(anna).first<Record<string, unknown>>();
    check('а в таблице агентов эти колонки есть',
      Boolean(agentRow) && 'phone' in (agentRow ?? {}) && 'email' in (agentRow ?? {}));

    // -----------------------------------------------------------------
    // Публичная страница агента: только настоящее
    // -----------------------------------------------------------------
    await confirmAgentCertificate(anna, true);
    const listed = await catalogAgents();
    const me = listed.find((a) => a.id === anna);

    check('агент с опубликованным объектом есть в списке', Boolean(me));
    check('и у него считаются объекты', (me?.objects ?? 0) >= 1, `${me?.objects}`);
    check('подтверждённый номер в реестре отдаётся', me?.certificate_no === 'КР-777');

    // Состав выдачи — та же проверка, что у карточки объекта: сюда так же
    // легко дописать «ещё одно поле», и это так же необратимо.
    const cardKeys = Object.keys(me ?? {}).sort();
    check('в выдаче агента нет ни почты, ни статуса',
      !cardKeys.includes('email')
      && !cardKeys.includes('status') && !cardKeys.includes('certificate_confirmed'),
      cardKeys.join(', '));
    check('а телефон и мессенджеры есть — страница агента для того и нужна',
      cardKeys.includes('phone') && cardKeys.includes('whatsapp'));

    // Агентство — только подтверждённое. То же правило, что у сертификата:
    // принадлежность к фирме агент заявляет сам.
    await setMyOrganization('Этажи');
    check('незаверенное агентство наружу не уходит',
      (await catalogAgentById(anna))?.organization === null,
      String((await catalogAgentById(anna))?.organization));
    await confirmAgentOrganization(anna, true);
    check('подтверждённое — отдаётся',
      (await catalogAgentById(anna))?.organization === 'Этажи');

    // -----------------------------------------------------------------
    // Соброкеридж на витрине: число для агента, не для клиента
    // -----------------------------------------------------------------
    {
      await loginAs(db, anna);
      const flat = await createObject({
        kind: 'flat', deal_type: 'rent', address: 'Соброкеридж, аренда',
        price_minor: 100_000_00, currency: 'KGS',
      });
      const noDeal = await createObject({
        kind: 'flat', deal_type: 'rent', address: 'Соброкеридж, без договора',
        price_minor: 100_000_00, currency: 'KGS',
      });
      await createMandate({ object_id: flat.id, kind: 'non_exclusive', partner_rate: 15 });

      const mine = await partnerOffers([flat.id, noDeal.id]);
      check('агент видит процент партнёра', mine.get(flat.id)?.rate === 15);
      // 15% ОТ СДЕЛКИ, а не от комиссии: аренда 100 000 → 15 000, как это
      // условие называют на рынке и как считает кабинет.
      check('и сумму — 15% от месячной платы, 15 000',
        mine.get(flat.id)?.amount === 15_000, String(mine.get(flat.id)?.amount));
      check('валюта — валюта объекта', mine.get(flat.id)?.currency === 'KGS');
      check('без договора доли нет: делить нечего', !mine.has(noDeal.id));

      // Условие не названо: аренда, комиссия 50 000.
      const half = await createObject({
        kind: 'flat', deal_type: 'rent', address: 'Соброкеридж, половина',
        price_minor: 100_000_00, currency: 'KGS',
      });
      await createMandate({ object_id: half.id, kind: 'non_exclusive' });
      const halfOffer = (await partnerOffers([half.id])).get(half.id);
      check('условие не названо — витрина не обещает половину за агента',
        halfOffer?.named === false && halfOffer.amount === null,
        JSON.stringify(halfOffer ?? null));

      // Условие суммой: от цены не зависит и вытесняет процент.
      const halfMandate = (await activeMandateOf(half.id))!;
      await setMandateTerms(halfMandate.id, { partner_rate: 10, partner_fee_minor: 7_000_00 });
      const feeOffer = (await partnerOffers([half.id])).get(half.id);
      check('названа сумма — она и показана, процент не хранится',
        feeOffer?.named === true && feeOffer.rate === null && feeOffer.amount === 7_000,
        JSON.stringify(feeOffer ?? null));
      // Ноль — это ответ, а не сбой; и с пустым полем он не путается.
      for (const terms of [{ partner_rate: 0 }, { partner_fee_minor: 0 }]) {
        await setMandateTerms(halfMandate.id, terms);
        const none = (await partnerOffers([half.id])).get(half.id)!;
        check(`ноль сказан словами: ${Object.keys(terms)[0]}`,
          partnerLabel('ru', none) === 'комиссией не делится'
          && partnerWords({ partner_rate: none.rate, partner_amount: none.amount }, 'KGS')
            === 'комиссией не делится', JSON.stringify(none));
      }
      check('не названо — по-прежнему «не указано», а не ноль',
        partnerLabel('ru', { named: false, rate: null, amount: null, currency: 'KGS' })
          === 'партнёру: не указано');
      await setMandateTerms(halfMandate.id, { partner_fee_minor: 7_000_00 });
      const feeShares = commissionShares(50_000_00,
        { priceMinor: 100_000_00, rate: null, fee: 7_000_00 });
      check('в расчёте сделки партнёру уходит сумма, остальное нам',
        feeShares.closing === 7_000_00 && feeShares.listing === 43_000_00);
      await throws('сумма больше цены не принимается',
        () => setMandateTerms(halfMandate.id, { partner_fee_minor: 100_001_00 }), Invalid);
      await throws('сумма, которую не прочесть, — отказ, а не «пусто»',
        () => setMandateTerms(halfMandate.id, { partner_fee_minor: Number.NaN }), Invalid);
      await updateObject(half.id, { currency: 'USD' });
      check('сменилась валюта — сумма снята: 7000 сомов не стали долларами',
        (await partnerOffers([half.id])).get(half.id)?.named === false);

      // Главное условие: клиенту этих денег не видно.
      resetCookies();
      check('без входа витрина доли партнёра не отдаёт',
        (await partnerOffers([flat.id, half.id])).size === 0);
      const outsideAgent = await seedAgent(db, 'cobroke-colleague');
      await loginAs(db, outsideAgent);
      check('чужому агенту видно: он и есть тот, кто может привести клиента',
        (await partnerOffers([flat.id])).get(flat.id)?.rate === 15);
      await loginAs(db, anna);
    }

    // Агент агентства на сайте и без опубликованных объектов — клиент видит
    // всю команду. Без подтверждения агентства — нет.
    {
      const quiet = await seedAgent(db, 'quiet-agent');
      check('агент без объектов и без агентства на сайт не выходит',
        !(await catalogAgents()).some((a) => a.id === quiet));
      await db.prepare(`update agents set organization_id = (select organization_id from agents where id = ?), org_confirmed = 0 where id = ?`)
        .bind(anna, quiet).run();
      check('заявил агентство, но не подтверждён — не выходит',
        !(await catalogAgents()).some((a) => a.id === quiet));
      await db.prepare(`update agents set org_confirmed = 1 where id = ?`).bind(quiet).run();
      check('подтверждённый агент агентства виден и без объектов',
        (await catalogAgents()).some((a) => a.id === quiet && a.objects === 0));
    }

    // Неодобренного и заблокированного на сайте быть не должно.
    await db.prepare(`update agents set status = 'blocked' where id = ?`).bind(anna).run();
    check('заблокированного агента в списке нет',
      !(await catalogAgents()).some((a) => a.id === anna));
    check('и по прямой ссылке его нет', (await catalogAgentById(anna)) === null);
    await db.prepare(`update agents set status = 'approved' where id = ?`).bind(anna).run();

    // Агент без опубликованных объектов — не страница, а пустое обещание.
    const noObjects = await ensureAgentByEmail('bezobektov@example.kg', 'Безобъектов Агент');
    await db.prepare(`update agents set status = 'approved' where id = ?`)
      .bind(noObjects.id).run();
    check('агента без опубликованных объектов в списке нет',
      !(await catalogAgents()).some((a) => a.id === noObjects.id));
    check('и его страницы тоже нет', (await catalogAgentById(noObjects.id)) === null);

    // Валюты каталога — для подписи поля «цена до». Поле без валюты
    // оставляет человека гадать, вводить 800 или 70 000.
    // Черновику задаём ДРУГУЮ валюту: на одинаковой проверка проходила бы
    // и без фильтра по публикации — что и показала мутация.
    await db.prepare(`update objects set currency = 'KGS' where id = ?`)
      .bind(hidden.id).run();

    const money = await catalogCurrencies();
    check('валюты каталога берутся из опубликованных объектов',
      money.includes('USD'), money.join(', '));
    check('а валюта черновика в список не идёт',
      !money.includes('KGS'), money.join(', '));
    check('и без повторов', money.length === new Set(money).size, money.join(', '));

    // Объекты на странице агента — те же, что в каталоге, и только его.
    //
    // Чужой объект здесь обязан быть ОПУБЛИКОВАННЫМ: на черновике
    // проверка проходила бы и без фильтра по агенту, потому что черновика
    // в каталоге нет в принципе. Проверено мутацией — первая версия с
    // черновиком её не поймала.
    await loginAs(db, vera);
    const hersPublished = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'Чужая 7', price_minor: 2_200_000,
    });
    await createMandate({ object_id: hersPublished.id, kind: 'non_exclusive' });
    await publishObject(hersPublished.id);
    await loginAs(db, anna);

    const mine2 = await catalogPage({ agent: anna });
    check('на странице агента есть его объект',
      mine2.items.some((i) => i.id === shown.id));
    check('а объект коллеги — опубликованный — туда не попадает',
      mine2.items.every((i) => i.id !== hersPublished.id),
      mine2.items.map((i) => i.address).join(' | '));
    check('и в общем каталоге он при этом есть — значит дело в фильтре',
      (await catalogPage({})).items.some((i) => i.id === hersPublished.id));

    // Убираем за собой: дальше по прогону считаются объекты агентов, и
    // лишний объект Веры ломает счётчики. Правило простое — проверка не
    // должна менять то, на чём стоят соседние.
    await db.prepare('delete from mandates where object_id = ?')
      .bind(hersPublished.id).run();
    await db.prepare('delete from objects where id = ?').bind(hersPublished.id).run();

    // Неопубликованный объект агента не раскрывает.
    //
    // Проверять на `hidden` было бы самообманом: у него нет мандата, и
    // соединение пусто независимо от фильтра по публикации — проверка
    // проходила бы, даже если фильтр убрать. Поэтому заводим объект
    // С МАНДАТОМ, но без публикации: только так видно, что дело в
    // состоянии объекта, а не в отсутствии договора.
    const draftWithMandate = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'Черновиковая 1',
      price_minor: 1_500_000,
    });
    await createMandate({ object_id: draftWithMandate.id, kind: 'non_exclusive' });

    check('у черновика есть активный мандат — значит проверка не пустая',
      Boolean(await activeMandateOf(draftWithMandate.id)));
    check('но агента витрина по нему не отдаёт',
      (await catalogAgent(draftWithMandate.id)) === null);

    await updateProfile({ works_since: null, certificate_no: null });

    // -----------------------------------------------------------------
    // Фид для площадок
    // -----------------------------------------------------------------
    // Коннекторов к house.kg и lalafo нет: открытой документации по их
    // выгрузке не существует, и писать код к неизвестному формату — это
    // код, который выглядит готовым и рассыпается при встрече с
    // площадкой. Вместо этого постоянный адрес с файлом в общепринятом
    // формате: ссылку отдают площадке, дальше она читает сама.
    //
    // Фид уходит наружу целиком и навсегда. Забрать из него поле нельзя,
    // поэтому проверяется прежде всего состав, а не разметка.

    await updateObject(shown.id, {
      description: 'Светлая «трёшка» < 5 минут до парка & школы',
      photos: ['/photos/objects/x/y.jpg', 'https://чужой.хостинг/1.jpg'],
    });

    const feed = await feedXml('https://liberterra.kg');

    check('опубликованный объект в фиде есть', feed.includes(shown.id));
    check('черновика в фиде нет', !feed.includes(hidden.id));

    // То же, что и для витрины, но строже: здесь утечка необратима.
    check('в фиде нет ни агента, ни собственника, ни телефона',
      !feed.includes(anna) && !feed.includes('Собственник витрины')
      && !feed.includes('0555 12 13 14'));

    // Описание пишет человек, и «<» в нём — обычное дело. Без
    // экранирования одна скобка ломает весь файл, а не одно объявление.
    check('угловая скобка и амперсанд из описания экранированы',
      feed.includes('&lt; 5 минут') && feed.includes('&amp; школы')
      && !feed.includes('< 5 минут'));

    // Файл читает чужой сервер: «/photos/…» он не разрешит.
    check('свой снимок стал полным адресом',
      feed.includes('https://liberterra.kg/photos/objects/x/y.jpg'));
    check('чужая ссылка осталась как есть',
      feed.includes('https://чужой.хостинг/1.jpg'));

    // Тип сделки на языке площадки.
    check('продажа названа продажей', feed.includes('<type>продажа</type>'));
    check('вид объекта переведён', feed.includes('<category>квартира</category>'));

    // Телефон агентства. Витрина телефонов не отдаёт вовсе — там номера
    // собственников, — поэтому в фиде он один и общий, из настройки.
    //
    // Проверяется в обе стороны. Без настройки блок контакта не выводится
    // совсем: пустой <phone> хуже отсутствующего, площадка примет его за
    // настоящий, и по объявлению будут звонить в никуда.
    check('без настройки контакта в фиде нет',
      !feed.includes('<sales-agent>'));

    setEnv({ ...(env as unknown as Record<string, unknown>),
      FEED_PHONE: '0700 11 22 33', FEED_ORG: 'Liberterra' });
    const withPhone = await feedXml('https://liberterra.kg');

    check('телефон агентства попадает в фид',
      withPhone.includes('<phone>+996700112233</phone>'));
    check('номер приведён к международному виду',
      !withPhone.includes('0700 11 22 33'));
    check('название агентства рядом с телефоном',
      withPhone.includes('<organization>Liberterra</organization>'));

    // У агентства обычно две линии, и в объявлении полезны обе: по одной
    // не дозвонились — звонят по второй.
    setEnv({ ...(env as unknown as Record<string, unknown>),
      FEED_PHONE: '+996 505 804 402, +996 500 804 402', FEED_ORG: 'Liberterra' });
    const twoPhones = await feedXml('https://liberterra.kg');

    check('оба номера агентства в фиде',
      twoPhones.includes('<phone>+996505804402</phone>')
      && twoPhones.includes('<phone>+996500804402</phone>'));
    check('оба номера в одном контакте, а не в двух',
      twoPhones.split('<sales-agent>').length - 1
      === twoPhones.split('<offer ').length - 1);

    // Человек правит настройку руками: лишняя запятая, перенос строки и
    // повтор не должны ни ломать файл, ни плодить один номер дважды.
    setEnv({ ...(env as unknown as Record<string, unknown>),
      FEED_PHONE: '0505 804 402,\n, 0505804402 ; мусор', FEED_ORG: 'Liberterra' });
    const messy = await feedXml('https://liberterra.kg');

    check('повтор номера не удваивается, мусор отброшен',
      (messy.split('<phone>').length - 1) === (messy.split('<offer ').length - 1));

    // Мусор вместо номера — не номер. Лучше без контакта, чем с ломаным.
    setEnv({ ...(env as unknown as Record<string, unknown>), FEED_PHONE: '12' });
    check('непохожий на номер телефон в фид не идёт',
      !(await feedXml('https://liberterra.kg')).includes('<sales-agent>'));

    // Телефона собственника в фиде нет и при включённом контакте.
    setEnv({ ...(env as unknown as Record<string, unknown>),
      FEED_PHONE: '0700 11 22 33', FEED_ORG: 'Liberterra' });
    check('телефон собственника в фид не просочился',
      !(await feedXml('https://liberterra.kg')).includes('555121314'));

    // -----------------------------------------------------------------
    // Фид MHouse
    // -----------------------------------------------------------------
    // У площадки свой формат и свои справочники: значение не из списка
    // она не примет, а без обязательного поля не опубликует объявление.
    // Поэтому здесь проверяется не разметка, а отбор: уходит ли наружу
    // то, что площадка возьмёт, и остаётся ли дома то, что она отклонит.

    setEnv({ ...(env as unknown as Record<string, unknown>),
      FEED_PHONE: '0700 11 22 33', FEED_ORG: 'Liberterra' });

    const incomplete = await mhouseXml('https://liberterra.kg');
    check('без координат и серии квартира в фид MHouse не идёт',
      !incomplete.includes(shown.id));

    // Дозаполняем ровно то, чего требует площадка от квартиры.
    await updateObject(shown.id, {
      latitude: 42.819242, longitude: 74.619628,
      building_type: 'монолитный', serie: 'элитка',
      rooms: 3, area: 85.27, floor: 8, floors_total: 15,
    });

    const mhFull = await mhouseXml('https://liberterra.kg');
    check('заполненная квартира в фид MHouse идёт', mhFull.includes(shown.id));
    check('регион Бишкека подставлен по справочнику',
      mhFull.includes('<region>Чуйская область / Бишкек</region>'));
    // Координаты есть, но НЕ настоящие: наружу точка уходит смещённой на
    // постоянные 150–350 метров, иначе дом находится по булавке.
    check('координаты уходят смещёнными, а не настоящими',
      !mhFull.includes('<latitude>42.819242</latitude>')
      && !mhFull.includes('<longitude>74.619628</longitude>')
      && /<latitude>42\.8\d+<\/latitude>/.test(mhFull)
      && /<longitude>74\.6\d+<\/longitude>/.test(mhFull));
    check('номер дома на площадку не уходит', !mhFull.includes('<house-number>'));

    // АДРЕС НАРУЖУ — ориентир, и в описании номера дома тоже нет: прятать
    // поле и оставить тот же адрес строкой в тексте — значит не спрятать
    // ничего.
    await updateObject(shown.id, {
      landmark: 'Чүй / Турусбекова',
      description: 'Светлая квартира, Чүй 200, рядом парк. 78 кв.м, 3 комнаты.',
    });
    // Форма правки читает ориентир из карточки. Пока карточка его не
    // отдавала, поле было пустым, и любое сохранение стирало его в базе.
    check('карточка отдаёт ориентир форме правки',
      (await objectCard(shown.id))?.landmark === 'Чүй / Турусбекова');
    const mhPlace = await mhouseXml('https://liberterra.kg');
    check('на площадку уходит ориентир, а не адрес',
      mhPlace.includes('<address>Чүй / Турусбекова</address>')
      && !mhPlace.includes('<address>Чүй 200</address>'),
      mhPlace.slice(mhPlace.indexOf('<address>'), mhPlace.indexOf('<address>') + 60));
    check('номер дома вычищен и из описания',
      !/Чүй\s*200/.test(mhPlace));
    check('а площадь и комнаты в описании остались',
      mhPlace.includes('78 кв.м') && mhPlace.includes('3 комнаты'));

    const openPage = (await catalogPage({})).items.find((i) => i.id === shown.id);
    check('и в публичном каталоге вместо адреса ориентир',
      openPage?.address === 'Чүй / Турусбекова', String(openPage?.address));

    // Избранное посетителя: идентификаторы приходят из браузера, то есть
    // снаружи, и ничего не доказывают — выдача остаётся витринной.
    const favPicked = await catalogByIds([hidden.id, shown.id, 'выдуманный-id']);
    check('избранное отдаёт только опубликованные объекты',
      favPicked.length === 1 && favPicked[0].id === shown.id,
      favPicked.map((i) => i.id).join(' | '));
    check('и в избранном адрес тоже скрыт за ориентиром',
      favPicked[0]?.address === 'Чүй / Турусбекова');
    check('порядок избранного — тот, в котором его прислали',
      (await catalogByIds([shown.id, shown.id])).length === 2);
    check('серия и тип дома на языке площадки',
      mhFull.includes('<serie>элитка</serie>')
      && mhFull.includes('<building-type>монолитный</building-type>'));
    // Микрорайон площадки — это наш район. Отдельного поля в карточке
    // нет, и значение берётся из того единственного, которое агент
    // заполняет: иначе два поля разошлись бы в первую же правку.
    check('микрорайон уходит в фид из нашего района',
      mhFull.includes('<micro-district>Центр</micro-district>'));

    check('контакт MHouse называет имя и роль подающего',
      mhFull.includes('<owner-type>агент</owner-type>')
      && mhFull.includes('<name>Liberterra</name>'));

    // Главное правило витрины держится и здесь: фид уходит наружу
    // навсегда, и собственник в нём невозможен.
    check('в фиде MHouse нет ни агента, ни собственника, ни его телефона',
      !mhFull.includes(anna) && !mhFull.includes('Собственник витрины')
      && !mhFull.includes('555121314'));

    // Выгрузка берёт вид коммерции ИЗ НАШЕГО кода, а не из отдельного
    // поля: иначе агенту пришлось бы отвечать на один вопрос дважды, а
    // двум ответам — расходиться.
    const shop = await createObject({
      kind: 'commercial', subkind: 'catering', deal_type: 'rent',
      address: 'Общепитная 2', price_minor: 4_000_000, area: 120,
      latitude: 42.87, longitude: 74.6, region: 'Бишкек',
      rental_term: 'на долгий срок',
      description: 'Помещение под кафе', photos: ['/photos/c.jpg'],
    });
    await createMandate({ object_id: shop.id, kind: 'non_exclusive' });
    await publishObject(shop.id);

    const withShop = await mhouseXml('https://liberterra.kg');
    check('коммерческое помещение уходит в фид MHouse', withShop.includes(shop.id));
    check('и вид коммерции в нём выведен из нашего кода',
      withShop.includes('<commercial-type>рестораны, кафе, общепит</commercial-type>'));
    // Без точного вида площадка объявление не возьмёт — и кабинет сообщает
    // об этом ТЕМ ЖЕ missingFields, которым строится фид.
    check('карточка не жалуется на вид коммерции, когда он указан',
      !missingFields({
        ...shop, photos: ['/photos/c.jpg'], subkind: 'catering',
      }).includes('вид коммерции'));
    check('а без него — жалуется',
      missingFields({
        ...shop, photos: ['/photos/c.jpg'], subkind: null, commercial_type: null,
      }).includes('вид коммерции'));
    await withdrawObject(shop.id);

    // Значение не из справочника площадка не примет. Пропустить такое
    // поле — потерять объявление целиком, поэтому оно и не выводится.
    await updateObject(shown.id, { serie: 'какая-то своя серия' });
    const bogus = await mhouseXml('https://liberterra.kg');
    check('выдуманная серия не уходит в фид и уносит объявление с собой',
      !bogus.includes('какая-то своя серия') && !bogus.includes(shown.id));
    await updateObject(shown.id, { serie: 'элитка' });

    // Аренда без срока — отказ площадки, и объявление остаётся дома.
    const rentNoTerm = await createObject({
      kind: 'flat', deal_type: 'rent', address: 'Арендная 3',
      price_minor: 3_500_000, rooms: 1, area: 40, floor: 2, floors_total: 9,
      latitude: 42.8, longitude: 74.6,
      building_type: 'панельный', serie: '105 серия',
      description: 'Сдаётся', photos: ['/photos/a.jpg'],
    });
    await createMandate({ object_id: rentNoTerm.id, kind: 'non_exclusive' });
    await publishObject(rentNoTerm.id);
    check('аренда без срока в фид MHouse не идёт',
      !(await mhouseXml('https://liberterra.kg')).includes(rentNoTerm.id));

    // ТО ЖЕ САМОЕ в списке объектов. Карточка и фид про пробел знали, а
    // список молчал: объявление стояло опубликованным, и ничто не
    // говорило, что на площадку оно не поехало. Отметку в строке считает
    // тот же missingFields, и сходиться она обязана с фидом.
    const gapsOf = async (id: string) =>
      (await objectList({ state: 'published' })).rows
        .find((r) => r.id === id)?.feed_gaps ?? null;

    check('список говорит, чего объявлению не хватает для площадки',
      (await gapsOf(rentNoTerm.id))?.includes('срок аренды') === true,
      JSON.stringify(await gapsOf(rentNoTerm.id)));

    await updateObject(rentNoTerm.id, { rental_term: 'на долгий срок' });
    check('а когда хватает — не говорит ничего',
      (await gapsOf(rentNoTerm.id))?.length === 0,
      JSON.stringify(await gapsOf(rentNoTerm.id)));

    const withTerm = await mhouseXml('https://liberterra.kg');
    check('со сроком аренда уходит в фид',
      withTerm.includes(rentNoTerm.id)
      && withTerm.includes('<rental-term>на долгий срок</rental-term>'));

    // ПРИВЕЗЁННОЕ С ПЛОЩАДКИ НАЗАД НЕ УХОДИТ. Объявление, перенесённое
    // импортом, на house.kg уже стоит: выгрузи его обратно — и у
    // агентства будет две копии одного объявления. Решение владельца,
    // 21.12.2026.
    const broughtIn = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'Привезённая 4',
      price_minor: 9_000_000, rooms: 2, area: 60, floor: 3, floors_total: 9,
      latitude: 42.85, longitude: 74.61,
      building_type: 'кирпичный', serie: 'элитка',
      description: 'Перенесено с площадки', photos: ['/photos/i.jpg'],
      source: HOUSE_SOURCE,
    });
    await createMandate({ object_id: broughtIn.id, kind: 'non_exclusive' });
    await publishObject(broughtIn.id);

    check('привезённое с house.kg в фид не уходит',
      !(await mhouseXml('https://liberterra.kg')).includes(broughtIn.id));
    // Пробелов у такой карточки нет — и в этом всё дело: по одному
    // missingFields кабинет сказал бы «объявление уйдёт на площадки», а
    // оно не уйдёт, и закрывать агенту нечего.
    check('и дело не в пробелах: их нет',
      missingFields({ ...broughtIn, photos: ['/photos/i.jpg'] }).length === 0,
      JSON.stringify(missingFields({ ...broughtIn, photos: ['/photos/i.jpg'] })));
    check('список говорит «уже на house.kg», а не «не хватает»',
      (await objectList({ state: 'published' })).rows
        .find((r) => r.id === broughtIn.id && r.feed_gaps.length === 0)?.on_house === true);
    check('а заведённое руками остаётся в фиде',
      (await mhouseXml('https://liberterra.kg')).includes(rentNoTerm.id));
    // Убираем за собой совсем, а не в архив: дальше в наборе есть
    // проверка переноса, и она ищет привезённую карточку запросом по
    // источнику — чужая строка с тем же источником сбивает её с толку.
    await withdrawObject(broughtIn.id);
    await deleteObject(broughtIn.id);

    // Без контакта площадка не примет ни одного объявления: фид пустой.
    setEnv({ ...(env as unknown as Record<string, unknown>), FEED_PHONE: '' });
    const noAgent = await mhouseXml('https://liberterra.kg');
    check('без телефона агентства фид MHouse пуст',
      !noAgent.includes('<offer ') && noAgent.includes('</realty-feed>'));

    setEnv(env as unknown as Record<string, unknown>);

    // -----------------------------------------------------------------
    // Город
    // -----------------------------------------------------------------
    // Раньше города не было вовсе: в выгрузке он подставлялся константой
    // «Бишкек». Это держалось ровно до первого объекта из другого города
    // — и тот молча уехал бы в фид как бишкекский.

    const osh = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'Ленина 10', city: 'Ош',
      rooms: 2, area: 50, price_minor: 3_000_000,
    });
    await createMandate({ object_id: osh.id, kind: 'non_exclusive' });
    await publishObject(osh.id);

    const cities = await feedXml('https://liberterra.kg');
    check('город объекта попадает в фид',
      cities.includes('<locality-name>Ош</locality-name>'));
    check('бишкекский объект остался бишкекским',
      cities.includes('<locality-name>Бишкек</locality-name>'));

    check('объект без города считается бишкекским',
      (await createObject({
        kind: 'flat', deal_type: 'sale', address: 'Безгорода 1',
        price_minor: 1_000_000,
      })).city === 'Бишкек');

    // Город ищется наравне с адресом: иначе «Ош» в поиске не находит
    // ошских объектов, хотя город у них записан.
    check('объект находится по городу',
      (await catalogPage({ q: 'ош' })).items.some((i) => i.id === osh.id));

    // Правка города пересобирает текст поиска. Без этого объект остался
    // бы находиться по прежнему городу и не находился по новому.
    await updateObject(osh.id, { city: 'Джалал-Абад' });
    check('после переезда находится по новому городу',
      (await catalogPage({ q: 'джалал' })).items.some((i) => i.id === osh.id));
    check('и больше не находится по прежнему',
      !(await catalogPage({ q: 'ош' })).items.some((i) => i.id === osh.id));

    // Пустой город — не «без города», а Бишкек: колонка обязательная, и
    // пустая строка означала бы объект без города в выгрузке.
    await updateObject(osh.id, { city: '   ' });
    check('пустой город при правке становится Бишкеком',
      (await catalogObject(osh.id))?.city === 'Бишкек');

    // Фильтр по городу. Показывается он, только когда городов больше
    // одного, и решает это сам список: выбор из одного пункта ничего не
    // решает, а место на пульте занимает.
    //
    // Город возвращаем: проверка выше нарочно сделала его бишкекским.
    await updateObject(osh.id, { city: 'Ош' });

    const cityList = await catalogCities();
    check('города витрины — те, что есть у опубликованных объектов',
      cityList.includes('Ош') && cityList.includes('Бишкек'));

    const onlyOsh = await catalogPage({ city: 'Ош' });
    check('фильтр по городу отбирает только его объекты',
      onlyOsh.items.length > 0 && onlyOsh.items.every((i) => i.city === 'Ош'));
    check('бишкекские при этом не попадают',
      !onlyOsh.items.some((i) => i.id === shown.id));

    // Счётчик на кнопке «Найти» обязан считать то же, что покажет список.
    check('счётчик согласен с выдачей',
      (await catalogCount({ city: 'Ош' })) === onlyOsh.total);

    check('без фильтра видны все города',
      (await catalogPage({})).items.some((i) => i.city === 'Ош')
      && (await catalogPage({})).items.some((i) => i.city === 'Бишкек'));

    // Подселение: вкладка каталога стоит на этом счётчике и появляется,
    // только когда за ней что-то есть. Пустая вкладка обманет человека
    // так же, как район без объектов.
    {
      check('пока комнат нет — вкладки подселения нет',
        (await catalogCount({ deal: 'rent', kind: 'room' })) === 0);

      const shared = await createObject({
        kind: 'room', deal_type: 'rent', address: 'Асанбай, комната',
        zone: 'Асанбай', price_minor: 12_000_00, currency: 'KGS',
      });
      await createMandate({ object_id: shared.id, kind: 'non_exclusive' });

      check('черновик вкладки не поднимает — она обещала бы пустое',
        (await catalogCount({ deal: 'rent', kind: 'room' })) === 0);

      await publishObject(shared.id);
      check('опубликованная комната вкладку поднимает',
        (await catalogCount({ deal: 'rent', kind: 'room' })) === 1);

      // Счётчик считается БЕЗ прочих фильтров: иначе вкладка пропадала бы
      // при сужении поиска, и человек решил бы, что раздел убрали.
      check('и не зависит от того, что выбрано в фильтрах',
        (await catalogCount({ deal: 'rent', kind: 'room' })) === 1);

      check('продажа комнату в подселение не считает',
        (await catalogCount({ deal: 'sale', kind: 'room' })) === 0);
      check('и выдача вкладки отдаёт именно её',
        (await catalogPage({ deal: 'rent', kind: 'room' }))
          .items.every((i) => i.id === shared.id));

      await db.prepare('delete from mandates where object_id = ?').bind(shared.id).run();
      await db.prepare('delete from objects where id = ?').bind(shared.id).run();
    }

    // Разбор адреса страницы. Без этого фильтр мог бы работать в базе и
    // при этом теряться по дороге от ссылки до запроса — ровно так и
    // прошла молча мутация «город теряется при разборе».
    const parsed = parseCatalogFilters({ city: 'Ош', kind: 'flat', rooms: '2' });
    check('город читается из адреса страницы', parsed.city === 'Ош');
    check('город переживает сборку ссылки обратно',
      catalogHref('ru', parsed, 1).includes('city=%D0%9E%D1%88'));
    // Город ОДИН, без прочих полей: иначе проверка истинна и без него —
    // ровно так мутация «город не считается фильтром» и прошла молча.
    check('один только город уже считается фильтром',
      hasAnyFilter(parseCatalogFilters({ city: 'Ош' })));
    check('пустой город за фильтр не считается',
      parseCatalogFilters({ city: '  ' }).city === null
      && !hasAnyFilter(parseCatalogFilters({ city: '  ' })));

    // Районы считаются по выбранному городу. Иначе «Центр» складывал бы
    // центр Бишкека с центром Оша в одно число, а нажатие на него
    // приводило бы в список из двух разных городов — прямая ложь в цифре.
    //
    // У обоих объектов зона «Центр» нарочно: совпадение названий районов
    // в разных городах — обычное дело, и именно на нём ошибка и вылезает.
    await updateObject(osh.id, { zone: 'Центр' });

    const allZones = await catalogZoneCounts(null, null);
    const oshZones = await catalogZoneCounts(null, 'Ош');
    const bishkekZones = await catalogZoneCounts(null, 'Бишкек');

    const centre = (list: Array<{ zone: string; n: number }>) =>
      list.find((z) => z.zone === 'Центр')?.n ?? 0;

    check('без города Центр считает оба города',
      centre(allZones) === centre(oshZones) + centre(bishkekZones)
      && centre(allZones) > centre(oshZones));
    check('с городом Центр считает только его',
      centre(oshZones) === 1);
    check('чужой район в чужом городе не появляется',
      !oshZones.some((z) => z.zone === 'Чүй'));

    // -----------------------------------------------------------------
    // Карточка агента: стаж, сертификат, аватарка
    // -----------------------------------------------------------------
    // Эти поля видит КЛИЕНТ, и потому сертификат устроен как агентство:
    // агент заявляет, админ сверяет. Непроверенное утверждение от имени
    // агентства — обман, даже если агент не хотел обманывать.

    await loginAs(db, vera);
    await updateProfile({ works_since: 2019, certificate_no: 'КР-12345' });

    const veraCard = await getAgent(vera);
    check('стаж хранится годом начала, а не числом лет',
      veraCard?.works_since === 2019);
    check('номер сертификата записан', veraCard?.certificate_no === 'КР-12345');
    check('но не подтверждён сам собой', veraCard?.certificate_confirmed === 0);

    // Год из будущего — не стаж, а опечатка.
    await throws('год начала из будущего отвергается',
      () => updateProfile({ works_since: new Date().getUTCFullYear() + 1 }), Invalid);
    await throws('год до 1990 отвергается',
      () => updateProfile({ works_since: 1980 }), Invalid);

    // Подтверждает только админ.
    await throws('агент не подтверждает свой сертификат сам',
      () => confirmAgentCertificate(vera, true), Forbidden);

    await loginAs(db, anna);
    await confirmAgentCertificate(vera, true);
    check('админ подтверждает сертификат',
      (await getAgent(vera))?.certificate_confirmed === 1);

    // ГЛАВНОЕ. Порядок обходится в два приёма: вписать настоящий номер,
    // дождаться отметки, подменить на любой другой — и остаться с
    // галочкой. Смена номера обязана сбрасывать подтверждение.
    await loginAs(db, vera);
    await updateProfile({ certificate_no: 'КР-99999' });
    const reclaimed = await getAgent(vera);
    check('смена номера сбрасывает подтверждение',
      reclaimed?.certificate_no === 'КР-99999'
      && reclaimed?.certificate_confirmed === 0,
      `подтверждение осталось ${reclaimed?.certificate_confirmed}`);

    // Пустое поле подтверждать нечего: иначе отметка повиснет на пустоте,
    // а номер впишут потом.
    await updateProfile({ certificate_no: null });
    await loginAs(db, anna);
    await throws('пустой сертификат не подтверждается',
      () => confirmAgentCertificate(vera, true), Invalid);

    // Аватарка. Ключ детерминированный: новая затирает старую, а не
    // копится рядом.
    await loginAs(db, vera);
    const avaJpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])]);
    const ava = await putAvatar(avaJpeg);
    check('аватарка лежит по имени агента', ava.key === `avatars/${vera}.jpg`);
    check('ключ записан в карточку агента',
      (await getAgent(vera))?.avatar_key === ava.key);
    check('аватарка отдаётся посетителю',
      (await readPhoto(ava.key))?.type === 'image/jpeg');

    const avaPng = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])]);
    const ava2 = await putAvatar(avaPng);
    check('другой формат не плодит вторую аватарку',
      ava2.key === `avatars/${vera}.png`
      && (await readPhoto(ava.key)) === null);

    await throws('не-картинка аватаркой не становится',
      () => putAvatar(new Blob(['<?php ?>'])), Invalid);

    await deleteAvatar();
    check('аватарка убирается и из хранилища, и из карточки',
      (await readPhoto(ava2.key)) === null
      && (await getAgent(vera))?.avatar_key === null);

    await loginAs(db, anna);

    // -----------------------------------------------------------------
    // Привязка Telegram агентом самостоятельно
    // -----------------------------------------------------------------
    // Раньше telegram_id проставлял админ по присланному номеру — и верил
    // человеку на слово: проверить, чей это номер, было нечем. Теперь
    // идентификатор приходит от Telegram, а не от человека.

    await loginAs(db, vera);
    setEnv({ ...(env as unknown as Record<string, unknown>),
      TELEGRAM_BOT_USERNAME: '@liberterra_bot' });

    const link = await startTelegramLink();
    check('ссылка ведёт к боту и несёт код',
      link.url.startsWith('https://t.me/liberterra_bot?start=')
      && link.url.length > 'https://t.me/liberterra_bot?start='.length + 32);
    const code = link.url.split('start=')[1];

    // Кода в базе нет — только его отпечаток. Утечка таблицы не даёт
    // привязать чужой Telegram, ровно как при входе по почте.
    const storedCode = await db.prepare(
      'select code_hash from telegram_links where agent_id = ?',
    ).bind(vera).first<{ code_hash: string }>();
    check('в базе лежит отпечаток, а не сам код',
      storedCode !== null && storedCode.code_hash !== code);

    // Бот не настроен — честный отказ, а не ссылка в никуда.
    setEnv({ ...(env as unknown as Record<string, unknown>), TELEGRAM_BOT_USERNAME: '' });
    await throws('без настроенного бота ссылка не выдаётся',
      () => startTelegramLink(), Invalid);
    setEnv({ ...(env as unknown as Record<string, unknown>),
      TELEGRAM_BOT_USERNAME: 'liberterra_bot' });

    // Главное: код привязывает ТОГО агента, который его запросил, а не
    // того, кто прислал сообщение.
    await completeTelegramLink(code, 777000111);
    check('привязался агент, запросивший код',
      (await getAgent(vera))?.telegram_id === 777000111);

    // Одноразовость. Повтор — отказ, а не вторая привязка.
    await throws('код срабатывает один раз',
      () => completeTelegramLink(code, 777000222), Forbidden);
    check('повтор ничего не переписал',
      (await getAgent(vera))?.telegram_id === 777000111);

    await throws('выдуманный код не привязывает',
      () => completeTelegramLink('не-код', 777000333), Forbidden);

    // Один Telegram — один агент. Иначе напоминания двух агентов пришли бы
    // в один чат, и неясно, чьи именно.
    await loginAs(db, anna);
    const annaLink = await startTelegramLink();
    await throws('чужой Telegram не привязать вторым',
      () => completeTelegramLink(annaLink.url.split('start=')[1], 777000111), Conflict);

    // Протухший код. Срок короткий намеренно: код уходит в чат.
    const stale = await startTelegramLink();
    await db.prepare(
      `update telegram_links set expires_at = ? where used_at is null and agent_id = ?`,
    ).bind('2000-01-01T00:00:00.000Z', anna).run();
    await throws('протухший код не привязывает',
      () => completeTelegramLink(stale.url.split('start=')[1], 777000444), Forbidden);

    check('уборка уносит протухшие коды',
      (await sweepTelegramLinks()) > 0);

    // Отвязка. Без неё единственным выходом был бы админ — то есть ровно
    // то, от чего уходили.
    await loginAs(db, vera);
    await unlinkTelegram();
    check('агент отвязывает свой Telegram',
      (await getAgent(vera))?.telegram_id === null);

    // Привязка — то же право, что и правка своей карточки: ожидающему
    // одобрения напоминания нужны с первого дня, а одобрения можно ждать
    // сутки. Заблокированному закрыто всё.
    await loginAs(db, newcomer.id);
    const pendingLink = await startTelegramLink();
    await completeTelegramLink(pendingLink.url.split('start=')[1], 777000555);
    check('ожидающий одобрения тоже может привязать',
      (await getAgent(newcomer.id))?.telegram_id === 777000555);
    await unlinkTelegram();

    await db.prepare(`update agents set status = 'blocked' where id = ?`)
      .bind(newcomer.id).run();
    await throws('заблокированный Telegram не привязывает',
      () => startTelegramLink(), Forbidden);
    await db.prepare(`update agents set status = 'pending' where id = ?`)
      .bind(newcomer.id).run();

    // -----------------------------------------------------------------
    // Обработчик бота: подлинность запроса
    // -----------------------------------------------------------------
    // Это граница безопасности всей затеи. Маршрут открыт в интернет и
    // входа не спрашивает — спрашивать нечего, запрос приходит от
    // Telegram. Кто угодно мог бы прислать «/start <чужой код>» со своим
    // идентификатором и забрать чужие напоминания. Единственное, что это
    // останавливает, — секретный заголовок.
    const update = (text: string, fromId: number) => JSON.stringify({
      message: { text, from: { id: fromId }, chat: { id: fromId } },
    });
    const hit = (body: string, header?: string) => telegramWebhook(new Request(
      'https://liberterra.kg/api/telegram/webhook',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(header === undefined ? {} : { 'x-telegram-bot-api-secret-token': header }),
        },
        body,
      },
    ));

    await loginAs(db, vera);
    const viaBot = (await startTelegramLink()).url.split('start=')[1];

    // Секрет не задан — маршрут отключён целиком. Открытый обработчик
    // хуже неработающей привязки: неработающую видно сразу.
    delete (process.env as Record<string, string | undefined>).TELEGRAM_WEBHOOK_SECRET;
    check('без секрета обработчик отключён',
      (await hit(update(`/start ${viaBot}`, 777111000))).status === 503);
    check('и ничего не привязал',
      (await getAgent(vera))?.telegram_id === null);

    process.env.TELEGRAM_WEBHOOK_SECRET = 'настоящий-секрет';

    check('без заголовка — отказ',
      (await hit(update(`/start ${viaBot}`, 777111000))).status === 401);
    check('с чужим секретом — отказ',
      (await hit(update(`/start ${viaBot}`, 777111000), 'подделка')).status === 401);
    check('после отказов привязки нет',
      (await getAgent(vera))?.telegram_id === null);

    // С верным секретом — привязка проходит.
    check('с верным секретом обработчик отвечает 200',
      (await hit(update(`/start ${viaBot}`, 777111000), 'настоящий-секрет')).status === 200);
    check('привязка состоялась',
      (await getAgent(vera))?.telegram_id === 777111000);

    // Остальные сообщения боту — не ошибка: он служебный, а не
    // собеседник. Отвечаем 200, иначе Telegram повторял бы обновление
    // бесконечно.
    check('постороннее сообщение не роняет обработчик',
      (await hit(update('привет', 777111000), 'настоящий-секрет')).status === 200);
    check('мусор вместо тела тоже',
      (await hit('не json', 'настоящий-секрет')).status === 200);

    // -----------------------------------------------------------------
    // Поддержка через бота
    // -----------------------------------------------------------------
    // Человек пишет боту — сообщение получает администратор; админ
    // отвечает на него — ответ возвращается человеку. Это единственное,
    // что бот умеет сверх привязки, и единственный способ написать
    // площадке, не заводя кабинет.
    //
    // Получатели берутся из базы по роли, а не из настройки с числом:
    // админов может быть двое, и смена админа не должна требовать
    // выкладки.
    const supportAdmin = await seedAgent(db, 'support-admin', 'admin');
    const ADMIN_TG = 555000111;
    const GUEST_TG = 777222000;
    await db.prepare('update agents set telegram_id = ? where id = ?')
      .bind(ADMIN_TG, supportAdmin).run();

    check('обращение получает админ с привязанным Telegram',
      (await supportAdminIds()).includes(ADMIN_TG));

    await db.prepare("update agents set status = 'blocked' where id = ?")
      .bind(supportAdmin).run();
    check('заблокированный админ обращений не получает',
      !(await supportAdminIds()).includes(ADMIN_TG));
    await db.prepare("update agents set status = 'approved' where id = ?")
      .bind(supportAdmin).run();

    await db.prepare('update agents set telegram_id = null where id = ?')
      .bind(supportAdmin).run();
    check('админ без привязки в получатели не попадает',
      !(await supportAdminIds()).includes(ADMIN_TG));
    await db.prepare('update agents set telegram_id = ? where id = ?')
      .bind(ADMIN_TG, supportAdmin).run();

    // Перехват обращений к Telegram: проверяем не «не упало», а что
    // именно ушло и кому.
    type Call = { method: string; body: Record<string, unknown> };
    const toTelegram: Call[] = [];
    const realFetch = globalThis.fetch;
    process.env.TELEGRAM_BOT_TOKEN = 'тест-токен';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('api.telegram.org')) {
        toTelegram.push({
          method: url.split('/').pop() ?? '',
          body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
        });
        return new Response('{"ok":true}', { status: 200 });
      }
      return realFetch(input, init);
    }) as typeof fetch;

    const said = (text: string, fromId: number, extra: Record<string, unknown> = {}) =>
      JSON.stringify({
        message: {
          message_id: 42, text, from: { id: fromId, first_name: 'Гость' },
          chat: { id: fromId, type: 'private' }, ...extra,
        },
      });

    await hit(said('не открывается объявление', GUEST_TG), 'настоящий-секрет');

    const head = toTelegram.find((c) => c.method === 'sendMessage'
      && c.body.chat_id === ADMIN_TG);
    check('обращение ушло администратору', Boolean(head));
    check('в шапке — кто пишет, а не само обращение: текст идёт копией',
      String(head?.body.text).includes('Гость')
      && !String(head?.body.text).includes('не открывается'));
    check('в шапке стоит метка, по которой ответ найдёт человека',
      String(head?.body.text).includes(`support_user_id:${GUEST_TG}`));
    check('само сообщение ушло копией, со снимками и голосовыми',
      toTelegram.some((c) => c.method === 'copyMessage'
        && c.body.chat_id === ADMIN_TG && c.body.from_chat_id === GUEST_TG));
    check('человеку подтвердили приём',
      toTelegram.some((c) => c.method === 'sendMessage' && c.body.chat_id === GUEST_TG
        && String(c.body.text).startsWith('✅')));

    /* НОМЕР СПРАШИВАЕТСЯ СРАЗУ.
       Переписка в боте жива, пока человек в неё заходит. Закроет — и
       связи с ним нет: Telegram номера боту не отдаёт, ника может не
       быть, а имя «Гость» ничего не ищет. Так и вышло 25 декабря. */
    const ask = toTelegram.find((c) => c.method === 'sendMessage'
      && c.body.chat_id === GUEST_TG);
    check('у человека просят номер кнопкой, а не словами',
      (ask?.body.reply_markup as { keyboard?: { request_contact?: boolean }[][] })
        ?.keyboard?.[0]?.[0]?.request_contact === true);

    // Номер приходит ОТДЕЛЬНЫМ сообщением, позже текста. Без памяти
    // заявка завелась бы с номером и без единого слова о том, что
    // человеку нужно.
    toTelegram.length = 0;
    await hit(JSON.stringify({
      message: {
        message_id: 43, from: { id: GUEST_TG, first_name: 'Гость' },
        chat: { id: GUEST_TG, type: 'private' },
        contact: { phone_number: '+996700112233', first_name: 'Гость', user_id: GUEST_TG },
      },
    }), 'настоящий-секрет');

    const fromBot = await db.prepare(
      "select name, phone, wishes, source, status, agent_id from requests where source = 'telegram-бот'",
    ).all();
    const row = fromBot.results?.[0] as Record<string, unknown> | undefined;
    check('заявка завелась в общей ленте', Boolean(row));
    check('в заявке стоит номер', String(row?.phone).includes('700112233'));
    check('текст обращения не потерялся между сообщением и номером',
      String(row?.wishes).includes('не открывается'));
    check('заявка ничья, пока её не взяли', row?.agent_id === null);
    check('записка о тексте стёрта вместе с заведением заявки',
      ((await db.prepare('select count(*) as n from bot_pending').first()) as { n: number })
        .n === 0);
    check('человеку сказали, что записали',
      toTelegram.some((c) => c.method === 'sendMessage' && c.body.chat_id === GUEST_TG
        && String(c.body.text).includes('Записали')));
    check('администратору пришёл номер',
      toTelegram.some((c) => c.method === 'sendMessage' && c.body.chat_id === ADMIN_TG
        && String(c.body.text).includes('700112233')));

    /* ЧУЖАЯ КАРТОЧКА — НЕ ЗАЯВКА. Переслать контакт друга проще
       простого, а это номер человека, который нам не писал и согласия
       не давал. */
    toTelegram.length = 0;
    await hit(JSON.stringify({
      message: {
        message_id: 44, from: { id: GUEST_TG, first_name: 'Гость' },
        chat: { id: GUEST_TG, type: 'private' },
        contact: { phone_number: '+996700999888', first_name: 'Чужой', user_id: 999777 },
      },
    }), 'настоящий-секрет');
    check('чужой контакт в базу не попадает',
      ((await db.prepare(
        "select count(*) as n from requests where phone_normalized like '%700999888%'",
      ).first()) as { n: number }).n === 0);
    check('и человеку объяснили, почему',
      toTelegram.some((c) => c.method === 'sendMessage' && c.body.chat_id === GUEST_TG
        && String(c.body.text).includes('чужой контакт')));

    // Ответ администратора. Узнаётся по метке в сообщении, на которое он
    // отвечает: пересылка от человека со скрытым профилем приходит
    // обезличенной, и отправителя в ней нет.
    toTelegram.length = 0;
    await hit(said('Уже чиним, извините', ADMIN_TG, {
      reply_to_message: { text: `🆘 Обращение\nsupport_user_id:${GUEST_TG}` },
    }), 'настоящий-секрет');

    check('ответ админа вернулся человеку',
      toTelegram.some((c) => c.method === 'copyMessage'
        && c.body.chat_id === GUEST_TG && c.body.from_chat_id === ADMIN_TG));
    check('ответ уходит копией, а не пересылкой из личного чата админа',
      !toTelegram.some((c) => c.method === 'forwardMessage'));

    // Ответ админа НЕ должен уйти в поддержку как новое обращение —
    // иначе администратор переписывался бы сам с собой.
    check('ответ админа обращением не становится',
      !toTelegram.some((c) => c.method === 'sendMessage'
        && String(c.body.text).includes('support_user_id:')));

    // В группе бот молчит: поддержка — разговор один на один, и
    // пересылать админу всё, что пишут в общем чате, нельзя.
    toTelegram.length = 0;
    await hit(JSON.stringify({
      message: {
        message_id: 7, text: 'всем привет', from: { id: GUEST_TG },
        chat: { id: -1001236863486, type: 'supergroup' },
      },
    }), 'настоящий-секрет');
    check('из группы в поддержку ничего не уходит', toTelegram.length === 0);

    // Промах по кнопке — не обращение: «/start» без кода и чужие команды
    // админа не беспокоят.
    toTelegram.length = 0;
    await hit(said('/start', GUEST_TG), 'настоящий-секрет');
    check('команда администратору не пересылается',
      !toTelegram.some((c) => c.body.chat_id === ADMIN_TG));
    check('но человек получает подсказку',
      toTelegram.some((c) => c.method === 'sendMessage' && c.body.chat_id === GUEST_TG));

    // Писать некому — честный отказ, а не молчаливое «принято».
    await db.prepare('update agents set telegram_id = null where id = ?')
      .bind(supportAdmin).run();
    toTelegram.length = 0;
    await hit(said('есть кто живой?', GUEST_TG), 'настоящий-секрет');
    check('без админов с Telegram человеку говорят прямо',
      toTelegram.some((c) => c.method === 'sendMessage' && c.body.chat_id === GUEST_TG
        && String(c.body.text).includes('недоступна')));

    globalThis.fetch = realFetch;
    delete (process.env as Record<string, string | undefined>).TELEGRAM_BOT_TOKEN;
    await db.prepare('delete from agents where id = ?').bind(supportAdmin).run();

    await loginAs(db, vera);
    await unlinkTelegram();

    await loginAs(db, anna);
    setEnv(env as unknown as Record<string, unknown>);

    // География: регион → город → район. Три уровня нужны не ради
    // стройности, а потому что так спрашивает человек и потому что
    // площадка задумана шире одной области.
    check('регионы перечислены', regions().length > 1);
    check('город знает свой регион', regionOf('Бишкек') === 'Чуйская область');
    check('город вне словаря региона не выдумывает', regionOf('Ташкент') === null);
    check('у региона есть города', citiesOf('Иссык-Кульская область').includes('Каракол'));
    check('без региона города всех регионов', citiesOf(null).includes('Ош'));

    check('у Бишкека районы перечислены', zonesOf('Бишкек').length > 0);
    check('у города без списка его нет, и это не сбой', zonesOf('Ош').length === 0);
    check('пустой город районов не получает',
      zonesOf(null).length === 0 && zonesOf('').length === 0);

    // Названия в списке обязаны совпадать с тем, что агенты пишут в поле
    // зоны: иначе выбор района в поиске не найдёт ни одного объекта.
    const bishkek = zonesOf('Бишкек');
    check('в списке есть Центр — та же зона, что у объектов витрины',
      bishkek.includes('Центр'));
    check('микрорайоны в списке есть, и они первые',
      bishkek[0] === '3 микрорайон' && bishkek.includes('6 микрорайон'));

    // Номер микрорайона пишут тремя способами, и каждый обязан найтись:
    // человек не должен угадывать, как его записали в карточке.
    check('«6 мкр», «6 м-н» и «6 микрорайон» — одно место',
      zoneMatch('6 микрорайон', '6 мкр') && zoneMatch('6 микрорайон', '6 м-н')
      && zoneMatch('6 микрорайон', '6микрорайон'));
    check('недописанный «12 мик» уже находит район',
      zoneMatch('12 микрорайон', '12 мик') && !zoneMatch('11 микрорайон', '12 мик'));
    check('дефисы и регистр не мешают', zoneMatch('Кок-Жар', 'кокжар'));
    check('чужой район не находится', !zoneMatch('Асанбай', 'джал'));

    // Как сайт себя называет. Пока город один — он; городов несколько —
    // страна. Текст считается по каталогу, а не правится руками: иначе
    // «Платформа для профессионалов, Бишкек» в подвале устареет ровно в
    // тот день, когда кто-то заведёт объект в Оше, и никто не вспомнит.
    const ru = t('ru');
    check('при нескольких городах в подвале страна',
      placeName(await catalogCities(), ru) === 'Кыргызстан');
    check('при одном городе — он сам',
      placeName(['Ош'], ru) === 'Ош');
    check('пустой каталог остаётся бишкекским',
      placeName([], ru) === 'Бишкек');
    check('подпись собирается на всех языках',
      t('ky').agencyLine('Ош').includes('Ош')
      && t('en').agencyLine('Osh').includes('Osh')
      && t('zh').agencyLine('奥什').includes('奥什'));

    // Разметка для поисковика. Город там был зашит константой — той же
    // ошибкой, что и в выгрузке: объект из Оша поисковик увидел бы
    // бишкекским и показал бы его не тем людям.
    const oshItem = await catalogObject(osh.id);
    const schema = JSON.stringify(
      listingSchema(oshItem as never, 'ru', 'Ленина 10'),
    );
    check('поисковик видит настоящий город объекта',
      schema.includes('"addressLocality":"Ош"'));
    check('и не видит зашитого Бишкека', !schema.includes('Бишкек'));

    await withdrawObject(osh.id);

    check('снятый с публикации город из списка уходит',
      !(await catalogCities()).includes('Ош'));

    // Аренда и продажа должны называться по-разному. Проверка на одну
    // продажу этого не ловит: мутация «всё — продажа» проходит молча.
    const rented = await createObject({
      kind: 'house', deal_type: 'rent', address: 'Дачная 7',
      price_minor: 40_000,
    });
    await createMandate({ object_id: rented.id, kind: 'non_exclusive' });
    await publishObject(rented.id);

    const both = await feedXml('https://liberterra.kg');
    check('аренда названа арендой, а не продажей',
      both.includes('<type>аренда</type>') && both.includes('<type>продажа</type>'));
    check('дом назван домом', both.includes('<category>дом</category>'));

    await withdrawObject(rented.id);

    // Коммерческий объект в выгрузку НЕ попадает: точного значения для
    // него в справочнике я проверить не смог, а выдуманное сделало бы
    // невалидным весь файл, а не одну запись. Записано в README.
    const commercial = await createObject({
      kind: 'commercial', deal_type: 'rent', address: 'Торговая 1',
      price_minor: 2_000_000,
    });
    await createMandate({ object_id: commercial.id, kind: 'non_exclusive' });
    await publishObject(commercial.id);

    const withCommercial = await feedXml('https://liberterra.kg');
    check('коммерческий объект в фид не попадает',
      !withCommercial.includes(commercial.id));

    // Кабинет предупреждает об этом, и предупреждение завязано на ТОТ ЖЕ
    // словарь, из которого строится фид. Без связки «commercial» однажды
    // появится в фиде, а кабинет продолжит писать «не попадает».
    check('кабинет знает, что коммерческий в выгрузку не идёт', !inFeed('commercial'));
    check('и что квартира идёт', inFeed('flat'));
    check('согласовано с самим фидом: что фид отдаёт, то inFeed и признаёт',
      withCommercial.includes(forSale.id) === inFeed('flat'));
    check('а в витрине он при этом есть — значит дело в фиде, а не в публикации',
      (await catalogPage({})).items.some((i) => i.id === commercial.id));

    // -----------------------------------------------------------------
    // Точный вид объекта: кабинет кабинетом, коворкинг коворкингом
    // -----------------------------------------------------------------
    // Словарь объектов шире словаря заявок на семь значений: так требует
    // справочник площадки. Будь он беднее — ресторанное помещение уехало
    // бы в выгрузку «офисом».
    check('кабинет огрубляется в коммерческую', coarseOf('cabinet') === 'commercial');
    check('и общепит тоже', coarseOf('catering') === 'commercial');
    check('словарь объектов шире словаря заявок',
      OBJECT_TYPES.length > SPACE_TYPES.length);
    // В колонке заявок стоит CHECK с коротким списком: пропусти мы туда
    // объектный код — база ответила бы отказом вместо внятной ошибки.
    check('объектный код в заявку не проходит', !isSpaceType('hotel'));
    check('а заявочный проходит', isSpaceType('cabinet'));

    await updateObject(commercial.id, { subkind: 'cabinet' });
    const cabinet = (await catalogPage({})).items.find((i) => i.id === commercial.id);
    check('витрина отдаёт точный вид', cabinet?.subkind === 'cabinet');
    check('и подписывает объект кабинетом',
      spaceName('ru', cabinet!) === 'кабинет', spaceName('ru', cabinet!));
    // Витрина четырёхъязычна: код без перевода вышел бы на карточку как есть.
    check('на другом языке — словом этого языка',
      spaceName('en', cabinet!) === 'private office', spaceName('en', cabinet!));
    check('огрублённый вид при этом не подменён',
      cabinet?.kind === 'commercial', String(cabinet?.kind));

    // Несогласованный вид не уточнение, а противоречие: каталог фильтрует
    // по kind, а карточка показывала бы другое.
    await updateObject(commercial.id, { subkind: 'flat' });
    const afterBogus = (await catalogPage({})).items.find((i) => i.id === commercial.id);
    check('вид, не огрубляющийся в этот kind, не сохраняется',
      afterBogus?.subkind === null, String(afterBogus?.subkind));
    check('и kind из-за него не меняется', afterBogus?.kind === 'commercial');

    // Смена kind снимает уточнение сама: «склад» при квартире — ложь.
    await updateObject(commercial.id, { subkind: 'warehouse' });
    await updateObject(commercial.id, { kind: 'flat' });
    const asFlat = (await catalogPage({})).items.find((i) => i.id === commercial.id);
    check('смена вида объекта снимает прежнее уточнение',
      asFlat?.subkind === null, String(asFlat?.subkind));
    check('и объект подписан новым видом',
      spaceName('ru', asFlat!) === 'квартира', spaceName('ru', asFlat!));
    await updateObject(commercial.id, { kind: 'commercial', subkind: 'warehouse' });

    // Запасной путь для объектов, заведённых до появления колонки: у них
    // точный вид лежит в словаре площадки, и терять его нельзя.
    const legacy = await createObject({
      kind: 'commercial', deal_type: 'rent', address: 'Складская 7',
      price_minor: 1_500_000, commercial_type: 'склады',
    });
    await createMandate({ object_id: legacy.id, kind: 'non_exclusive' });
    await publishObject(legacy.id);
    const legacyRow = (await catalogPage({})).items.find((i) => i.id === legacy.id);
    check('у старого объекта точного вида нет', legacyRow?.subkind === null);
    check('но он всё равно подписан складом, а не «коммерческой»',
      spaceName('ru', legacyRow!) === 'склад', spaceName('ru', legacyRow!));
    check('и на другом языке тоже',
      spaceName('en', legacyRow!) === 'warehouse', spaceName('en', legacyRow!));

    // Жилья слой не касается, даже если поле площадки заполнено: агент мог
    // перевести объект из коммерческой в жильё, а значение осталось.
    // Квартира, подписанная складом, — худшее, что подпись может сделать.
    await updateObject(forSale.id, { commercial_type: 'склады' });
    const flatShown = (await catalogPage({})).items.find((i) => i.id === forSale.id);
    check('вид коммерции у квартиры в записи остался',
      flatShown?.commercial_type === 'склады');
    check('но квартира остаётся квартирой',
      spaceName('ru', flatShown!) === 'квартира', spaceName('ru', flatShown!));
    await updateObject(forSale.id, { commercial_type: null });

    // «Другая коммерческая недвижимость» точнее «коммерческой» не стала:
    // это единственное значение справочника без нашего кода.
    check('неточный вид площадки не подменяется точным',
      commercialCode('другая коммерческая недвижимость') === null);
    check('незаполненный — тоже', commercialCode(null) === null);
    // Значения приходят не только из нашего select'а: разбор чужих
    // объявлений даёт их как попало. Приведение в JS, а не в SQL: в SQLite
    // lower() кириллицу не трогает.
    check('лишние пробелы и регистр узнать вид не мешают',
      commercialCode('  Склады ') === 'warehouse');

    // Иначе новое значение в справочнике площадки молча показывалось бы
    // «коммерческой», и никто бы не заметил.
    check('весь справочник площадки разобран, кроме «другой»',
      COMMERCIAL_TYPE.filter((v) => commercialCode(v) === null).length === 1,
      COMMERCIAL_TYPE.filter((v) => commercialCode(v) === null).join('; '));

    // Обратное направление — главное: наш код ведущий, значение площадки
    // выводится. Код без вывода унёс бы объявление из выгрузки целиком.
    check('каждый нежилой вид умеет назваться словом площадки',
      OBJECT_TYPES.filter((t) => t.coarse === 'commercial')
        .every((t) => {
          const value = mhouseCommercial(t.code);
          return value !== null && COMMERCIAL_TYPE.includes(
            value as (typeof COMMERCIAL_TYPE)[number],
          );
        }));
    // Площадка кабинета и коворкинга не знает — уезжают офисами, и это
    // осознанный выбор: иначе объявления не будет вовсе.
    check('кабинет уезжает на площадку офисом', mhouseCommercial('cabinet') === 'офисы');
    check('рабочее место — тоже', mhouseCommercial('desk') === 'офисы');
    check('жильё словом площадки не называется', mhouseCommercial('flat') === null);

    // Код без подписи вывел бы на карточку сам код: «warehouse» по-русски.
    check('у каждого вида объекта есть подпись на всех языках',
      LANGS.every((l) => OBJECT_TYPES.every((type) => t(l).kinds[type.code] !== undefined)),
      LANGS.map((l) => OBJECT_TYPES.filter((type) => t(l).kinds[type.code] === undefined)
        .map((type) => `${l}:${type.code}`).join(',')).join(' '));

    await withdrawObject(legacy.id);

    // -----------------------------------------------------------------
    // Посуточно: отдельный раздел витрины, а не третий вид сделки
    // -----------------------------------------------------------------
    // Квартира сдаётся и на ночь, и на год — это ОДИН объект, и он
    // обязан быть в обеих выдачах. Прятать его из одной ради красоты
    // разделения значило бы врать о товаре.
    const bothWays = await createObject({
      kind: 'flat', deal_type: 'rent', address: 'Суточная 1', zone: 'Суточный',
      price_minor: 250_000, rooms: 1, term_days_min: 1, term_days_max: 365,
    });
    await createMandate({ object_id: bothWays.id, kind: 'non_exclusive' });
    await publishObject(bothWays.id);

    // Хостел и рабочее место в коворкинге — тот же раздел: так ими и
    // пользуются.
    const hostel = await createObject({
      kind: 'commercial', subkind: 'hotel', deal_type: 'rent',
      address: 'Хостельная 2', price_minor: 80_000, zone: 'Суточный',
      term_days_min: 1, term_days_max: 30,
    });
    await createMandate({ object_id: hostel.id, kind: 'non_exclusive' });
    await publishObject(hostel.id);

    const longOnly = await createObject({
      kind: 'flat', deal_type: 'rent', address: 'Годовая 3', zone: 'Суточный',
      price_minor: 400_000, rooms: 2, term_days_min: 365,
    });
    await createMandate({ object_id: longOnly.id, kind: 'non_exclusive' });
    await publishObject(longOnly.id);

    const dailyIds = (await catalogPage({ deal: 'daily', pageSize: 100 })).items
      .map((i) => i.id);
    const rentIds = (await catalogPage({ deal: 'rent', pageSize: 100 })).items
      .map((i) => i.id);

    check('посуточная выдача берёт объект с коротким сроком',
      dailyIds.includes(bothWays.id));
    check('и хостел', dailyIds.includes(hostel.id));
    check('годовая аренда в посуточную не попадает', !dailyIds.includes(longOnly.id));
    check('а в обычную попадает', rentIds.includes(longOnly.id));
    // Тот же объект в обеих — не ошибка отбора, а правда о нём.
    check('сдающийся и так и так — в обеих выдачах', rentIds.includes(bothWays.id));
    // Хостел сдаётся только до месяца: в долгой аренде его быть не должно.
    check('только суточное в обычную аренду не попадает', !rentIds.includes(hostel.id));
    // Продажа не попадает никуда из аренды, иначе раздел терял бы смысл.
    check('продажа в посуточную не попадает', !dailyIds.includes(forSale.id));

    // Объекты, заведённые до появления срока, остаются в обычной аренде:
    // срок у них неизвестен, и прятать их нельзя.
    const noTerm = await createObject({
      kind: 'flat', deal_type: 'rent', address: 'Бессрочная 4',
      price_minor: 300_000, rooms: 1,
    });
    await createMandate({ object_id: noTerm.id, kind: 'non_exclusive' });
    await publishObject(noTerm.id);
    const rent2 = (await catalogPage({ deal: 'rent', pageSize: 100 })).items
      .map((i) => i.id);
    check('объект без срока остаётся в обычной аренде', rent2.includes(noTerm.id));
    check('и в посуточную не попадает',
      !(await catalogPage({ deal: 'daily', pageSize: 100 })).items
        .some((i) => i.id === noTerm.id));

    // Галочка «и краткосрочную тоже» в складке «ещё»: человеку, который
    // снимет что угодно, хостел показать надо, а по умолчанию — нет.
    const anyTerm = (await catalogPage({ deal: 'rent', term: 'any', pageSize: 100 }))
      .items.map((i) => i.id);
    check('с галочкой хостел появляется в аренде', anyTerm.includes(hostel.id));
    check('и годовая аренда никуда не делась', anyTerm.includes(longOnly.id));
    check('а продажа не подмешивается', !anyTerm.includes(forSale.id));
    // Галочка живёт только в «Снять»: в посуточной она означала бы то,
    // что уже выбрано вкладкой, и молча расширяла бы выдачу.
    check('в посуточной галочка ничего не меняет',
      (await catalogPage({ deal: 'daily', term: 'any', pageSize: 100 }))
        .items.length === dailyIds.length);
    // Разбор ссылки: галочка переносится только во вкладке «Снять».
    check('ссылка несёт галочку из «Снять»',
      catalogHref('ru', { ...parseCatalogFilters({ deal: 'rent', term: 'any' }) }, 1)
        .includes('term=any'));
    check('а из посуточной не несёт',
      !catalogHref('ru', { ...parseCatalogFilters({ deal: 'daily', term: 'any' }) }, 1)
        .includes('term=any'));

    // Счётчик у района считает ТЕМ ЖЕ условием, что и выдача: иначе он
    // обещал бы объявления, которых в выдаче нет. В районе «Суточный»
    // три объявления: одно и туда и туда, одно только суточное, одно
    // только годовое, — и числа у вкладок обязаны разойтись.
    const zoneOf = async (deal: 'daily' | 'rent', term?: 'any' | null) =>
      (await catalogZoneCounts(deal, null, null, term ?? null))
        .find((z) => z.zone === 'Суточный')?.n ?? 0;
    check('счётчик района в посуточной считает только суточные',
      (await zoneOf('daily')) === 2, String(await zoneOf('daily')));
    check('а в обычной аренде — только долгие',
      (await zoneOf('rent')) === 2, String(await zoneOf('rent')));
    check('с галочкой — все три',
      (await zoneOf('rent', 'any')) === 3, String(await zoneOf('rent', 'any')));

    // Перепутанные границы — опечатка, а не повод терять объявление.
    const swappedTerm = await createObject({
      kind: 'flat', deal_type: 'rent', address: 'Перепутанная 5',
      price_minor: 200_000, term_days_min: 180, term_days_max: 3,
    });
    check('перепутанные границы срока меняются местами',
      swappedTerm.term_days_min === 3 && swappedTerm.term_days_max === 180,
      `${swappedTerm.term_days_min}–${swappedTerm.term_days_max}`);

    // У продажи срока не бывает: пришёл — значит мусор из формы.
    const soldWithTerm = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'Продажная 6',
      price_minor: 5_000_000, term_days_min: 30, term_days_max: 90,
    });
    check('у продажи срок не сохраняется',
      soldWithTerm.term_days_min === null && soldWithTerm.term_days_max === null);

    // Перевод в продажу снимает срок: «сдаётся от месяца» у продающегося
    // объекта — мусор от прежнего намерения.
    const turned = await updateObject(bothWays.id, { deal_type: 'sale' });
    check('перевод в продажу снимает срок',
      turned.term_days_min === null && turned.term_days_max === null);
    await updateObject(bothWays.id, {
      deal_type: 'rent', term_days_min: 1, term_days_max: 365,
    });

    // Слово для площадки выводится из дней — тем же приёмом, что вид
    // коммерции. Отдельного поля для него нет.
    check('короткий срок уезжает «посуточно»', mhouseTerm(1, 30) === 'посуточно');
    check('средний — «помесячно»', mhouseTerm(30, 90) === 'помесячно');
    check('годовой — «на долгий срок»', mhouseTerm(365, null) === 'на долгий срок');
    check('без срока выводить нечего', mhouseTerm(null, null) === null);
    check('каждое выведенное слово есть в справочнике площадки',
      ([[1, 30], [30, 90], [90, 180], [365, null]] as [number, number | null][])
        .every(([lo, hi]) => {
          const word = mhouseTerm(lo, hi);
          return word !== null
            && RENTAL_TERM.includes(word as (typeof RENTAL_TERM)[number]);
        }));

    // -----------------------------------------------------------------
    // Карта: точки в видимой части, сгущения, короткая цена
    // -----------------------------------------------------------------
    // Объект без координат поставить некуда — на карте его нет, и это
    // не потеря: в списке он остаётся.
    const onMap = await createObject({
      kind: 'flat', deal_type: 'rent', address: 'Картовая 1',
      price_minor: 500_000, rooms: 2,
      latitude: 42.8746, longitude: 74.6122,
      term_days_min: 365,
    });
    await createMandate({ object_id: onMap.id, kind: 'non_exclusive' });
    await publishObject(onMap.id);

    const far = await createObject({
      kind: 'flat', deal_type: 'rent', address: 'Далёкая 2',
      price_minor: 600_000, rooms: 3,
      latitude: 40.5283, longitude: 72.7985, term_days_min: 365,
    });
    await createMandate({ object_id: far.id, kind: 'non_exclusive' });
    await publishObject(far.id);

    const mapAll = await catalogPoints({ deal: 'rent' });
    check('объект с координатами попадает на карту',
      mapAll.points.some((p) => p.id === onMap.id));
    check('объект без координат на карту не попадает',
      !mapAll.points.some((p) => p.id === noTerm.id));

    // Рамка — главное в карте: двинул — выдача другая.
    const inFrame = await catalogPoints({ deal: 'rent' }, {
      south: 42.8, west: 74.5, north: 42.95, east: 74.7,
    });
    check('в рамке Бишкека свой объект есть',
      inFrame.points.some((p) => p.id === onMap.id));
    check('а ошский в неё не попадает',
      !inFrame.points.some((p) => p.id === far.id), String(inFrame.shown));

    // Перевёрнутую рамку браузер присылает, протащив карту через край.
    const flipped = await catalogPoints({ deal: 'rent' }, {
      south: 42.95, west: 74.7, north: 42.8, east: 74.5,
    });
    check('перевёрнутая рамка понимается так же',
      flipped.points.some((p) => p.id === onMap.id)
      && !flipped.points.some((p) => p.id === far.id));

    // Карта и список обязаны показывать одно: условия у них общие.
    const dailyMap = await catalogPoints({ deal: 'daily' });
    check('посуточная карта не показывает годовую аренду',
      !dailyMap.points.some((p) => p.id === onMap.id));

    // На точке нет ни агента, ни собственника, ни комиссии — состав
    // колонок задан отдельно и узко.
    const sample = mapAll.points.find((p) => p.id === onMap.id)!;
    check('на точке карты только публичные поля',
      Object.keys(sample).sort().join(',')
        === 'address,area,currency,deal_type,id,kind,latitude,longitude,'
         + 'price,rooms,subkind',
      Object.keys(sample).sort().join(','));

    // Отдаём не больше потолка, и говорим, сколько всего: молчаливые
    // пятьсот случайных булавок выглядели бы как весь рынок.
    check('потолок точек объявлен и невелик', MAP_LIMIT > 0 && MAP_LIMIT <= 1000);
    check('отданных не больше потолка', mapAll.shown <= MAP_LIMIT);
    check('всего считается отдельно от отданных', mapAll.total >= mapAll.shown);

    await withdrawObject(onMap.id);
    await withdrawObject(far.id);

    // Сгущения: сетка по экрану. Две точки в одной клетке — один кружок,
    // далёкая — своя булавка.
    // Четвёртая точка — прямо под первой: тот же столбец, другая строка.
    // Без неё сетка, считающая только по горизонтали, прошла бы
    // проверку, а на экране слепила бы в один кружок весь проспект.
    const grid = cluster(
      [{ id: 'a', x: 10, y: 10 }, { id: 'b', x: 20, y: 20 },
       { id: 'c', x: 400, y: 10 }, { id: 'd', x: 10, y: 400 }],
      (p) => p,
      64,
    );
    check('близкие точки собираются в одну клетку', grid.length === 3,
      String(grid.length));
    check('в ближней клетке две точки',
      grid.find((c) => c.items.length === 2)?.items.length === 2);
    check('точка под первой — в своей клетке, а не в её',
      grid.find((c) => c.items.some((i) => i.id === 'd'))?.items.length === 1);
    // Порядок клеток повторяет порядок точек: иначе булавки прыгали бы
    // при каждой перерисовке, хотя карта стоит.
    check('порядок клеток идёт от порядка точек', grid[0]!.items[0]!.id === 'a');
    // Клетка в ноль пикселей — деление на ноль и клетка на каждую точку.
    check('нулевая клетка не ломает сетку',
      cluster([{ id: 'a', x: 1, y: 1 }], (p) => p, 0).length === 1);

    check('центр сгущения — середина точек',
      middle([{ latitude: 42, longitude: 74 }, { latitude: 44, longitude: 76 }])
        .join(',') === '43,75');

    // Источник плиток приходит настройкой, а не вшит в код: этого
    // просит сама политика OpenStreetMap, и причина у неё не в удобстве
    // — доступ к их серверу может быть отозван без предупреждения, и
    // коммерческие сайты она предупреждает об этом отдельно.
    check('без настройки берём OpenStreetMap',
      pickTiles(undefined, undefined).url === OSM_TILES.url);
    check('и его подпись', pickTiles('', '').attribution.includes('OpenStreetMap'));
    check('заданный источник берётся как есть',
      pickTiles('https://tiles.example.com/{z}/{x}/{y}.png', '© Example').url
        === 'https://tiles.example.com/{z}/{x}/{y}.png');
    // Подпись без адреса и адрес без подписи — не настройка, а половина
    // настройки: карта с чужими плитками и чужой подписью нарушает уже
    // лицензию второго поставщика.
    check('адрес без подписи не принимается',
      pickTiles('https://tiles.example.com/{z}/{x}/{y}.png', '').url === OSM_TILES.url);
    check('подпись без адреса — тоже',
      pickTiles('', '© Example').attribution === OSM_TILES.attribution);
    // Адрес без {z} — не шаблон плиток, а чей-то недописанный адрес:
    // карта осталась бы серой молча.
    check('адрес без подстановки не принимается',
      pickTiles('https://tiles.example.com/map.png', '© Example').url === OSM_TILES.url);
    check('http вместо https не принимается',
      pickTiles('http://tiles.example.com/{z}/{x}/{y}.png', '© Example').url
        === OSM_TILES.url);
    // В подписи OSM обязано стоять слово contributors — так требуют их
    // правила указания авторства.
    check('подпись OSM называет участников',
      OSM_TILES.attribution.includes('contributors'), OSM_TILES.attribution);

    // Короткая цена: на булавке помещается только она.
    const units = { mln: ' млн', thd: ' тыс.', som: ' с' };
    check('миллионы сокращаются', shortPrice(7_345_800, 'KGS', units) === '7.3 млн с');
    check('тысячи тоже', shortPrice(84_000, 'USD', units) === '$84 тыс.');

    // ЕДИНАЯ ВАЛЮТА НА КАРТЕ.
    //
    // Цены стоят рядом, и доллары с сомами вперемешку не сравниваются
    // даже на глаз. Но пересчёт обязан быть видимым: обязательство —
    // это цена, названная собственником, а не сегодняшний курс.
    {
      const rate = 87.5;
      const same = mapPrice(84_000, 'USD', 'USD', rate, units);
      check('своя валюта показывается как есть',
        same.text === '$84 тыс.' && !same.approx, JSON.stringify(same));

      // Число взято такое, чтобы пересчёт был ровным: иначе проверка
      // спорила бы с округлением, а не с правилом.
      const other = mapPrice(80_000, 'USD', 'KGS', rate, units);
      check('чужая пересчитывается и помечается',
        other.text === '≈7.0 млн с' && other.approx, JSON.stringify(other));

      const noRate = mapPrice(84_000, 'USD', 'KGS', null, units);
      check('без курса остаётся исходная цена без пометки',
        noRate.text === '$84 тыс.' && !noRate.approx, JSON.stringify(noRate));

      const noChoice = mapPrice(84_000, 'USD', null, rate, units);
      check('без выбора валюты ничего не пересчитывается',
        noChoice.text === '$84 тыс.' && !noChoice.approx, JSON.stringify(noChoice));
    }
    check('мелкое остаётся как есть', shortPrice(450, 'USD', units) === '$450');
    // Без знака валюты «84 тыс.» читается как сомы — и это разница в
    // восемьдесят семь раз.
    check('доллар на булавке помечен',
      shortPrice(84_000, 'USD', units).startsWith('$')
      && !shortPrice(84_000, 'KGS', units).startsWith('$'));
    // Сокращения приходят словарём, а не вписаны в код.
    check('сокращения берутся из словаря',
      shortPrice(2_000_000, 'USD', { mln: 'M', thd: 'K', som: '' }) === '$2.0M');

    await withdrawObject(bothWays.id);
    await withdrawObject(hostel.id);
    await withdrawObject(longOnly.id);
    await withdrawObject(noTerm.id);
    await withdrawObject(commercial.id);
    await updateObject(shown.id, { description: null, photos: [] });

    // Поиск: кыргызские буквы в обоих написаниях.
    const byKg = await catalogPage({ q: 'Чүй' });
    const byRu = await catalogPage({ q: 'чуй' });
    check('«чуй» находит «Чүй»',
      byRu.items.some((i) => i.id === shown.id)
      && byKg.items.some((i) => i.id === shown.id));

    // Запятая в запросе не должна ничего ронять.
    const comma = await catalogPage({ q: 'Чүй, кв' });
    check('запятая в поиске не роняет запрос', Array.isArray(comma.items));

    // Фильтры.
    const byRooms = await catalogPage({ rooms: 3 });
    check('фильтр по комнатам работает',
      byRooms.items.every((i) => i.rooms === 3)
      && byRooms.items.some((i) => i.id === shown.id));

    const byPrice = await catalogPage({ priceMax: 100_000 });
    check('фильтр по цене считает в основных единицах, а не в минорных',
      byPrice.items.some((i) => i.id === shown.id),
      `нашлось ${byPrice.items.length}`);

    // ПЛОЩАДЬ — ОТДЕЛЬНЫЙ ВОПРОС, А НЕ ОТТЕНОК ЦЕНЫ.
    //
    // Показанный объект — 78 м². Проверяем обе границы и, главное,
    // объект без указанной площади: он НЕ подходит под рамку. «Подходит,
    // но неизвестно» здесь было бы обманом — человек просил от
    // восьмидесяти метров, а не «может быть».
    {
      // Площадь показанного объекта берём у него самого: к этому месту
      // набора её уже правили, и зашитое число проверяло бы историю
      // правок, а не фильтр.
      const all = await catalogPage({});
      const mine = all.items.find((i) => i.id === shown.id);
      const area = mine?.area ?? 0;

      const big = await catalogPage({ areaMin: Math.floor(area) - 5 });
      check('нижняя граница площади пропускает подходящее',
        big.items.some((i) => i.id === shown.id), `площадь ${area}`);

      const small = await catalogPage({ areaMax: Math.floor(area) - 5 });
      check('верхняя граница площади отсекает большое',
        !small.items.some((i) => i.id === shown.id), `площадь ${area}`);

      const narrow = await catalogPage({ areaMin: area, areaMax: area });
      check('рамка включает обе свои границы',
        narrow.items.some((i) => i.id === shown.id), `площадь ${area}`);

      const noArea = await createObject({
        kind: 'flat', deal_type: 'sale', address: 'Без площади 1',
        rooms: 2, price_minor: 5_000_000, currency: 'USD', zone: 'Центр',
        owner_name: 'Собственник без площади', owner_phone: '0555 10 11 12',
      });
      await createMandate({ object_id: noArea.id, kind: 'non_exclusive' });
      await publishObject(noArea.id);
      const asked = await catalogPage({ areaMin: 10 });
      check('объект без площади под рамку не подходит',
        !asked.items.some((i) => i.id === noArea.id), `нашлось ${asked.items.length}`);
    }


    // ОПИСАНИЕ СПОРИТ С АДРЕСОМ.
    //
    // Правило ищет улицы, названные в описании, и сверяет их с адресом.
    // Проверяется прежде всего там, где оно обязано МОЛЧАТЬ: описание
    // законно упоминает соседние улицы, а Бишкек вдобавок переименовал
    // половину центра постановлением № 89. Предупреждение, которое
    // срабатывает зря, пролистывают — и оно не работает тогда, когда
    // оно право.
    //
    // Случаи живут здесь, а не отдельным файлом: разбор зовёт словарь
    // переименований, а голый node такие связи между модулями не
    // собирает.
    {
      const eq = (name: string, got: unknown, want: unknown) => check(
        name, JSON.stringify(got) === JSON.stringify(want),
        `${JSON.stringify(got)} вместо ${JSON.stringify(want)}`);

  // Молчит там, где спорить не о чем.
  // Словарь переименований сам по себе.
      check('старое и новое название — одна улица',
        sameStreet('Льва Толстого', 'Шабдан Баатыра'));
      check('падеж названию не мешает',
        sameStreet('Курманжан Датка', 'Алматинской'));
      check('общее второе слово улицы не роднит',
        !sameStreet('Шабдан Баатыра', 'Байтик Баатыра'));
      check('незнакомые названия словарь не роднит',
        !sameStreet('Киевская', 'Панфилова'));
      check('у названия есть все имена его направления',
        streetAliases('Алматинская').includes('Курманжан Датки'),
        streetAliases('Алматинская').join(', '));
      check('незнакомое название остаётся собой',
        JSON.stringify(streetAliases('Киевская')) === '["Киевская"]');

      eq('описание без улиц — молчит', addressDoubt('Киевская 148', 'Светлая квартира с ремонтом'), []);
  eq('адреса нет — сверять не с чем', addressDoubt('', 'на улице Киевская'), []);
  eq('описания нет — молчит', addressDoubt('Киевская 148', null), []);
  eq('та же улица в описании — молчит',
    addressDoubt('Киевская 148', 'Дом на улице Киевская, рядом парк'), []);
  eq('другое окончание — та же улица',
    addressDoubt('Алматинская 12', 'склад на улице Алматинской'), []);
  // Хоть одно совпадение — молчим. На шестидесяти семи настоящих
  // описаниях правило без этого срабатывало двадцать один раз, и почти
  // всё было соседними улицами: «между Исанова и Манаса», «вход со
  // стороны Киевской». Предупреждение, которое право один раз из двадцати,
  // пролистывают — и оно не срабатывает в тот единственный раз, когда оно
  // право.
  eq('соседняя улица рядом со своей — молчим',
    addressDoubt('Льва Толстого 20', 'на пересечении улиц Льва Толстого и Алматинской'),
    []);
  eq('вход со стороны соседней улицы — молчим',
    addressDoubt('Абдымомунова 249', 'ул. Абдымомунова между Исанова и Манаса'), []);
  eq('адрес без улицы сверять не с чем',
    addressDoubt('Бишкек', 'офис на улице Абдрахманова'), []);
  eq('село — тоже не улица',
    addressDoubt('с. Бостери', 'рядом с улицей Ленина'), []);

  eq('сокращённое имя улицы — та же улица',
    addressDoubt('К. Акиева 116/Фрунзе', 'Отдельный вход с улицы Калык-Акиева'), []);

  // ПЕРЕИМЕНОВАНИЕ — НЕ РАСХОЖДЕНИЕ.
  //
  // Случай со складом: в карточке новые названия, в описании старые. Пока
  // правило этого не знало, оно ругалось на единственное объявление,
  // которое было верным.
  eq('старое название улицы в описании — та же улица',
    addressDoubt('Шабдан баатыра/Курманжан Датка',
      'Склад в районе пересечения улиц Льва Толстого и Алматинской'), []);
  eq('и наоборот: новое в описании, старое в карточке',
    addressDoubt('Льва Толстого/Алматинская',
      'Склад на пересечении улиц Шабдан Баатыра и Курманжан Датки'), []);

  // Говорит там, где адрес и описание расходятся.
  eq('по-настоящему чужая улица — повод посмотреть',
    addressDoubt('Киевская 148', 'Офис на пересечении улиц Ахунбаева и Токтоналиева'),
    ['Ахунбаева', 'Токтоналиева']);
  eq('проспект тоже считается',
    addressDoubt('Исанова 12', 'Офис на проспекте Чуй'), ['Чуй']);

  // Разбор самих названий.
  eq('имя берётся только рядом с указателем',
    streetsNamed('Склад с охраной. Вход с улицы Алматинской'), ['Алматинской']);
  eq('строчное слово после указателя именем не считается',
    streetsNamed('Удобный выезд на улицу через ворота'), []);
  eq('служебные слова в имя не попадают',
    streetsNamed('на пересечении улиц Льва Толстого и Алматинской'),
    ['Льва Толстого', 'Алматинской']);
    }

    // ПОИСК ЗНАЕТ ПЕРЕИМЕНОВАНИЯ.
    //
    // Собственник говорит «Льва Толстого», в карточке стоит «Шабдан
    // Баатыра» — одна улица, постановление № 89. Без этого объект,
    // заведённый по новому названию, не находился по старому вовсе: на
    // боевом 10 декабря «толстого» давало ноль при живом объявлении.
    {
      const renamed = await createObject({
        kind: 'commercial', deal_type: 'rent', address: 'Шабдан Баатыра/Курманжан Датка',
        area: 25, price_minor: 1_550_000, currency: 'KGS', zone: 'Центр',
        owner_name: 'Собственник склада', owner_phone: '0555 20 21 22',
      });
      await createMandate({ object_id: renamed.id, kind: 'non_exclusive' });
      await publishObject(renamed.id);

      const byOldName = await catalogPage({ q: 'Льва Толстого' });
      check('объект находится по прежнему названию улицы',
        byOldName.items.some((i) => i.id === renamed.id),
        `нашлось ${byOldName.items.length}`);

      const byNewName = await catalogPage({ q: 'Шабдан Баатыра' });
      check('и по нынешнему тоже',
        byNewName.items.some((i) => i.id === renamed.id),
        `нашлось ${byNewName.items.length}`);

      const byOldSecond = await catalogPage({ q: 'Алматинская' });
      check('и по прежнему названию второй улицы',
        byOldSecond.items.some((i) => i.id === renamed.id),
        `нашлось ${byOldSecond.items.length}`);

      const stranger = await catalogPage({ q: 'Киевская' });
      check('чужая улица его не находит',
        !stranger.items.some((i) => i.id === renamed.id),
        `нашлось ${stranger.items.length}`);

      // ОБЩЕЕ СЛОВО В НАЗВАНИИ НЕ РОДНИТ УЛИЦЫ.
      //
      // «Баатыра» носят Шабдан, Байтик и Жайыл. Пока основа этого слова
      // участвовала в поиске, запрос «Льва Толстого» находил объект на
      // Байтик Баатыра — нашлось на боевом, уже после выкладки.
      const namesake = await createObject({
        kind: 'flat', deal_type: 'sale', address: 'Байтик Баатыра / Токомбаева',
        rooms: 2, area: 68, price_minor: 9_200_000, currency: 'USD', zone: 'Центр',
        owner_name: 'Собственник тёзки', owner_phone: '0555 30 31 32',
      });
      await createMandate({ object_id: namesake.id, kind: 'non_exclusive' });
      await publishObject(namesake.id);

      const byOther = await catalogPage({ q: 'Льва Толстого' });
      check('однофамильная улица в выдачу не попадает',
        !byOther.items.some((i) => i.id === namesake.id),
        byOther.items.map((i) => i.address).join(' | '));
      check('а своя по-прежнему находится',
        byOther.items.some((i) => i.id === renamed.id));

      // ТО ЖЕ В КАБИНЕТЕ.
      //
      // Витрина и кабинет ищут разными запросами, и словарь нужен обоим:
      // агент помнит улицу по-старому ничуть не реже клиента. Сначала
      // словарь попал только в витрину — а на витрине поиска по тексту
      // нет вовсе, так что видимой пользы не было никакой.
      // Витрина теперь тоже принимает слова: на сайте появилась строка
      // поиска. Раньше параметр не передавался ниоткуда, и словарь
      // переименований в витрине был мёртвым кодом.
      const site = await catalogPage({ q: 'Льва Толстого' });
      check('витрина находит по прежнему названию улицы',
        site.items.some((i) => i.id === renamed.id), `нашлось ${site.items.length}`);
      // ПОДСКАЗКА «А В ДРУГОЙ ВКЛАДКЕ» СЧИТАЕТ ТОТ ЖЕ ОТБОР.
      //
      // Склад сдаётся, а вкладка по умолчанию — «Купить». Человек ищет
      // «Льва Толстого», видит пусто и строку «а в аренде сейчас N».
      // Если N посчитано без поиска, строка обещает объекты, которых по
      // его запросу там нет, и ведёт в пустоту.
      const promised = await catalogCount({ q: 'Льва Толстого', deal: 'rent' });
      check('счёт соседней вкладки учитывает поиск',
        promised === 1, `обещано ${promised}`);
      const promisedNothing = await catalogCount({ q: 'такой улицы нет', deal: 'rent' });
      check('и не обещает ничего, когда искать нечего',
        promisedNothing === 0, `обещано ${promisedNothing}`);

      const siteOther = await catalogPage({ q: 'Киевская' });
      check('и чужую улицу витрина не отдаёт',
        !siteOther.items.some((i) => i.id === renamed.id), `нашлось ${siteOther.items.length}`);

      const inCabinet = await objectList({ q: 'Льва Толстого', perPage: 200 });
      check('кабинет находит по прежнему названию улицы',
        inCabinet.rows.some((r) => r.id === renamed.id),
        `нашлось ${inCabinet.rows.length}`);
      check('и однофамильную улицу в кабинет не тащит',
        !inCabinet.rows.some((r) => r.id === namesake.id),
        inCabinet.rows.map((r) => r.address).join(' | '));

      // Запрос, где кроме улицы есть что-то ещё, не расширяется: человек
      // сузил поиск сам.
      const narrowed = await objectList({ q: 'офис Льва Толстого', perPage: 200 });
      check('уточнённый запрос соседние улицы не подмешивает',
        !narrowed.rows.some((r) => r.id === renamed.id),
        `нашлось ${narrowed.rows.length}`);
    }

    // ЗАПАСНОЙ НОМЕР НЕ ПОВТОРЯЕТ ТОТ, ПО КОТОРОМУ УЖЕ ЗВОНЯТ.
    //
    // Телефоны «агентства» — это личные мобильные трёх агентов. На
    // странице Нурлана его номер стоял четырежды: своим, в кнопке
    // звонка и ещё раз ниже, подписанный «Отдел продаж». Один номер под
    // двумя разными обещаниями — и человек перестаёт верить обоим.
    {
      const own = AGENCY_PHONES[0]!.href.replace(/\D/g, '');
      const besides = agencyPhonesBesides(own);
      check('свой номер из запасных убран',
        !besides.some((p) => p.href.replace(/\D/g, '') === own),
        besides.map((p) => p.display).join(', '));
      check('остальные остались',
        besides.length === AGENCY_PHONES.length - 1, String(besides.length));

      check('номер в другой записи — тот же номер',
        agencyPhonesBesides('0500 804 402').length === AGENCY_PHONES.length - 1);
      check('чужой номер ничего не убирает',
        agencyPhonesBesides('+996 555 11 22 33').length === AGENCY_PHONES.length);
      check('пустой номер ничего не убирает',
        agencyPhonesBesides(null).length === AGENCY_PHONES.length);

      // НОМЕР ПОДПИСАН ТЕМ, КТО НА НЁМ СИДИТ.
      //
      // Отдельного номера у площадки нет. Пока подпись гласила «Отдел
      // продаж», посетитель думал, что звонит в контору, а попадал к
      // человеку, который может быть на показе. Решение владельца:
      // называть вещи своими именами. Имя берётся из базы — написанное
      // рядом со списком устарело бы молча, когда агент уйдёт.
      const staff = [
        { id: 'a1', full_name: 'Ражапов Кайрат', phone: AGENCY_PHONES[0]!.href.replace('tel:', '') },
        { id: 'a2', full_name: 'Посторонний Человек', phone: '+996 555 11 22 33' },
      ];
      const named = agencyLines(staff);
      check('номер подписан именем агента',
        named[0]?.name === 'Ражапов Кайрат', JSON.stringify(named[0]));
      check('номер без агента остаётся без имени',
        named.slice(1).every((p) => p.name === null),
        JSON.stringify(named.slice(1)));
      check('чужой агент имени не даёт',
        !named.some((p) => p.name === 'Посторонний Человек'));
      check('свой номер и здесь не повторяется',
        agencyLines(staff, AGENCY_PHONES[0]!.href).length === AGENCY_PHONES.length - 1);
    }

    check('зоны витрины перечисляются', (await catalogZones()).includes('Центр'));

    // Правка адреса меняет и то, по чему объект находится. Иначе он
    // остаётся найденным по прежнему адресу и не находится по новому —
    // ошибка тихая, видна только человеку, который ищет и не находит.
    await updateObject(shown.id, { address: 'Ибраимова 45' });
    const byNew = await catalogPage({ q: 'ибраимова' });
    const byOld = await catalogPage({ q: 'Чүй 200' });
    check('после правки объект находится по новому адресу',
      byNew.items.some((i) => i.id === shown.id));
    check('и больше не находится по старому',
      !byOld.items.some((i) => i.id === shown.id));

    // Снятый с публикации уходит из витрины.
    await withdrawObject(shown.id);
    check('снятый объект из витрины уходит',
      (await catalogObject(shown.id)) === null);
    await publishObject(shown.id);

    // -----------------------------------------------------------------
    // Кабинет: то, что раньше держала RLS
    // -----------------------------------------------------------------
    // Это главная проверка всего переезда. В Postgres списки фильтровала
    // политика: забудь страница условие — база всё равно не отдала бы
    // чужую строку. Здесь страховки нет, условие живёт в запросе, и
    // проверять его надо прицельно.
    await loginAs(db, anna);
    const annaContact = await createContact({ name: 'Клиент Анны-2', phone: '0500 11 22 33' });
    const annaObject = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'Анны 1', price_minor: 5_000_000,
      owner_contact_id: annaContact.id,
    });

    await loginAs(db, vera);
    const veraContact = await createContact({ name: 'Клиент Веры', phone: '0500 44 55 66' });

    const veraSees = (await contactList()).rows;
    check('чужих контактов в списке нет',
      !veraSees.some((c) => c.id === annaContact.id),
      `видно ${veraSees.length} контактов`);
    check('свои контакты в списке есть',
      veraSees.some((c) => c.id === veraContact.id));

    // Объект виден всем — его ведёт коллега, это нормально, — но имя
    // собственника и право правки нет.
    const veraObjects = (await objectList()).rows;
    const foreign = veraObjects.find((o) => o.id === annaObject.id);
    check('чужой объект в списке виден', Boolean(foreign));
    check('имя собственника чужого объекта закрыто',
      foreign?.owner_name === null, `показано: ${foreign?.owner_name}`);
    check('править чужой объект нельзя', foreign?.can_edit === false);

    await loginAs(db, anna);
    const annaObjects = (await objectList()).rows;
    const own = annaObjects.find((o) => o.id === annaObject.id);
    check('своего собственника видно', own?.owner_name === 'Клиент Анны-2');
    check('свой объект править можно', own?.can_edit === true);

    check('объекты контакта видны владельцу записи',
      (await contactObjects(annaContact.id)).length === 1);
    const ownedRow = (await contactObjects(annaContact.id))[0]!;
    const ownedCard = await objectCard(ownedRow.object_id);
    const ownedMandate = await activeMandateOf(ownedRow.object_id);
    check('объект в карточке клиента назван своей сделкой и своим договором',
      ownedRow.deal_type === ownedCard?.deal_type
        && ownedRow.active_mandate_id === (ownedMandate?.id ?? null),
      `${ownedRow.deal_type} / ${ownedRow.active_mandate_id}`);
    await loginAs(db, vera);
    check('объекты чужого контакта не видны',
      (await contactObjects(annaContact.id)).length === 0);

    // Сделки: видит только сторона. Список разложен по вкладкам (идущие и
    // завершённые), и сделка лежит в той, куда попал её статус. Проверяем
    // обе: важно, что сторона её видит, а не в какой она вкладке.
    const everyDeal = async () => (await Promise.all(
      (['open', 'done'] as const).map((s) => dealList(null, 'desc', s)),
    )).flatMap((p) => p.rows);

    await loginAs(db, anna);
    const annaDeals = await everyDeal();
    check('сторона сделки свои сделки видит', annaDeals.length > 0);

    await loginAs(db, vera);
    const veraDeals = await everyDeal();
    check('посторонний чужих сделок не видит',
      veraDeals.length === 0, `видно ${veraDeals.length}`);

    // Потребности: клиент закрыт, сама потребность видна.
    await loginAs(db, boris);
    await db.prepare(`update agents set status = 'approved' where id = ?`).bind(boris).run();
    await loginAs(db, boris);
    const needs = (await requirementList()).rows;
    const someoneElse = needs.find((r) => r.agent_id !== boris);
    check('чужая потребность видна',
      needs.length > 0 && someoneElse !== undefined);
    check('имя клиента чужой потребности закрыто',
      someoneElse?.client_name === null, `показано: ${someoneElse?.client_name}`);

    // Счётчики главной считают своё, а не всё подряд.
    await loginAs(db, vera);
    const counters = await cabinetCounters();
    check('счётчики главной считают только своё',
      (counters?.open_deals ?? 0) === 0 && (counters?.objects ?? 0) === 0,
      `сделок ${counters?.open_deals}, объектов ${counters?.objects}`);
    // Устная договорённость считается только после месяца: свежая — это
    // нормальная работа, а не повод звать агента на дашборде.
    check('свежая устная договорённость в напоминание не идёт',
      (counters?.verbal_old ?? 0) === 0, `устных старше месяца: ${counters?.verbal_old}`);

    await loginAs(db, anna);

    // -----------------------------------------------------------------
    // Снимки объектов
    // -----------------------------------------------------------------
    // Хранилище здесь настоящее: Miniflare держит R2 в памяти. Проверять
    // загрузку по заглушке бессмысленно — вся суть в том, что именно
    // принимает и отвергает хранилище.
    await loginAs(db, anna);
    const withPhotos = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'Фотографическая 1',
      price_minor: 3_000_000,
    });

    // Настоящий JPEG: три байта подписи и немного содержимого.
    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])]);
    const shot = await putPhoto(withPhotos.id, jpeg);

    check('снимок загружается', shot.url.startsWith('/photos/objects/'));
    check('тип определён по содержимому', shot.type === 'image/jpeg');
    check('путь относительный, без домена', !shot.url.includes('://'));

    const back = await readPhoto(shot.key);
    check('снимок читается обратно', back?.type === 'image/jpeg');
    check('путь и ключ переводятся друг в друга',
      photoKey(photoUrl(shot.key)) === shot.key);

    // Главное: тип берётся из содержимого, а НЕ из того, что сказал браузер.
    // Иначе чужой файл с подделанным типом мы бы отдали посетителю от
    // своего имени.
    const notAnImage = new Blob(['<?php echo "привет"; ?>'], { type: 'image/jpeg' });
    await throws('файл не-картинка отвергается, даже если назвался картинкой',
      () => putPhoto(withPhotos.id, notAnImage), Invalid);

    await throws('пустой файл отвергается',
      () => putPhoto(withPhotos.id, new Blob([])), Invalid);

    // Чужой объект — чужие снимки.
    await loginAs(db, vera);
    await throws('в чужой объект снимок не загрузить',
      () => putPhoto(withPhotos.id, jpeg), Forbidden);
    await throws('чужой снимок не удалить',
      () => deletePhoto(withPhotos.id, shot.key), Forbidden);

    await loginAs(db, anna);
    check('снимок на месте', (await listPhotos(withPhotos.id)).length === 1);

    // Ключ обязан принадлежать объекту: иначе удалением чужого ключа можно
    // вычистить снимки соседнего объекта.
    await throws('ключ от другого объекта не принимается',
      () => deletePhoto(withPhotos.id, `objects/${shown.id}/подделка.jpg`), Invalid);

    // Поправка света — арифметика, и проверяется как арифметика.
    const grayLine = (v: number, n: number) => {
      const a = new Uint8ClampedArray(n * 4);
      for (let i = 0; i < n; i++) {
        a[i * 4] = v; a[i * 4 + 1] = v; a[i * 4 + 2] = v; a[i * 4 + 3] = 255;
      }
      return a;
    };

    const dim = grayLine(60, 64);
    check('тёмный кадр светлеет', fixLight(dim) && dim[0] > 60);

    const ramp = new Uint8ClampedArray(256 * 4);
    for (let i = 0; i < 256; i++) {
      ramp[i * 4] = i; ramp[i * 4 + 1] = i; ramp[i * 4 + 2] = i; ramp[i * 4 + 3] = 255;
    }
    const rampBefore = Array.from(ramp);
    check('ровный кадр не трогается',
      !fixLight(ramp) && Array.from(ramp).every((v, i) => v === rampBefore[i]));

    // Жёлтый налёт от лампы: красного и зелёного больше синего, и баланс
    // должен их сблизить, а не перекрасить комнату целиком.
    const warm = new Uint8ClampedArray(64 * 4);
    for (let i = 0; i < 64; i++) {
      warm[i * 4] = 200; warm[i * 4 + 1] = 180; warm[i * 4 + 2] = 120; warm[i * 4 + 3] = 255;
    }
    const spreadBefore = warm[0] - warm[2];
    fixLight(warm);
    check('жёлтый налёт ослабляется', warm[0] - warm[2] < spreadBefore,
      `${spreadBefore} → ${warm[0] - warm[2]}`);

    // -----------------------------------------------------------------
    // Панорамы тура
    // -----------------------------------------------------------------
    // Панорама — не снимок, и это главное, что здесь проверяется: она
    // лежит под своим префиксом, не попадает в список снимков и потому
    // не может стать обложкой объявления.

    const pano = await putPanorama(withPhotos.id, jpeg, '  Кухня  ', { w: 4096, h: 1024 });
    check('панорама загружается', pano.url.startsWith('/photos/panoramas/'));
    check('подпись комнаты обрезается по краям', pano.room === 'Кухня');
    check('размеры сохраняются — по ним считаются углы обзора',
      pano.w === 4096 && pano.h === 1024);
    check('панорама не попала в снимки объекта',
      (await listPhotos(withPhotos.id)).every((k) => !k.includes('panoramas/')));

    check('панорама читается из объекта',
      (await panoramasOf(withPhotos.id)).length === 1);

    await renamePanorama(withPhotos.id, pano.key, 'Гостиная');
    check('комнату можно переподписать',
      (await panoramasOf(withPhotos.id))[0]?.room === 'Гостиная');

    await loginAs(db, vera);
    await throws('в чужой объект панораму не загрузить',
      () => putPanorama(withPhotos.id, jpeg, 'Кухня', { w: 4096, h: 1024 }), Forbidden);
    await throws('чужую панораму не удалить',
      () => deletePanorama(withPhotos.id, pano.key), Forbidden);

    await loginAs(db, anna);
    await throws('ключ панорамы от другого объекта не принимается',
      () => deletePanorama(withPhotos.id, `panoramas/${shown.id}/подделка.jpg`), Invalid);

    // Переходы: дверь ведёт только в комнату ЭТОГО объекта, иначе она
    // однажды открылась бы в чужую квартиру.
    const bedroom = await putPanorama(withPhotos.id, jpeg, 'Спальня', { w: 4096, h: 1024 });
    await setLinks(withPhotos.id, pano.key, [
      { to: bedroom.key, yaw: 400, pitch: 120 },
      { to: 'panoramas/чужой/х.jpg', yaw: 0, pitch: 0 },
      { to: pano.key, yaw: 0, pitch: 0 },
    ]);
    const linked = (await panoramasOf(withPhotos.id)).find((p) => p.key === pano.key);
    check('чужая и сама-на-себя ссылки отброшены', linked?.links?.length === 1);
    check('поворот приведён к кругу, наклон ограничен',
      linked?.links?.[0].yaw === 40 && linked?.links?.[0].pitch === 90,
      JSON.stringify(linked?.links));

    await deletePanorama(withPhotos.id, bedroom.key);
    await deletePanorama(withPhotos.id, pano.key);
    check('панорама убирается и из записи',
      (await panoramasOf(withPhotos.id)).length === 0);

    // Снимки объекта. Импорт со старого сайта записал все адреса ОДНОЙ
    // строкой через вертикальную черту, и проверка «начинается с http»
    // пропускала склейку целиком: в src уходил несуществующий адрес, и
    // объект с пятью снимками показывал заглушку.
    const glued = ['https://x.test/a.jpg|https://x.test/b.jpg|/photos/c.jpg'];
    check('склейка адресов через черту разбирается',
      allPhotos(glued).length === 3, JSON.stringify(allPhotos(glued)));
    check('первым снимком берётся первый адрес склейки',
      firstPhoto(glued) === 'https://x.test/a.jpg', String(firstPhoto(glued)));
    check('черта ВНУТРИ адреса ссылку не режет',
      allPhotos(['https://x.test/a|b.jpg']).length === 1);
    check('обычный массив адресов не меняется',
      allPhotos(['https://x.test/a.jpg', 'https://x.test/b.jpg']).length === 2);
    check('массив объектов {url} по-прежнему читается',
      firstPhoto([{ url: 'https://x.test/a.jpg' }]) === 'https://x.test/a.jpg');
    check('мусор в поле снимков отбрасывается',
      allPhotos(['не ссылка', null, 42, {}]).length === 0);
    check('пустое поле снимков не падает',
      firstPhoto(null) === null && allPhotos(undefined).length === 0);

    // Проверка съёмки — чистые функции, и проверяются они как функции:
    // ни холста, ни картинок в Worker'е нет, а арифметика та же самая.
    const flat = (v: number, w: number, h: number) => {
      const data = new Float32Array(w * h).fill(v);
      return { data, w, h };
    };
    const noisy = (w: number, h: number) => {
      const data = new Float32Array(w * h);
      for (let i = 0; i < data.length; i++) data[i] = (i % 2) * 255;
      return { data, w, h };
    };

    check('ровная серая картинка считается размытой',
      sharpness(flat(128, 32, 32)) === 0);
    check('чересполосица считается резкой',
      sharpness(noisy(32, 32)) > 100, String(sharpness(noisy(32, 32))));
    check('средняя яркость считается', meanLuma(flat(100, 8, 8)) === 100);

    check('тёмная панорама получает замечание',
      checkPanorama(flat(20, 32, 16), 4096, 2048).some((i) => i.kind === 'dark'));
    check('смазанная панорама получает замечание',
      checkPanorama(flat(128, 32, 16), 4096, 2048).some((i) => i.kind === 'blurry'));
    check('обычный снимок опознаётся не как панорама',
      checkPanorama(null, 1600, 1200).some((i) => i.kind === 'narrow'));
    check('мелкая панорама получает замечание',
      checkPanorama(null, 1200, 400).some((i) => i.kind === 'small'));
    check('хорошая панорама замечаний не получает',
      checkPanorama(noisy(64, 32), 4096, 2048).length === 0,
      JSON.stringify(checkPanorama(noisy(64, 32), 4096, 2048)));

    // -----------------------------------------------------------------
    // Миниатюры
    // -----------------------------------------------------------------
    // Сжатие происходит в браузере, и проверить его здесь нечем: ни
    // холста, ни createImageBitmap в Worker'е нет. Зато проверяемо
    // главное — что миниатюра сохраняется, отдаётся, не считается
    // отдельным снимком и уходит вместе со снимком.

    const webpThumb = new Blob([new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 20, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1, 2, 3, 4,
    ])]);
    const withThumb = await putPhoto(withPhotos.id, jpeg, webpThumb);

    check('миниатюра сохраняется рядом',
      (await readPhoto(thumbKey(withThumb.key)))?.type === 'image/webp');

    // Главное про лимит: миниатюра — не снимок. Иначе агент загрузил бы
    // десять снимков и исчерпал лимит в двадцать.
    check('миниатюра не считается снимком',
      (await listPhotos(withPhotos.id)).filter((k) => k.includes('@thumb')).length === 0);
    check('снимков ровно два, а файлов больше',
      (await listPhotos(withPhotos.id)).length === 2
      && (await env.PHOTOS.list({ prefix: `objects/${withPhotos.id}/` })).objects.length === 3);

    // Правило вывода адреса обратимо: иначе по имени миниатюры не
    // восстановить полный снимок, а маршрут отдачи делает именно это.
    check('правило адреса миниатюры обратимо',
      fullKeyOf(thumbKey(withThumb.key)) === withThumb.key);
    check('адрес миниатюры выводится из адреса снимка',
      thumbOf(withThumb.url) === photoUrl(thumbKey(withThumb.key)));
    check('чужая ссылка миниатюры не получает',
      thumbOf('https://чужой.хостинг/1.jpg') === 'https://чужой.хостинг/1.jpg'
      && !isOwnPhoto('https://чужой.хостинг/1.jpg'));
    // Номер объекта с house.kg не шестнадцатеричный, снимок всё равно наш.
    const hk = '/photos/objects/hk-20693456a7b0c37ac7aa6-22336938/2400bad0-1c6d-4e28-9ed7-06880636b3a5.webp';
    check('снимок объекта, пришедшего с house.kg, узнаётся как свой',
      isOwnPhoto(hk) && thumbOf(hk) === `${hk}@thumb.webp`
      && photoKey(hk) === hk.slice('/photos/'.length)
      && !isOwnPhoto('/photos/objects/../2400bad0.webp'));

    // Чужие хранилища, которые умеют отдавать мелкий кадр, — просим их об
    // этом адресом. Список объектов тянул 7,5 МБ снимков ради картинок
    // 64×48 точек: каждый кадр приходил полным, под четыреста килобайт.
    check('house.kg отдаёт мелкий вариант',
      thumbOf('https://cdn.house.kg/house/images/c/8/9/abc_1200x900.jpg')
        === 'https://cdn.house.kg/house/images/c/8/9/abc_240x180.jpg');
    check('bucket.house.kg — то же хранилище, то же правило',
      thumbOf('https://bucket.house.kg/house/images/2/1/b/x_1200x900.jpg')
        === 'https://bucket.house.kg/house/images/2/1/b/x_240x180.jpg');
    check('Google Drive — по ширине в параметре',
      thumbOf('https://drive.google.com/thumbnail?id=1XEY&sz=w1600')
        === 'https://drive.google.com/thumbnail?id=1XEY&sz=w240');
    // Домен обязан совпасть целиком: иначе подставной хост, которому
    // достаточно начинаться похоже, получал бы наши адреса.
    check('похожий домен своим не считается',
      thumbOf('https://cdn.house.kg.чужой.сайт/x_1200x900.jpg')
        === 'https://cdn.house.kg.чужой.сайт/x_1200x900.jpg');
    // ГЛАВНОЕ правило: незнакомое хранилище не трогаем. Выдуманный
    // вариант, которого нет, — пустое место вместо снимка, и ошибка
    // эта тихая: в списке просто нет фотографии, а почему — не видно.
    check('незнакомое хранилище остаётся как есть',
      thumbOf('https://example.com/a/b_1200x900.jpg')
        === 'https://example.com/a/b_1200x900.jpg');

    // Запасной путь. Снимки, загруженные до появления сжатия, миниатюры не
    // имеют, а каталог всё равно попросит её — адрес он выводит по правилу,
    // не спрашивая хранилище. Без подстановки в карточке была бы дырка.
    check('без миниатюры отдаётся полный снимок',
      (await readPhoto(thumbKey(shot.key)))?.type === 'image/jpeg');

    // Миниатюра тоже приходит снаружи, тем же запросом: проверяется по
    // содержимому, как и снимок. Подделку кладём молча — терять из-за неё
    // сам снимок нельзя.
    const fakeThumb = new Blob(['<?php echo "и я картинка"; ?>']);
    const noThumb = await putPhoto(withPhotos.id, jpeg, fakeThumb);
    check('снимок принят, а миниатюра-подделка не положена',
      (await env.PHOTOS.get(noThumb.key)) !== null
      && (await env.PHOTOS.get(thumbKey(noThumb.key))) === null);
    check('вместо непринятой миниатюры отдаётся снимок',
      (await readPhoto(thumbKey(noThumb.key)))?.type === 'image/jpeg');

    // -----------------------------------------------------------------
    // Пересчёт миниатюр
    // -----------------------------------------------------------------
    // Нужен двум видам снимков: загруженным до появления сжатия и
    // пришедшим из браузеров без OffscreenCanvas. Второй случай не
    // исторический — он будет повторяться.
    //
    // Сам пересчёт делает браузер: уменьшить картинку в Worker'е нечем.
    // Здесь проверяется серверная половина — кого пускают, что находят и
    // что кладут.

    // anna к этому месту уже админ — её повысили в блоке про роли.
    const missing = await photosMissingThumb();

    // shot и noThumb миниатюр не имеют, withThumb имеет.
    check('перечень находит снимки без миниатюр',
      missing.keys.includes(shot.key) && missing.keys.includes(noThumb.key));
    check('снимок с миниатюрой в перечень не попадает',
      !missing.keys.includes(withThumb.key));
    check('сами миниатюры за снимки не считаются',
      missing.keys.every((k) => !k.includes('@thumb')));

    // Обзор всего хранилища — не дело рядового агента.
    await loginAs(db, vera);
    await throws('перечень закрыт для не-админа',
      () => photosMissingThumb(), Forbidden);

    // Права на запись — те же, что на правку объекта.
    await throws('чужую миниатюру не достроить',
      () => putThumb(withPhotos.id, shot.key, webpThumb), Forbidden);

    await loginAs(db, anna);

    // Ключ обязан принадлежать объекту: иначе чужим ключом подменяется
    // миниатюра соседнего объекта.
    await throws('ключ от другого объекта пересчёт не принимает',
      () => putThumb(withPhotos.id, `objects/${shown.id}/чужой.jpg`, webpThumb), Invalid);

    // Пересчёт достраивает к существующему, а не заводит новое: снимка
    // нет — и достраивать нечего.
    await throws('миниатюра без снимка не кладётся',
      () => putThumb(withPhotos.id, `objects/${withPhotos.id}/${'0'.repeat(8)}.jpg`, webpThumb),
      NotFound);

    // Содержимое проверяется и здесь: миниатюра приходит снаружи.
    await throws('подделка вместо миниатюры отвергается',
      () => putThumb(withPhotos.id, shot.key, fakeThumb), Invalid);

    await putThumb(withPhotos.id, shot.key, webpThumb);
    check('пересчёт кладёт миниатюру к старому снимку',
      (await readPhoto(thumbKey(shot.key)))?.type === 'image/webp');
    check('пересчёт не завёл нового снимка',
      (await listPhotos(withPhotos.id)).length === 3);

    const after = await photosMissingThumb();
    check('пересчитанный снимок из перечня уходит',
      !after.keys.includes(shot.key));

    await loginAs(db, anna);

    await deletePhoto(withPhotos.id, withThumb.key);
    check('миниатюра удаляется вместе со снимком',
      (await env.PHOTOS.get(thumbKey(withThumb.key))) === null);
    await deletePhoto(withPhotos.id, noThumb.key);

    // -----------------------------------------------------------------
    // Снимки доходят до формы правки списком, а не строкой
    // -----------------------------------------------------------------
    // В D1 колонка photos — текст с JSON; Postgres отдавал jsonb уже
    // разобранным. При переезде разница осталась незамеченной, потому что
    // страница правки приводила ответ через `as unknown as`. Проверка
    // типов замолчала, а страница падала в браузере на ЛЮБОМ объекте:
    // «.map is not a function». Нашлось это только загрузкой снимка на
    // живом сайте — ни один тест кабинета сюда не заглядывал.
    await updateObject(withPhotos.id, { photos: ['/photos/a.jpg', '/photos/b.jpg'] });
    const forEdit = await objectCard(withPhotos.id);

    check('карточка кабинета отдаёт снимки массивом, а не строкой',
      Array.isArray(forEdit?.photos));
    check('снимки в карточке те же, что записаны',
      forEdit?.photos.join('|') === '/photos/a.jpg|/photos/b.jpg');

    await updateObject(withPhotos.id, { photos: [] });

    await deletePhoto(withPhotos.id, shot.key);
    check('снимок удаляется', (await listPhotos(withPhotos.id)).length === 0);
    check('удалённый снимок не читается', (await readPhoto(shot.key)) === null);

    // Отдаём только ключи СВОЕГО вида, и это проверяется честно: кладём в
    // хранилище ключ чужого вида прямо, мимо putPhoto, и убеждаемся, что
    // маршрут отдачи его не отдаст.
    //
    // Проверять «не нашлось» бессмысленно: ненайденный ключ вернёт null и
    // без всякой проверки — именно так эта проверка однажды и оказалась
    // пустой.
    await env.PHOTOS.put('secrets/ключи.txt', 'не для посетителя');
    await env.PHOTOS.put('objects/../побег.txt', 'тоже не для него');

    check('ключ чужого вида не отдаётся, хотя он в хранилище есть',
      (await readPhoto('secrets/ключи.txt')) === null
      && (await env.PHOTOS.get('secrets/ключи.txt')) !== null);
    check('путь с «..» не отдаётся, хотя он в хранилище есть',
      (await readPhoto('objects/../побег.txt')) === null
      && (await env.PHOTOS.get('objects/../побег.txt')) !== null);

    // Распознавание форматов.
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);
    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
    ]);
    check('PNG распознаётся', sniff(png)?.type === 'image/png');
    check('WebP распознаётся', sniff(webp)?.type === 'image/webp');
    check('текст картинкой не считается',
      sniff(new TextEncoder().encode('не картинка')) === null);

    // -----------------------------------------------------------------
    // Инвариант 7: журнал
    // -----------------------------------------------------------------
    const audit = await db.prepare(
      `select count(*) as n from audit_log where entity_type = 'objects' and entity_id = ?`,
    ).bind(obj.id).first<{ n: number }>();
    check('инв.7: правки объекта записаны в журнал', (audit?.n ?? 0) >= 5,
      `записей: ${audit?.n}`);

    // -----------------------------------------------------------------
    // Инвариант 3: комиссия
    // -----------------------------------------------------------------
    const total = commissionTotal('sale', 55_000_000);
    const shares = commissionShares(total);
    check('инв.3: продажа — 2% цены', total === 1_100_000, `вышло ${total}`);
    check('инв.3: доли складываются ровно в итог',
      (shares.listing ?? 0) + (shares.closing ?? 0) === total);

    // Комиссия партнёру названа мандатом процентом ОТ СДЕЛКИ, а не
    // долей нашей комиссии: «отдаю 1 % с продажи» — это и есть то, как
    // условие звучит на рынке.
    const price = 55_000_000;
    const onePercent = commissionShares(total, { priceMinor: price, rate: 1, fee: null });
    check('партнёру — названный процент от цены',
      onePercent.closing === 550_000, `вышло ${onePercent.closing}`);
    check('остальное ведущему агенту, и итог сходится',
      (onePercent.listing ?? 0) + (onePercent.closing ?? 0) === onePercent.total);

    const halfPercent = commissionShares(total, { priceMinor: price, rate: 0.5, fee: null });
    check('дробный процент считается, а не округляется до целого',
      halfPercent.closing === 275_000, `вышло ${halfPercent.closing}`);

    const none = commissionShares(total, { priceMinor: price, rate: 0, fee: null });
    check('ноль значит ноль, а не умолчание',
      none.closing === 0 && none.listing === total);

    // Обещано больше, чем берём сами: итогом становится обещанное, и у
    // ведущего агента ноль. Отрицательная доля прятала бы ошибку в
    // условиях за арифметикой.
    const tooMuch = commissionShares(total, { priceMinor: price, rate: 3, fee: null });
    check('обещанное сверх своей комиссии не даёт отрицательной доли',
      tooMuch.closing === 1_650_000 && tooMuch.listing === 0
      && tooMuch.total === 1_650_000,
      `${tooMuch.listing}/${tooMuch.closing}/${tooMuch.total}`);

    check('процент не назван — прежнее правило, пополам',
      commissionShares(total, { priceMinor: price, rate: null, fee: null }).closing
        === commissionShares(total).closing);

    const odd = commissionTotal('rent', 30_001);
    const oddShares = commissionShares(odd);
    check('инв.3: нечётная сумма делится без потери',
      (oddShares.listing ?? 0) + (oddShares.closing ?? 0) === odd,
      `${oddShares.listing} + ${oddShares.closing} ≠ ${odd}`);

    // -----------------------------------------------------------------
    // Один человек — одна запись: телефон нормализуется
    // -----------------------------------------------------------------
    check('телефон: +996, 0700 и 700 дают один вид',
      normalizePhone('+996700112233') === normalizePhone('0700 11 22 33')
      && normalizePhone('0700 11 22 33') === normalizePhone('700112233'));

    const dup = await db.prepare(
      `insert into contact_phones (id, contact_id, phone, phone_normalized, is_primary, created_at)
       values (?, ?, ?, ?, 0, ?)`,
    ).bind(crypto.randomUUID(), owner?.contact_id ?? '', '+996 700 11 22 33',
           normalizePhone('+996700112233'), iso()).run().then(() => true).catch(() => false);
    check('один номер — один контакт: дубль отклонён схемой', dup === false);


    // --- Перенос каталога старого сайта -----------------------------------
    //
    // Главное здесь — ЧЕГО перенос не делает: не заводит объект из чужого
    // поискового запроса, не публикует и не переписывает то, что агент уже
    // правил. Выгрузка на 27 ноября 2026 года — 283 строки, из них 281
    // «Запрос».

    const csv = parseCsv(
      'id,title,description\n'
      + 'a,"Дом, с садом","строка\nвторая, с запятой и ""кавычками"""\n'
      + 'b,Квартира,\n',
    );
    check('CSV: поле с запятой и переводом строки прочитано целиком',
      csv.length === 2 && csv[0].title === 'Дом, с садом'
      && csv[0].description === 'строка\nвторая, с запятой и "кавычками"',
      JSON.stringify(csv[0]));

    const mapped = draftsFromCatalog([
      { id: 's1', deal: 'Аренда', status: 'опубликован', title: 'Дом', segment: 'Жильё',
        price: '150000 сом', per: '', rooms: '5', area: '156', floor: '1/1 этаж',
        district: 'Азия Молл', city: 'Бишкек', description: 'дом', actuality_at: '2026-11-12T12:36:58.772Z',
        photo_url: 'https://example.invalid/1.jpg' },
      { id: 's2', deal: 'Продажа', status: 'опубликован', title: 'Квартира', segment: 'Жильё',
        price: '145000 $', per: '', rooms: '2', area: '64', floor: '8/9 этаж',
        district: 'Бишкек', city: 'Бишкек', description: '', actuality_at: '' },
      { id: 's3', deal: 'Запрос', status: 'опубликован', title: 'Ищу комнату',
        price: '12000 сом', per: '/ мес', district: 'Джал', city: 'Бишкек' },
      { id: 's4', deal: 'Аренда', status: 'снят', title: 'Квартира', price: '500 $',
        per: '', district: 'Центр', city: 'Бишкек' },
      { id: 's5', deal: 'Аренда', status: 'опубликован', title: 'Квартира', price: '700 $',
        per: '/ м²/мес', district: 'Центр', city: 'Бишкек' },
      { id: 's6', deal: 'Аренда', status: 'опубликован', title: 'Яхта', price: '700 $',
        per: '', district: 'Центр', city: 'Бишкек' },
    ] as never);

    check('перенос: запрос объектом не становится',
      !mapped.drafts.some((d) => d.id === 's3')
      && mapped.skipped.some((s) => s.id === 's3' && s.why === 'не объявление, а запрос'));
    check('перенос: снятое с публикации не переносится',
      !mapped.drafts.some((d) => d.id === 's4'));
    check('перенос: цена за метр не кладётся туда, где цена за объект',
      !mapped.drafts.some((d) => d.id === 's5'));
    check('перенос: неизвестный вид жилья не угадывается',
      !mapped.drafts.some((d) => d.id === 's6'));

    const s1 = mapped.drafts.find((d) => d.id === 's1');
    const s2 = mapped.drafts.find((d) => d.id === 's2');
    check('перенос: сом и доллар разложены в минорные единицы',
      s1?.price_minor === 15000000 && s1?.currency === 'KGS'
      && s2?.price_minor === 14500000 && s2?.currency === 'USD',
      JSON.stringify([s1?.price_minor, s1?.currency, s2?.price_minor, s2?.currency]));
    check('перенос: «8/9 этаж» — восьмой из девяти',
      s2?.floor === 8 && s2?.floors_total === 9);
    check('перенос: адрес собран из вида и района',
      s1?.address === 'Дом, Азия Молл' && s1?.zone === 'Азия Молл', s1?.address);
    check('перенос: район, равный городу, в район не кладётся',
      s2?.zone === null, String(s2?.zone));

    // Теперь то же самое, но через настоящую базу снимка.
    const snapshotCsv = [
      'id,segment,deal,title,price,per,rooms,area,floor,district,city,status,description,actuality_at,photo_url',
      'site-1,Жильё,Аренда,Дом,150000 сом,,5,156,1/1 этаж,Азия Молл,Бишкек,опубликован,дом у парка,2026-11-12T12:36:58.772Z,https://example.invalid/1.jpg',
      'site-2,Жильё,Запрос,Ищу комнату,12000 сом,/ мес,1,,3,Джал,Бишкек,опубликован,ищу комнату,,',
    ].join('\n');

    await env.CATALOG.prepare(
      `insert or replace into public_catalog_snapshot
         (singleton, generated_at_ms, content_type, body, sha256, row_count)
       values (1, ?, 'text/csv', ?, '', 2)`,
    ).bind(Date.now(), snapshotCsv).run();

    // Хозяин черновиков — старший одобренный администратор. Проверяем
    // именно правило, а не заранее известный идентификатор: к этому месту
    // набора администраторы уже заведены предыдущими проверками.
    const chief = (await db.prepare(
      `select id from agents where role = 'admin' and status = 'approved'
        order by created_at limit 1`,
    ).first<{ id: string }>())?.id;

    const first = await importCatalog();
    check('перенос: из двух строк заведена одна — объявление, не запрос',
      first.imported === 1 && first.rows === 2 && first.skipped === 1,
      JSON.stringify({ imported: first.imported, rows: first.rows, skipped: first.skipped }));

    const landed = await db.prepare(
      'select id, publication_state, source, created_by_agent_id, price_minor, currency, zone from objects where id = ?',
    ).bind('site-1').first<{ publication_state: string; source: string; created_by_agent_id: string;
      price_minor: number; currency: string; zone: string }>();
    check('перенос: карточка приехала черновиком, с отметкой источника и хозяином',
      landed?.publication_state === 'draft' && landed?.source === IMPORT_SOURCE
      && landed?.created_by_agent_id === chief && landed?.price_minor === 15000000
      && landed?.currency === 'KGS' && landed?.zone === 'Азия Молл',
      JSON.stringify(landed));

    const rerun = await importCatalog();
    check('перенос идемпотентен: второй прогон дубликатов не плодит',
      rerun.imported === 0 && rerun.already === 1,
      JSON.stringify({ imported: rerun.imported, already: rerun.already }));

    // Агент поправил адрес и опубликовал — ночной прогон не вправе это
    // затереть. Проверяем не «не изменилось», а именно работу агента.
    await db.prepare(
      `update objects set address = ?, publication_state = 'published', updated_at = ?
        where id = ?`,
    ).bind('Чүй 120, кв. 5', iso(), 'site-1').run();
    await importCatalog();
    const afterEdit = await db.prepare(
      'select address, publication_state from objects where id = ?',
    ).bind('site-1').first<{ address: string; publication_state: string }>();
    check('перенос не трогает то, что агент уже правил',
      afterEdit?.address === 'Чүй 120, кв. 5' && afterEdit?.publication_state === 'published',
      JSON.stringify(afterEdit));


    // -----------------------------------------------------------------
    // Заявка собственника: другая сторона рынка в той же форме
    // -----------------------------------------------------------------
    {
      await loginAs(db, anna);

      // Адрес, присланный со стороны поиска, в заявку попасть не должен:
      // поля формы видны всем, и чужое поле не делает заявку чужой.
      const findId = await submitRequest({
        phone: '0555 10 20 30', deal: 'rent', district: 'Асанбай',
        address: 'Эркиндик 1', consent: true,
      });
      const find = await db.prepare(
        'select deal, offer_deal, address from requests where id = ?',
      ).bind(findId).first<{ deal: string | null; offer_deal: string | null; address: string | null }>();
      check('заявка на поиск остаётся поиском: ни стороны, ни адреса',
        find?.deal === 'rent' && find?.offer_deal === null && find?.address === null,
        JSON.stringify(find));

      const ownId = await submitRequest({
        phone: '0555 10 20 31', offer_deal: 'sale', deal: 'buy',
        address: 'Эркиндик 64б, кв. 12', budget_minor: 8_000_000,
        name: 'Нурлан', consent: true,
      });
      const own = await db.prepare(
        'select deal, offer_deal, address, budget_minor from requests where id = ?',
      ).bind(ownId).first<{ deal: string | null; offer_deal: string | null; address: string | null }>();
      // Направление поиска снимается: «продаю» и «ищу купить» в одной
      // строке читались бы по-разному в разных местах кабинета.
      check('заявка собственника: сторона записана, направление поиска снято',
        own?.offer_deal === 'sale' && own?.deal === null
          && own?.address === 'Эркиндик 64б, кв. 12',
        JSON.stringify(own));

      const offers = await requestFeed('offers');
      check('вкладка «от собственников» показывает только их',
        offers.rows.some((r) => r.id === ownId)
          && !offers.rows.some((r) => r.id === findId));

      const open = await requestFeed('open');
      check('заявка собственника не выпадает из общей ленты свободных',
        open.rows.some((r) => r.id === ownId));

      // Дольше ждущая — выше, хотя она старше; отвеченная — после всех.
      const setAt = (id: string, at: string, answered: string | null) => db.prepare(
        'update requests set created_at = ?, first_response_at = ? where id = ?')
        .bind(at, answered, id).run();
      const was = await db.prepare(
        'select id, created_at, first_response_at from requests where id in (?, ?)')
        .bind(ownId, findId).all<{ id: string; created_at: string; first_response_at: string | null }>();
      await setAt(findId, '2020-01-01T00:00:00.000Z', null);
      await setAt(ownId, '2020-01-02T00:00:00.000Z', null);
      const byWait = (await requestFeed('open')).rows.map((r) => r.id);
      await setAt(findId, '2020-01-01T00:00:00.000Z', '2020-01-01T00:10:00.000Z');
      const answeredLast = (await requestFeed('open')).rows.map((r) => r.id);
      for (const w of was.results) await setAt(w.id, w.created_at, w.first_response_at);
      check('первой стоит заявка, которая ждёт ответа дольше всех',
        byWait[0] === findId && byWait[1] === ownId
          && answeredLast[0] === ownId && answeredLast.at(-1) === findId,
        JSON.stringify([byWait.slice(0, 3), answeredLast.slice(-2)]));

      const counts = await requestCounts();
      check('заявки собственников считаются отдельным числом',
        counts.offers >= 1 && counts.free >= 2,
        JSON.stringify(counts));

      // Чужое значение стороны не роняет заявку: потерять её из-за кривого
      // поля хуже, чем принять как обычный поиск.
      const oddId = await submitRequest({ phone: '0555 10 20 32', offer_deal: 'подарю' });
      const odd = await db.prepare('select offer_deal from requests where id = ?')
        .bind(oddId).first<{ offer_deal: string | null }>();
      check('неизвестная сторона не роняет заявку, а просто не пишется',
        odd?.offer_deal === null, JSON.stringify(odd));
    }
    // Индекс рынка: разбор чужой страницы и запись наблюдений
    // -----------------------------------------------------------------
    //
    // Разбор проверяется на СНИМКЕ НАСТОЯЩЕЙ СТРАНИЦЫ house.kg, а не на
    // выдуманной разметке: парсер чужого сайта, проверенный на HTML,
    // который мы сами сочинили, проверяет только нашу фантазию.

    const housePage = parseSearchPage(houseKgPage, 'sale');

    check('разбор снимка берёт все карточки и ничего не теряет',
      housePage.cards.length === 3 && Object.keys(housePage.skipped).length === 0,
      `карточек ${housePage.cards.length}, отброшено ${JSON.stringify(housePage.skipped)}`);

    const houseFlat = housePage.cards[0];
    check('цена берётся, а не платёж по ипотеке',
      houseFlat.priceUsd === 270000 && houseFlat.priceKgs === 23652000,
      `${houseFlat.priceUsd} $ / ${houseFlat.priceKgs} сом`);

    check('заголовок разобран: комнаты, площадь, этаж из скольких',
      houseFlat.rooms === 2 && houseFlat.area === 92 && houseFlat.floor === 5 && houseFlat.floorsTotal === 10,
      JSON.stringify(houseFlat));

    // Та самая карточка, на которой разбор падал молча: цифра из номера
    // дома «Токомбаева 21/6» приклеивалась к цене.
    const houseGlued = housePage.cards[2];
    check('цифра из номера дома не приклеивается к цене',
      houseGlued.priceKgs === 25935000 && houseGlued.priceUsd === 296062,
      `${houseGlued.priceUsd} $ / ${houseGlued.priceKgs} сом`);

    check('повторённый город из адреса убран',
      houseGlued.address === 'Токомбаева 21/6', String(houseGlued.address));

    // Главная проверка о продавце. У этой карточки есть И бейдж
    // «Собственник», И подпись «От Avangard style». Поверить бейджу
    // значит набить список для обзвона агентствами.
    check('бейдж «Собственник» не перевешивает подпись агентства',
      houseGlued.sellerKind === 'agency' && houseGlued.sellerName === 'Avangard style',
      `${houseGlued.sellerKind} / ${houseGlued.sellerName}`);

    check('собственник без подписи агентства остаётся собственником',
      houseFlat.sellerKind === 'owner' && houseFlat.sellerName === null,
      `${houseFlat.sellerKind} / ${houseFlat.sellerName}`);

    check('сигналы актуальности сняты',
      houseFlat.views === 196 && houseFlat.favorites === 13 && houseFlat.bumped === true
      && houseFlat.marketNote === 'Выше рынка на 74.27%',
      JSON.stringify({ v: houseFlat.views, f: houseFlat.favorites, b: houseFlat.bumped }));

    // Возраст объявления словами. «Позавчера» содержит «вчера» внутри
    // себя — на этом разбор уже ошибался на целые сутки.
    const marketBase = Date.UTC(2026, 10, 27, 12, 0, 0);
    const hoursBack = (label: string) => {
      const at = bumpedAt(label, marketBase);
      return at === null ? null : Math.round((marketBase - Date.parse(at)) / 3600_000);
    };
    check('«4 часа назад» это четыре часа', hoursBack('4 часа назад') === 4,
      String(hoursBack('4 часа назад')));
    check('«позавчера» это двое суток, а не одни',
      hoursBack('позавчера') === 48, String(hoursBack('позавчера')));
    check('единица без числа читается как одна: «месяц назад»',
      hoursBack('месяц назад') === 720, String(hoursBack('месяц назад')));
    check('непонятный возраст не выдаётся за свежесть',
      bumpedAt('в прошлом веке', marketBase) === null);

    // Обход читал только Бишкек, и из-за этого в индексе не нашлось ни
    // одного НАШЕГО объявления: большинство их — загородные. Коды мест
    // взяты из хлебных крошек самих объявлений и проверены живым
    // запросом: выдача отдаёт заголовок с нужным названием.
    check('загородные места в обходе есть, а не только Бишкек',
      TOWNS['с. Бостери'] === 329 && TOWNS['с. Сары-Ой'] === 426
      && TOWNS['с. Кашка-Суу'] === 173 && TOWNS['Бишкек'] === 2,
      JSON.stringify(TOWNS));

    // Коммерции в обходе сперва не было: угаданные адреса отвечали 404.
    // Настоящий нашёлся в хлебных крошках объявления — «kommercheskaia»
    // через «ia». Угадать такое нельзя, и выдумывать было нельзя тоже.
    check('коммерция обходится по настоящему адресу площадки',
      SECTIONS.some((x) => x.kind === 'commercial' && x.deal === 'sale'
        && x.path === 'kupit-kommercheskaia-nedvijimost')
      && SECTIONS.some((x) => x.kind === 'commercial' && x.deal === 'rent'
        && x.path === 'snyat-kommercheskaia-nedvijimost'),
      SECTIONS.filter((x) => x.kind === 'commercial').map((x) => x.path).join(' '));

    check('у каждого раздела свой адрес, без повторов',
      new Set(SECTIONS.map((x) => x.path)).size === SECTIONS.length);

    check('первая страница раздела идёт без номера',
      searchUrl('kupit-kvartiru', 2) === 'https://www.house.kg/kupit-kvartiru?town=2'
      && searchUrl('kupit-kvartiru', 2, 3) === 'https://www.house.kg/kupit-kvartiru?town=2&page=3');

    check('подпись агентства без бейджа — это агентство',
      sellerOf('<div>От Этажи</div>').kind === 'agency');
    check('ни бейджа, ни подписи — честное «неизвестно»',
      sellerOf('<div>просто текст</div>').kind === 'unknown');

    // Телефон продавца НЕ делает объявление нашим. Префиксы 500/505/705
    // массовые, и обрезок «+996 500 …» попадается в карточке у кого
    // угодно. Когда вид продавца угадывался по нему, из одиннадцати
    // помеченных нашими объявлений нашими оказались три, а метка уходила
    // в сравнение цен. Проверка стоит здесь, чтобы догадка не вернулась.
    check('телефон с нашим префиксом сам по себе не делает объявление нашим',
      sellerOf('<div>+996 500 804 402</div>').kind === 'unknown'
      && sellerOf('<div>Собственник +996 505 123 456</div>').kind === 'owner');

    // --- сводная выдача продавца ---------------------------------------
    //
    // Проход по ней находит наши объявления целиком: по списку городов и
    // разделов шесть из шестидесяти шести терялись — четыре квартиры в
    // с. Кош-Кол, которого в TOWNS нет, участок и паркинг, раздела под
    // который в SECTIONS нет вовсе. Вид объекта в такой выдаче известен
    // только из заголовка карточки.

    check('выдача продавца: сделка из адреса, первая страница без номера',
      dealerUrl('sale', 40) === 'https://www.house.kg/kupit?dealer=40'
      && dealerUrl('rent', 40) === 'https://www.house.kg/snyat?dealer=40'
      && dealerUrl('rent', 40, 3) === 'https://www.house.kg/snyat?dealer=40&page=3');

    check('вид объекта читается из заголовка карточки',
      kindOf('<div>2-комн. кв., 92,6 м², 2 этаж из 9</div>') === 'flat'
      && kindOf('<div>Участок, 4,4 сотки</div>') === 'land'
      && kindOf('<div>Дом, 6 и более комнат</div>') === 'house'
      && kindOf('<div>Комната, 18 м²</div>') === 'room'
      && kindOf('<div>Паркинг</div>') === 'garage',
      [
        kindOf('<div>2-комн. кв., 92,6 м², 2 этаж из 9</div>'),
        kindOf('<div>Участок, 4,4 сотки</div>'),
        kindOf('<div>Дом, 6 и более комнат</div>'),
        kindOf('<div>Комната, 18 м²</div>'),
        kindOf('<div>Паркинг</div>'),
      ].join(' '));

    // «Коммерческая недвижимость, 280 м², 1 этаж» содержит и слово
    // «Коммерческая», и ничего похожего на квартиру, но проверяется
    // первой намеренно: в её описании попадаются и «дом», и «участок».
    check('коммерческая недвижимость не путается с домом и участком',
      kindOf('<div>Коммерческая недвижимость, 280 м², участок 5 соток</div>')
        === 'commercial');

    check('неразобранный заголовок — честный null, а не «квартира»',
      kindOf('<div>нечто небывалое</div>') === null);


    // --- аренда: одна валюта, обязательный срок, две вёрстки -----------
    //
    // Снимок аренды нужен отдельно от снимка продажи: там другая цена
    // (одна валюта со сроком), там есть посуточные объявления, и там
    // каждое объявление нарисовано ДВУМЯ карточками. На снимке продажи
    // ничего этого не видно, и разбор аренды был сломан, пока его не
    // прогнали по живой странице.

    const rentPage = parseSearchPage(houseKgRent, 'rent');

    check('две вёрстки одного объявления — это одно объявление',
      rentPage.cards.length === 2 && Object.keys(rentPage.skipped).length === 0,
      `объявлений ${rentPage.cards.length}, отброшено ${JSON.stringify(rentPage.skipped)}`);

    const monthly = rentPage.cards.find((c) => c.period === 'month');
    const daily = rentPage.cards.find((c) => c.period === 'day');

    check('месячная аренда берётся в сомах и со сроком',
      monthly?.priceKgs === 63000 && monthly?.priceUsd === null,
      JSON.stringify({ kgs: monthly?.priceKgs, usd: monthly?.priceUsd }));

    check('характеристики читаются и из сжатой карточки',
      monthly?.rooms === 3 && monthly?.area === 60 && monthly?.floorsTotal === 4,
      JSON.stringify(monthly));

    // Посуточная аренда — другой рынок. 3 800 в сутки и 63 000 в месяц
    // стоят в одной выдаче рядом; сложив их в одну медиану, получим
    // число, которого на рынке нет.
    check('посуточная аренда отличается от месячной',
      daily?.period === 'day' && daily?.priceKgs === 3800,
      JSON.stringify({ period: daily?.period, kgs: daily?.priceKgs }));

    // Счётчик фотографий стоит в карточке прямо перед ценой. В сплошном
    // тексте «30 306 250» выглядит правильно сгруппированным числом, и
    // цена аренды дома однажды уехала в тридцать раз. Разбор идёт по
    // узлам разметки: счётчик лежит в своём узле, цена в своём.
    check('счётчик фотографий не приклеивается к цене',
      JSON.stringify(parsePrices(
        '<div><span>30</span><span>306 250 ⃀</span><span>3 496 $</span></div>', 'rent',
      )) === JSON.stringify({ usd: 3496, kgs: 306250, period: 'month' }),
      JSON.stringify(parsePrices(
        '<div><span>30</span><span>306 250 ⃀</span><span>3 496 $</span></div>', 'rent')));

    check('пара валют без срока считается месячной',
      parsePrices('<div><span>306 250 ⃀</span><span>3 496 $</span></div>', 'rent')?.period
        === 'month');

    check('сказано про сутки, а срок не распознан — объявление не берётся',
      parsePrices('<div><span>посуточно</span><span>306 250 ⃀</span><span>3 496 $</span></div>',
        'rent') === null);

    check('аренда без срока не берётся вовсе',
      parsePrices('<div>63 000 ⃀</div>', 'rent') === null);

    // Платёж по ипотеке в карточке продажи назван «в мес». У цены
    // продажи срока не бывает, поэтому числа со сроком здесь не
    // рассматриваются вовсе — это вторая преграда после проверки курса.
    check('одинокое число со сроком не становится ценой продажи',
      parsePrices('<div>167 514 сом в мес</div>', 'sale') === null);

    check('участок: сотки переводятся в метры, а не идут как есть',
      specsOf('<div>участок, 8 соток</div>').area === 800,
      String(specsOf('<div>участок, 8 соток</div>').area));

    // --- запись наблюдений -------------------------------------------

    const marketSaved = await saveCards('sale', 'flat', 'Бишкек', housePage.cards, () => null);
    check('наблюдения заводятся', marketSaved.added === 3 && marketSaved.updated === 0,
      JSON.stringify(marketSaved));

    const priceRows = async () => (await db.prepare(
      'select count(*) as n from market_prices').first<{ n: number }>())?.n ?? -1;
    check('у каждого наблюдения записана первая цена', await priceRows() === 3,
      String(await priceRows()));

    // Повторный прогон теми же данными не заводит второй копии и не
    // пишет в историю ни строки: иначе за год на каждое объявление
    // накопилось бы 365 одинаковых записей.
    const marketSecond = await saveCards('sale', 'flat', 'Бишкек', housePage.cards, () => null);
    check('повторный прогон не задваивает объявление',
      marketSecond.added === 0 && marketSecond.updated === 3, JSON.stringify(marketSecond));
    check('цена, которая не менялась, в историю не пишется',
      marketSecond.priceChanged === 0 && await priceRows() === 3, String(await priceRows()));

    const firstSeen = await db.prepare(
      'select first_seen_at, last_seen_at from market_listings where source_id = ?',
    ).bind(housePage.cards[0].sourceId).first<{ first_seen_at: string; last_seen_at: string }>();

    // Подешевевшие объявления: ровно тот сигнал, ради которого история и
    // заведена.
    const cheaper = housePage.cards.map((c) => ({
      ...c,
      priceUsd: (c.priceUsd ?? 0) - 1000,
      priceKgs: (c.priceKgs ?? 0) - 87000,
    }));
    const marketThird = await saveCards('sale', 'flat', 'Бишкек', cheaper, () => null);
    check('снижение цены попадает в историю',
      marketThird.priceChanged === 3 && await priceRows() === 6,
      `${marketThird.priceChanged} изменений, строк ${await priceRows()}`);

    const marketAfter = await db.prepare(
      'select first_seen_at, price_usd_minor from market_listings where source_id = ?',
    ).bind(housePage.cards[0].sourceId).first<{ first_seen_at: string; price_usd_minor: number }>();
    check('дата первой встречи не переписывается',
      marketAfter?.first_seen_at === firstSeen?.first_seen_at,
      `${firstSeen?.first_seen_at} → ${marketAfter?.first_seen_at}`);
    check('новая цена встала на место прежней',
      marketAfter?.price_usd_minor === ((housePage.cards[0].priceUsd ?? 0) - 1000) * 100,
      String(marketAfter?.price_usd_minor));

    // Исчезнувшие. Помечаются, а не удаляются: проданное по известной
    // цене говорит о рынке честнее, чем висящее.
    const marketFuture = new Date(Date.now() + 60_000).toISOString();
    const goneCount = await markGone('sale', 'flat', 'Бишкек', marketFuture);
    check('пропавшие из выдачи помечаются', goneCount === 3, String(goneCount));

    const sizeGone = await marketSize();
    check('помеченные не считаются живыми',
      sizeGone.live === 0 && sizeGone.gone === 3, JSON.stringify(sizeGone));

    // Объявление вернулось в выдачу — пометка снимается сама.
    await saveCards('sale', 'flat', 'Бишкек', housePage.cards, () => null);
    const sizeBack = await marketSize();
    check('вернувшееся объявление снова живое',
      sizeBack.live === 3 && sizeBack.gone === 0, JSON.stringify(sizeBack));
    // -----------------------------------------------------------------
    // Исчезнувшие: по каким основаниям ставится пометка
    //
    // ГЛАВНАЯ ПРОВЕРКА ВСЕГО ЭТОГО БЛОКА — первая. До 3 декабря 2026
    // раздел помечал мёртвым всё, что не попало в пять прочитанных
    // страниц, и в Бишкеке это было около двухсот живых объявлений
    // каждую ночь. Ошибка не в обходе: оценка считает медиану по живым,
    // то есть считалась по сотне самых свежих объявлений вместо всего
    // собранного индекса.
    //
    // ГОРОД У ВСЕХ ЭТИХ СТРАНИЦ СВОЙ, выдуманный. Город берётся из
    // адреса в карточке, а не из аргумента обхода, и без подмены
    // проверочные объявления легли бы в бишкекский сегмент и испортили
    // бы медиану в проверках оценки ниже.
    // -----------------------------------------------------------------

    const GONE_CITY = 'Тест-Исчезание';

    // Страница раздела на любой номер: карточки свои на каждой странице,
    // пустой страницы не бывает — то есть раздел больше, чем мы читаем.
    const sectionPage = (page: number) =>
      houseKgPage
        .replace(/\/details\/([^"?#]+)/g, `/details/p${page}-$1`)
        .replaceAll('Бишкек', GONE_CITY);

    const crawlFetch = globalThis.fetch;
    const servePages = (pageOf: (page: number) => string | null) => {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        const page = Number(url.match(/[?&]page=(\d+)/)?.[1] ?? '1');
        const html = pageOf(page);
        if (html === null) return new Response('', { status: 404 });
        return new Response(html, { status: 200 });
      }) as typeof fetch;
    };

    const goneCity = async () => {
      const row = await db.prepare(
        `select
           sum(case when gone_at is null then 1 else 0 end) as live,
           sum(case when gone_at is null then 0 else 1 end) as gone
         from market_listings where city = ?`,
      ).bind(GONE_CITY).first<{ live: number; gone: number }>();
      return { live: row?.live ?? 0, gone: row?.gone ?? 0 };
    };

    // Большой раздел: пять страниц прочитано, конца не видно.
    servePages((page) => sectionPage(page));
    const deepSection = await crawlSection(
      'sale', 'garage', 'test-deep', GONE_CITY, 1, new Date().toISOString(),
    );
    check('большой раздел не считается прочитанным до конца',
      deepSection.pages === 5 && deepSection.exhausted === false,
      `страниц ${deepSection.pages}, до конца ${deepSection.exhausted}`);
    check('пять страниц большого раздела завели объявления',
      deepSection.added === 15 && (await goneCity()).live === 15,
      `заведено ${deepSection.added}, живых ${JSON.stringify(await goneCity())}`);

    // Та же пятёрка страниц ещё раз, но со сдвигом: прошлые объявления
    // «сползли» ниже и в выдачу не попали. Живыми они обязаны остаться.
    // ЭТО И ЕСТЬ ТА САМАЯ ОШИБКА: прежний обход пометил бы здесь все
    // пятнадцать — то есть всё, что собрал вчера.
    servePages((page) => sectionPage(page + 5));
    const deepAgain = await crawlSection(
      'sale', 'garage', 'test-deep', GONE_CITY, 1, new Date().toISOString(),
    );
    const afterSlide = await goneCity();
    check('сползшее ниже пятой страницы остаётся живым',
      deepAgain.gone === 0 && afterSlide.gone === 0 && afterSlide.live === 30,
      `помечено ${deepAgain.gone}, в городе ${JSON.stringify(afterSlide)}`);

    // Маленький раздел: вторая страница повторяет первую — так площадка
    // отвечает на страницу за последней. Это и есть конец раздела, и
    // только здесь отсутствие объявления что-то доказывает.
    servePages(() => sectionPage(101));
    const smallSection = await crawlSection(
      'sale', 'garage', 'test-small', GONE_CITY, 1, new Date().toISOString(),
    );
    check('повтор последней страницы читается как конец раздела',
      smallSection.exhausted === true && smallSection.pages === 2
      && smallSection.cards === 3,
      `до конца ${smallSection.exhausted}, страниц ${smallSection.pages}`
      + `, карточек ${smallSection.cards}`);
    check('прочитанный до конца раздел помечает исчезнувших',
      smallSection.gone === 30 && (await goneCity()).gone === 30,
      `помечено ${smallSection.gone}, в городе ${JSON.stringify(await goneCity())}`);

    // Площадка недоступна: ни одной страницы, ни одной пометки. Иначе
    // сутки чужих неполадок вычистили бы раздел целиком.
    servePages(() => null);
    const deadSection = await crawlSection(
      'sale', 'garage', 'test-dead', GONE_CITY, 1, new Date().toISOString(),
    );
    check('недоступная площадка никого не помечает',
      deadSection.pages === 0 && deadSection.exhausted === false
      && deadSection.gone === 0 && (await goneCity()).gone === 30,
      `страниц ${deadSection.pages}, помечено ${deadSection.gone}`);

    globalThis.fetch = crawlFetch;

    // -----------------------------------------------------------------
    // Поимённая проверка: ответ площадки и очередь
    // -----------------------------------------------------------------

    check('снятое объявление: страница поиска вместо объявления',
      listingVerdict(200, '<html>Найдено 13 829 объявлений</html>') === 'gone',
      'двести и подменённая страница — это снятое объявление');
    check('живое объявление: разметка на месте',
      listingVerdict(200, '<script type="application/ld+json">{"@type":'
        + '"RealEstateListing"}</script>') === 'live', 'разметка есть');
    check('несуществующий адрес — снято', listingVerdict(404, '') === 'gone', '404');
    check('страница «Объявление неактивно» — тоже снято',
      listingVerdict(200, '{"@type":"RealEstateListing","offers":{"availability":'
        + '"https://schema.org/OutOfStock"}}') === 'gone');

    // --- Сверка своих объектов с house.kg -----------------------------
    {
      const keepFetch = globalThis.fetch;
      const watcher = await seedAgent(db, 'watcher');
      const past = '2026-12-01T00:00:00.000Z';
      const put = async (n: string, state: string, cents: number, cur: string, source: string | null = HOUSE_SOURCE) => {
        const id = `hk-abc${n}-10${n}`;
        await db.prepare(
          `insert into objects (id, kind, deal_type, address, price_minor, currency, publication_state,
                                published_at, actual_at, source, created_by_agent_id, created_at, updated_at)
           values (?, 'flat', 'sale', 'Сверочная 1', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(id, cents, cur, state, past, past, source, watcher, past, past).run();
        return id;
      };
      // Как на площадке: данные кусками, рядом чужое похожее с другой ценой.
      const pageOf = (id: string, live: boolean, usd: number, kgs: number, cur: 1 | 2) => {
        const own = id.slice(3);
        const q = (t: string) => t.replace(/"/g, '\\"');
        return `<script type="application/ld+json">{"@type":"RealEstateListing","offers":{"price":${kgs},`
          + `"availability":"https://schema.org/${live ? 'InStock' : 'OutOfStock'}"}}</script>`
          + '<script>self.__next_f.push([1,"' + q(`{"slug":"${own}","currency_id":${cur},"status":1,"pri`)
          + '"])</script><script>self.__next_f.push([1,"'
          + q(`ces":[{"id":1,"price":${kgs},"m2_price":1},{"id":2,"price":${usd},"m2_price":2}]},`
            + '{"slug":"ffff-999","currency_id":1,"prices":[{"id":1,"price":5},{"id":2,"price":6}]}') + '"])</script>';
      };
      check('цена читается своя, а не похожего объявления, и валюта продавца',
        JSON.stringify(offerOf(pageOf('hk-abc0-100', true, 260000, 22776000, 2), 'abc0-100'))
          === '{"kgs":2277600000,"usd":26000000,"currency":"USD"}',
        JSON.stringify(offerOf(pageOf('hk-abc0-100', true, 260000, 22776000, 2), 'abc0-100')));

      const same = await put('1', 'published', 9_000_000, 'USD');
      const off = await put('2', 'published', 9_000_000, 'USD');
      const cheaper = await put('3', 'published', 8_900_000, 'USD');
      const near = await put('4', 'published', 35_040_000, 'KGS');
      const up = await put('5', 'withdrawn', 9_000_000, 'USD');
      const mute = await put('6', 'published', 9_000_000, 'USD');
      const own = await put('7', 'published', 9_000_000, 'USD', null);
      const draft = await put('8', 'draft', 9_000_000, 'USD');
      const pages: Record<string, string> = {
        [same]: pageOf(same, true, 90000, 7884000, 2),
        [off]: pageOf(off, false, 90000, 7884000, 2),
        [cheaper]: pageOf(cheaper, true, 90000, 7884000, 2),
        [near]: pageOf(near, true, 4000, 350640, 2),
        [up]: pageOf(up, true, 90000, 7884000, 2),
      };
      const asked: string[] = [];
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const id = `hk-${String(input).split('/').pop()}`;
        asked.push(id);
        return pages[id] ? new Response(pages[id]) : new Response('', { status: 503 });
      }) as typeof fetch;
      const seen = await watchHouse(100);
      const again = await watchHouse(100);
      globalThis.fetch = keepFetch;
      check('сверяются опубликованные и снятые, черновики и заведённые у нас — нет',
        [same, off, cheaper, near, up, mute].every((id) => asked.includes(id))
        && !asked.includes(own) && !asked.includes(draft) && seen.asked === asked.length,
        JSON.stringify([seen, asked]));
      check('второй раз за сутки страницы не спрашиваются', again.asked === 0);

      const gaps = async () => Object.fromEntries((await db.prepare(
        `select o.id, ${HOUSE_GAP} as gap from objects o where o.address = 'Сверочная 1'`,
      ).all<{ id: string; gap: string | null }>()).results.map((r) => [r.id, r.gap]));
      const g = await gaps();
      check('расхождение названо верно, пересчёт по курсу и молчание площадки — не расхождение',
        g[same] === null && g[off] === 'off' && g[cheaper] === 'price' && g[near] === null
        && g[up] === 'up' && g[mute] === null && g[draft] === null, JSON.stringify(g));
      check('фильтр списка показывает ровно их',
        (await objectList({ view: 'all', house: true, perPage: 200 })).rows
          .filter((r) => r.address.startsWith('Сверочная')).map((r) => r.id).sort().join()
          === [off, cheaper, up].sort().join());
      check('без Telegram расхождения в сводку не собираются',
        !(await dailyDigests()).some((x) => x.agent_id === watcher));
      await db.prepare('update agents set telegram_id = 555000444 where id = ?').bind(watcher).run();
      const note = (await dailyDigests()).find((x) => x.agent_id === watcher)?.body ?? '';
      check('расхождения с house.kg приходят в утренней сводке по видам, со ссылкой на свои',
        note.includes('Проверьте с house.kg (3):')
        && note.includes('там снято, у нас на сайте (1): Сверочная 1')
        && note.includes('у нас снято, там висит (1)') && note.includes('разная цена (1)')
        && note.includes('/cabinet/objects?house=1&src=me'), note);
      await db.prepare('update agents set telegram_id = null where id = ?').bind(watcher).run();
      await db.prepare('update objects set actual_at = ? where id = ?').bind(iso(), off).run();
      check('агент подтвердил после снятия — больше не напоминаем', (await gaps())[off] === null);
      await db.prepare("delete from objects where address = 'Сверочная 1'").run();
      check('сверка уходит вместе с объектом',
        (await db.prepare("select count(*) as n from house_checks where object_id like 'hk-abc%'")
          .first<{ n: number }>())?.n === 0);
    }
    check('чужая неполадка не ответ про объявление',
      listingVerdict(500, '') === 'unknown' && listingVerdict(403, '') === 'unknown',
      'пятисотый и 403 — неизвестность, а не удаление');

    // Очередь: кого дольше всех не видели, того первым. Свежих в ней
    // быть не должно — они просто сползли ниже пятой страницы вчера.
    const staleRows = await db.prepare(
      `select id from market_listings
        where city = ? and gone_at is null order by id limit 3`,
    ).bind(GONE_CITY).all<{ id: string }>();
    const [oldRow, midRow, freshRow] = staleRows.results;
    if (!oldRow || !midRow || !freshRow) throw new Error('нет строк для очереди');

    const daysAgo = (n: number) =>
      new Date(Date.now() - n * 86_400_000).toISOString();
    // Сроки считаются от самой настройки, а не вписаны числами: если
    // STALE_DAYS изменят, проверка обязана проверять новое окно.
    for (const [row, days] of [
      [oldRow, STALE_DAYS * 10], [midRow, STALE_DAYS + 2], [freshRow, 1],
    ] as const) {
      await db.prepare('update market_listings set last_seen_at = ? where id = ?')
        .bind(daysAgo(days), row.id).run();
    }

    const goneQueue = await staleListings(500, daysAgo(STALE_DAYS));
    const queueIds = goneQueue.map((q) => q.id);
    check('в очередь попадают только давно не виденные',
      queueIds.includes(oldRow.id) && queueIds.includes(midRow.id)
      && !queueIds.includes(freshRow.id),
      `в очереди ${goneQueue.length}`);
    check('первым в очереди — кого дольше всех не видели',
      queueIds.indexOf(oldRow.id) < queueIds.indexOf(midRow.id),
      `${queueIds.indexOf(oldRow.id)} против ${queueIds.indexOf(midRow.id)}`);

    // Живое объявление уходит из очереди, не меняя пометки: иначе одни и
    // те же двести строк стояли бы в её начале каждую ночь.
    await touchSeen(oldRow.id);
    const afterTouch = await staleListings(500, daysAgo(STALE_DAYS));
    const touched = await db.prepare(
      'select gone_at from market_listings where id = ?',
    ).bind(oldRow.id).first<{ gone_at: string | null }>();
    check('подтверждённое живым уходит из очереди и остаётся живым',
      !afterTouch.map((q) => q.id).includes(oldRow.id) && touched?.gone_at === null,
      `в очереди ${afterTouch.length}, пометка ${touched?.gone_at}`);

    await confirmGone(midRow.id);
    const goneConfirmed = await db.prepare(
      'select gone_at from market_listings where id = ?',
    ).bind(midRow.id).first<{ gone_at: string | null }>();
    const afterConfirm = await staleListings(500, daysAgo(STALE_DAYS));
    check('подтверждённое снятым помечается и уходит из очереди',
      goneConfirmed?.gone_at !== null
      && !afterConfirm.map((q) => q.id).includes(midRow.id),
      `пометка ${goneConfirmed?.gone_at}, в очереди ${afterConfirm.length}`);

    // Выдуманный город убирается: ниже считается медиана рынка, и
    // тридцать проверочных гаражей в ней не нужны.
    await db.prepare('delete from market_listings where city = ?')
      .bind(GONE_CITY).run();

    // -----------------------------------------------------------------
    // Глубокое чтение разделов: закладка, очередь, конец раздела
    //
    // Ночной обход берёт пять страниц из примерно 690 в бишкекских
    // квартирах. Глубина набирается порциями, и всё решение — это две
    // вещи: какой раздел читать следующим и где кончается раздел.
    // -----------------------------------------------------------------

    check('разделов столько же, сколько видов на города',
      allSections().length === 36
      && allSections().every((x) => x.path !== '' && x.town > 0),
      `разделов ${allSections().length}`);

    const sec = (deal: 'sale' | 'rent', kind: string, city: string): Section =>
      ({ deal, kind: kind as Section['kind'], city, path: 'p', town: 1 });
    const three = [sec('sale', 'flat', 'А'), sec('sale', 'flat', 'Б'), sec('sale', 'flat', 'В')];
    const cur = (
      city: string, readAt: string, sweptAt: string | null,
      found: number | null = 10_000, nextPage = 6,
    ) => ({
      deal: 'sale' as const, kind: 'flat' as const, city,
      nextPage, lastIds: '', sweptAt, readAt, found,
    });

    check('страниц в разделе — по двадцать объявлений, остаток с хвостом',
      pagesOf(13_635) === 682 && pagesOf(22) === 2 && pagesOf(20) === 1,
      `${pagesOf(13_635)}, ${pagesOf(22)}, ${pagesOf(20)}`);

    check('непрочитанных страниц: до конца раздела от закладки',
      depthLeft(cur('А', NEVER_READ, null, 13_635, 16)) === 667
      && depthLeft(cur('А', NEVER_READ, null, 22, 6)) === -3,
      `${depthLeft(cur('А', NEVER_READ, null, 13_635, 16))}`);

    check('раздел без размера смотрим первым: неизвестность не ноль',
      depthLeft(cur('А', NEVER_READ, null, null, 6)) === Number.MAX_SAFE_INTEGER,
      'null — это «надо посмотреть», а не «нечего читать»');

    check('никогда не читанный раздел идёт первым',
      pickDue(three, [cur('А', '2026-12-03T00:00:00Z', null)], '2026-12-02T00:00:00Z')
        ?.city === 'Б', 'у Б нет даже размера');

    // ГЛАВНОЕ ПРАВИЛО. Короткий раздел не берёт порцию, даже если его
    // не читали дольше всех: глубокой части у него нет вовсе. Именно это
    // и случилось на живой площадке — две порции ушли на комнаты с 22 и
    // 33 объявлениями, пока квартиры с 13 600 ждали очереди.
    check('порцию берёт раздел с бо́льшим непрочитанным остатком',
      pickDue(three, [
        cur('А', '2026-12-03T00:00:00Z', null, 13_635, 16),
        cur('Б', '2026-01-01T00:00:00Z', null, 22, 6),
        cur('В', '2026-12-02T00:00:00Z', null, 2_000, 6),
      ], '2026-11-30T00:00:00Z')?.city === 'А',
      'у А 667 непрочитанных страниц, у В 95, у Б ни одной');

    check('короткий раздел не читается вовсе, сколько бы ни ждал',
      pickDue([three[1]], [cur('Б', '2026-01-01T00:00:00Z', null, 22, 6)],
        '2026-11-30T00:00:00Z') === null,
      'раздел короче окна ночного обхода — глубины в нём нет');

    check('на равных остатках вперёд идёт тот, кого дольше не читали',
      pickDue(three, [
        cur('А', '2026-12-03T00:00:00Z', null, 2_000, 6),
        cur('Б', '2026-12-01T00:00:00Z', null, 2_000, 6),
        cur('В', '2026-12-02T00:00:00Z', null, 2_000, 6),
      ], '2026-11-30T00:00:00Z')?.city === 'Б', 'у Б самая старая дата чтения');

    // Дочитанное до конца ждёт сутки — на случай, когда размер наврал или
    // объявления добавились между порциями.
    check('недавно дочитанный раздел пропускается',
      pickDue(three, [
        cur('А', '2026-12-03T00:00:00Z', null, 5_000, 6),
        cur('Б', '2026-12-01T00:00:00Z', '2026-12-03T00:00:00Z', 9_000, 6),
        cur('В', '2026-12-02T00:00:00Z', null, 2_000, 6),
      ], '2026-12-02T00:00:00Z')?.city === 'А',
      'у Б остаток больше всех, но он дочитан час назад; из прочих А больше');

    check('когда все дочитаны недавно, читать нечего',
      pickDue(three, three.map((x) => cur(x.city, '2026-12-01T00:00:00Z', '2026-12-03T00:00:00Z')),
        '2026-12-02T00:00:00Z') === null, 'ждём сутки, а не читаем по кругу');

    check('число объявлений берётся со страницы, неразрывный пробел не мешает',
      foundCount('<span>Найдено 13 635 объявлений</span>') === 13_635
      && foundCount('Найдено 22 объявления') === 22,
      String(foundCount('<span>Найдено 13 635 объявлений</span>')));

    check('заготовка перевода за ответ не принимается',
      foundCount('\\"found\\":\\"Найдено {count} объявлений\\"') === null,
      'нужна цифра, а не {count}');

    // Живой проход по подменённой площадке: раздел из двух глубоких
    // страниц, за которыми она отдаёт последнюю снова.
    const DEEP_CITY = 'Тест-Глубина';
    const deepFetch = globalThis.fetch;
    const deepAsked: number[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      const page = Number(url.match(/[?&]page=(\d+)/)?.[1] ?? '1');
      deepAsked.push(page);
      // Шестая и седьмая — свои, дальше площадка повторяет седьмую.
      const shown = Math.min(page, 7);
      return new Response(
        houseKgPage
          .replace(/\/details\/([^"?#]+)/g, `/details/d${shown}-$1`)
          .replaceAll('Бишкек', DEEP_CITY),
        { status: 200 },
      );
    }) as typeof fetch;

    // Закладки ставим всем разделам, кроме одного: он и будет выбран.
    const pickMe = allSections()[0];
    for (const section of allSections().slice(1)) {
      await saveCursor(section, { nextPage: 6, lastIds: '', sweptAt: null });
    }

    const deepFirst = await crawlDeep(10);
    check('порция читает с шестой страницы, а не с первой',
      deepFirst.fromPage === FIRST_DEEP_PAGE && deepAsked[0] === FIRST_DEEP_PAGE,
      `с ${deepFirst.fromPage}, спросили ${deepAsked[0]}`);
    check('выбран раздел без закладки',
      deepFirst.section?.deal === pickMe.deal
      && deepFirst.section?.kind === pickMe.kind
      && deepFirst.section?.city === pickMe.city,
      JSON.stringify(deepFirst.section));
    check('повтор последней страницы кончает раздел, а не читается вечно',
      deepFirst.swept === true && deepFirst.pages === 3 && deepFirst.cards === 6,
      `до конца ${deepFirst.swept}, страниц ${deepFirst.pages}`
      + `, карточек ${deepFirst.cards}`);
    check('глубокие объявления попали в индекс',
      deepFirst.added === 6, `заведено ${deepFirst.added}`);

    const sweptRow = (await cursors()).find((c) => c.deal === pickMe.deal
      && c.kind === pickMe.kind && c.city === pickMe.city);
    check('дочитанный раздел начинается заново с шестой, отпечаток стёрт',
      sweptRow?.nextPage === FIRST_DEEP_PAGE && sweptRow?.lastIds === ''
      && sweptRow?.sweptAt !== null,
      JSON.stringify(sweptRow));

    // Тот же конец раздела, но на границе порций — ЭТО И ЕСТЬ ТО, ЗАЧЕМ
    // ОТПЕЧАТОК ЗАВЕДЁН. Прошлая порция кончилась на седьмой странице;
    // новая начинается с восьмой, и площадка отдаёт ей седьмую снова.
    // Внутри порции сравнивать не с чем — только с отпечатком.
    const page7 = parseSearchPage(
      houseKgPage.replace(/\/details\/([^"?#]+)/g, '/details/d7-$1')
        .replaceAll('Бишкек', DEEP_CITY),
      pickMe.deal,
    ).cards.map((c) => c.sourceId).join(',');
    // Состояние ставим запросом, а не saveCursor(): тот нарочно НЕ
    // забывает прошлую дату «дочитан до конца», а здесь нужен раздел в
    // середине обхода, которого ждать сутки не надо.
    await db.prepare(
      `update market_cursors set next_page = 8, last_ids = ?, swept_at = null
        where deal_type = ? and kind = ? and city = ?`,
    ).bind(page7, pickMe.deal, pickMe.kind, pickMe.city).run();
    await db.prepare(
      `update market_cursors set swept_at = ?
        where not (deal_type = ? and kind = ? and city = ?)`,
    ).bind(new Date().toISOString(), pickMe.deal, pickMe.kind, pickMe.city).run();
    const deepBorder = await crawlDeep(10);
    check('повтор на границе порций кончает раздел по отпечатку',
      deepBorder.section?.city === pickMe.city && deepBorder.fromPage === 8
      && deepBorder.swept === true && deepBorder.pages === 1
      && deepBorder.cards === 0,
      `с ${deepBorder.fromPage}, страниц ${deepBorder.pages}`
      + `, карточек ${deepBorder.cards}, до конца ${deepBorder.swept}`);

    // Молчание площадки: закладка обязана остаться на месте, а не
    // объявить раздел дочитанным.
    await db.prepare(
      `update market_cursors set next_page = 40, last_ids = 'x', swept_at = null,
              read_at = '2026-01-01T00:00:00Z'
        where deal_type = ? and kind = ? and city = ?`,
    ).bind(pickMe.deal, pickMe.kind, pickMe.city).run();
    globalThis.fetch = (async () => new Response('', { status: 503 })) as typeof fetch;
    const deepSilent = await crawlDeep(10);
    const silentRow = (await cursors()).find((c) => c.deal === deepSilent.section?.deal
      && c.kind === deepSilent.section?.kind && c.city === deepSilent.section?.city);
    check('молчание площадки не двигает закладку и не кончает раздел',
      deepSilent.pages === 0 && deepSilent.swept === false
      && silentRow?.nextPage === deepSilent.fromPage,
      `страниц ${deepSilent.pages}, закладка ${silentRow?.nextPage}`
      + ` против ${deepSilent.fromPage}`);
    check('но внимание разделу зачтено — очередь идёт дальше',
      silentRow !== undefined && silentRow.readAt > '2026-12-03',
      `дата чтения ${silentRow?.readAt}`);

    globalThis.fetch = deepFetch;
    await db.prepare('delete from market_listings where city = ?').bind(DEEP_CITY).run();
    await db.prepare('delete from market_cursors').run();


    // -----------------------------------------------------------------
    // Оценка по сопоставимым
    // -----------------------------------------------------------------

    const comp = (priceMinor: number, area: number, rooms = 2): Comparable => ({
      id: crypto.randomUUID(), url: 'https://www.house.kg/details/x',
      priceMinor, area, rooms, address: null, sellerKind: 'unknown', bumpedAt: null,
      postedAt: null, firstSeenAt: null, dropPercent: 0, risePercent: 0, floor: null, condition: null, novelty: null, year: null, place: null,
    });

    check('медиана берёт середину, а не среднее',
      median([1, 2, 3, 4, 100]) === 3, String(median([1, 2, 3, 4, 100])));
    check('квантиль считается с интерполяцией',
      quantile([10, 20, 30, 40], 0.5) === 25, String(quantile([10, 20, 30, 40], 0.5)));

    // На четырёх объявлениях медиана — среднее двух средних, и одно
    // кривое двигает её заметно. Поэтому ниже пяти — отказ.
    check('на четырёх похожих оценки не бывает',
      valuate([comp(100, 1), comp(110, 1), comp(120, 1), comp(130, 1)], 50, 'точно') === null);

    const even = valuate(
      [comp(1000_00, 50), comp(1100_00, 50), comp(1200_00, 50),
       comp(1300_00, 50), comp(1400_00, 50)], 50, 'точно',
    );
    check('вилка это четверть и три четверти рынка, а не «плюс-минус»',
      even?.lowMinor === 1100_00 && even?.midMinor === 1200_00 && even?.highMinor === 1300_00,
      JSON.stringify({ l: even?.lowMinor, m: even?.midMinor, h: even?.highMinor }));

    // Главное, ради чего медиана. В индексе лежит НАСТОЯЩЕЕ объявление
    // «комната 20 м² за 2 002 810 $»: так написал продавец, курс там
    // сходится, то есть разбор не ошибся. Среднее от такой строки уезжает
    // в разы.
    const withJunk = valuate(
      [comp(1000_00, 50), comp(1100_00, 50), comp(1200_00, 50),
       comp(1300_00, 50), comp(1400_00, 50), comp(2_002_810_00, 50)], 50, 'точно',
    );
    check('объявление с безумной ценой не двигает оценку',
      withJunk !== null && withJunk.midMinor === 1250_00,
      String(withJunk?.midMinor));

    check('отклонение от рынка считается от середины выборки',
      even !== null && awayFromMarket(1500_00, even) === 25,
      String(even === null ? 'нет оценки' : awayFromMarket(1500_00, even)));

    // Курс берётся из самих объявлений: ключей к курсовым службам нет, а
    // вписанное в код число молча устаревает.
    const ratePairs = (n: number, rate: number) =>
      Array.from({ length: n }, () => ({ usdMinor: 100_00, kgsMinor: Math.round(100_00 * rate) }));
    check('на девяти парах курс не считается — это случайность, а не курс',
      rateFromPairs(ratePairs(9, 87)) === null);
    check('на десяти считается', rateFromPairs(ratePairs(10, 87)) === 87,
      String(rateFromPairs(ratePairs(10, 87))));
    check('пары с невозможным курсом в расчёт не идут',
      rateFromPairs([...ratePairs(10, 87), { usdMinor: 100_00, kgsMinor: 100 }]) === 87);

    // --- оценка по настоящей базе ------------------------------------

    const seedMarket = async (
      n: number, deal: string, kind: string, city: string,
      usd: number | null, kgs: number | null, area: number, rooms: number,
      address: string, period: string | null, seenAt: string,
    ) => {
      for (let i = 0; i < n; i++) {
        await db.prepare(
          `insert into market_listings
             (id, source, source_id, url, deal_type, kind, city, address, rooms, area,
              price_usd_minor, price_kgs_minor, rent_period, search_text,
              first_seen_at, last_seen_at)
           values (?, 'house.kg', ?, 'https://www.house.kg/details/s', ?, ?, ?, ?, ?, ?,
                   ?, ?, ?, ?, ?, ?)`,
        ).bind(
          crypto.randomUUID(), crypto.randomUUID(), deal, kind, city, address, rooms, area,
          usd === null ? null : (usd + i * 100) * 100,
          kgs === null ? null : (kgs + i * 8700) * 100,
          period, address.toLowerCase(), seenAt, seenAt,
        ).run();
      }
    };

    // Шесть двушек в Асанбае и шесть в другом районе, дороже.
    await seedMarket(6, 'sale', 'flat', 'Ош', 50000, 4350000, 60, 2, 'Асанбай 1', null, iso());
    await seedMarket(6, 'sale', 'flat', 'Ош', 90000, 7830000, 60, 2, 'Джал 5', null, iso());

    const inZone = await estimate({
      deal: 'sale', kind: 'flat', city: 'Ош', zone: 'Асанбай',
      rooms: 2, area: 60, currency: 'USD', period: null,
    });
    check('оценка по своему району берёт только свой район',
      inZone.valuation?.basis.widening === 'точно' && inZone.valuation?.basis.count === 6,
      JSON.stringify(inZone.valuation?.basis));
    check('оценка по району не утягивается соседним, который дороже',
      inZone.valuation !== null && inZone.valuation.midMinor < 60_000_00,
      String(inZone.valuation?.midMinor));

    // Район, которого в индексе нет: лестница обязана шагнуть шире и
    // СКАЗАТЬ об этом, а не молча посчитать по всему городу.
    const noZone = await estimate({
      deal: 'sale', kind: 'flat', city: 'Ош', zone: 'Кызыл-Аскер',
      rooms: 2, area: 60, currency: 'USD', period: null,
    });
    check('нет района — выборка расширяется и это названо',
      noZone.valuation?.basis.widening === 'без района'
      && noZone.valuation?.basis.count === 12,
      JSON.stringify(noZone.valuation?.basis));

    // Этаж, состояние и возраст дома.
    {
      // Описание — как у площадки: кавычки внутри текста экранированы дважды.
      const page = (slug: string, cond: string, serie: string, year: string) => JSON.stringify(
        `{"slug":"${slug}","serie":${serie},"material":null,"year":${year},"condition":${cond},`
        + `"description":${JSON.stringify('врёт: "condition":1, "micro_district":5,')},`
        + '"district":5,"micro_district":122}',
      ).slice(1, -1);
      const raw = `<script>self.__next_f.push([1,"${page('aa11-1', '9', '11', '2027')}`
        + `${page('bb22-2', 'null', '9', '2024')}"])</script>`;
      // Площадка режет данные посреди слова: рвём внутри «condition».
      const cut = raw.indexOf('condition') + 4;
      const torn = raw.slice(0, cut) + '"])</script><script>self.__next_f.push([1,"' + raw.slice(cut);
      const attrs = attrsOf(torn);
      check('коды состояния, серии и года читаются и через разрыв данных',
        JSON.stringify(attrs.get('aa11-1')) === '{"condition":9,"serie":11,"year":2027,"place":122}',
        JSON.stringify([...attrs]));
      check('слова продавца в описании за состояние не принимаются',
        attrs.get('bb22-2')?.condition === null, JSON.stringify(attrs.get('bb22-2')));
      const y26 = new Date('2026-12-28T00:00:00Z');
      check('новый дом — по году, старая серия — вторичка при любом годе',
        noveltyOf(2028, 11, y26) === 'new' && noveltyOf(2021, null, y26) === 'new'
        && noveltyOf(2020, 11, y26) === 'old' && noveltyOf(2024, 9, y26) === 'old'
        && noveltyOf(null, 2, y26) === 'old' && noveltyOf(null, 11, y26) === null);
      check('не достроенное — ни ремонт, ни ПСО',
        conditionOf(8) === null && conditionOf(9) === 'shell' && conditionOf(2) === 'repair');
      check('первый этаж сравнивается только с первым',
        sameFloor(1, 1) && !sameFloor(1, 2) && !sameFloor(2, 1) && sameFloor(5, 7)
        && !sameFloor(5, 8) && !sameFloor(5, null));

      await seedMarket(6, 'sale', 'flat', 'Талас', 40000, 3480000, 60, 2, 'Псошная 1', null, iso());
      await seedMarket(6, 'sale', 'flat', 'Талас', 80000, 6960000, 60, 2, 'Ремонтная 1', null, iso());
      await seedMarket(1, 'sale', 'flat', 'Талас', 107, 9309, 60, 2, 'Ремонтная 1', null, iso());
      await db.prepare(`update market_listings set condition_code = 9, build_year = 2027, serie_code = 11, floor = 5 where address = 'Псошная 1'`).run();
      await db.prepare(`update market_listings set condition_code = 3, serie_code = 9, floor = 1 where address = 'Ремонтная 1'`).run();
      const ask = (more: Partial<Parameters<typeof estimate>[0]>) => estimate({
        deal: 'sale', kind: 'flat', city: 'Талас', zone: null, rooms: 2, area: 60,
        currency: 'USD', period: null, ...more,
      });
      const shell = await ask({ condition: 'shell' });
      const repair = await ask({ condition: 'repair' });
      check('ПСО оценивается по ПСО, ремонт — по ремонту',
        (shell.valuation?.midMinor ?? 0) < 45_000_00 && (repair.valuation?.midMinor ?? 0) > 75_000_00,
        JSON.stringify([shell.valuation?.midMinor, repair.valuation?.midMinor]));
      check('квартира за 107 долларов в счёт и в список не идёт',
        repair.valuation?.basis.count === 6
        && repair.valuation.used.every((c) => c.priceMinor > 1000_00),
        JSON.stringify(repair.valuation?.basis));
      const fresh = await ask({ novelty: 'new', floor: 6 });
      check('новый дом и этаж отбирают вместе',
        fresh.valuation?.basis.count === 6 && fresh.valuation.basis.relaxed.length === 0,
        JSON.stringify(fresh.valuation?.basis));
      const high = await ask({ condition: 'shell', floor: 15 });
      check('этаж уступает первым, и это названо',
        high.valuation?.basis.relaxed.join() === 'этаж' && high.valuation.basis.count === 6,
        JSON.stringify(high.valuation?.basis));
      // Место из списка и его соседи.
      const mall = placePick('122');
      check('у места из списка есть соседи, и «Азия Молл» — рядом с Госрегистром',
        mall?.name === 'Азия Молл' && mall.near.some((p) => p.id === 96)
        && !mall.near.some((p) => p.id === 145), JSON.stringify(mall?.near.map((p) => p.name)));
      check('выдуманное место не принимается', placePick('9999') === null && placePick('x') === null
        && placePick('d5')?.codes.has(122) === true);
      await db.prepare(`update market_listings set place_code = 122 where address = 'Псошная 1'`).run();
      await db.prepare(`update market_listings set place_code = 96 where address = 'Ремонтная 1'`).run();
      const here = await ask({ place: mall });
      check('оценка по месту берёт только его',
        here.valuation?.basis.widening === 'точно' && here.valuation.basis.count === 6
        && here.valuation.midMinor < 45_000_00, JSON.stringify(here.valuation?.basis));
      const next = await ask({ place: mall, condition: 'repair' });
      check('не хватило в месте — берутся соседние, и это названо',
        next.valuation?.basis.widening === 'соседние' && next.valuation.basis.count === 6,
        JSON.stringify(next.valuation?.basis));
      const afar = await ask({ place: placePick('145') });
      check('далёкое место соседями не прикидывается',
        afar.valuation?.basis.widening === 'без района', JSON.stringify(afar.valuation?.basis));

      const none = await ask({ condition: 'shell', novelty: 'old' });
      check('несовместимые условия не молчат о снятом',
        (none.valuation?.basis.relaxed.length ?? 0) > 0, JSON.stringify(none.valuation?.basis));
    }

    // Посуточная аренда не должна попадать в месячную оценку.
    await seedMarket(6, 'rent', 'flat', 'Ош', null, 60000, 50, 2, 'Асанбай 1', 'month', iso());
    await seedMarket(6, 'rent', 'flat', 'Ош', null, 3000, 50, 2, 'Асанбай 1', 'day', iso());

    const rentMonthly = await estimate({
      deal: 'rent', kind: 'flat', city: 'Ош', zone: null,
      rooms: 2, area: 50, currency: 'KGS', period: 'month',
    });
    check('посуточная аренда в месячную оценку не попадает',
      rentMonthly.valuation?.basis.count === 6
      && rentMonthly.valuation !== null && rentMonthly.valuation.midMinor > 50_000_00,
      JSON.stringify({ n: rentMonthly.valuation?.basis.count, mid: rentMonthly.valuation?.midMinor }));

    // Аренда лежит только в сомах, а спросили в долларах: приведение
    // идёт по курсу, посчитанному из объявлений продажи.
    const rate = await observedRate();
    check('курс посчитан по самим объявлениям', rate !== null && rate > 60 && rate < 130,
      String(rate));

    const estimateInUsd = await estimate({
      deal: 'rent', kind: 'flat', city: 'Ош', zone: null,
      rooms: 2, area: 50, currency: 'USD', period: 'month',
    });
    check('цену в сомах приводят к доллару по этому курсу',
      estimateInUsd.valuation !== null && rate !== null
      && Math.abs(estimateInUsd.valuation.midMinor - (rentMonthly.valuation?.midMinor ?? 0) / rate) < 100,
      JSON.stringify({ usd: estimateInUsd.valuation?.midMinor, kgs: rentMonthly.valuation?.midMinor }));

    // Протухшие объявления в оценку не идут.
    const longAgo = new Date(Date.now() - 400 * 24 * 3600_000).toISOString();
    await seedMarket(8, 'sale', 'house', 'Ош', 30000, 2610000, 100, 4, 'Старьё', null, longAgo);
    const staleValue = await estimate({
      deal: 'sale', kind: 'house', city: 'Ош', zone: null,
      rooms: 4, area: 100, currency: 'USD', period: null,
    });
    check('позапрошлогодние объявления в оценку не идут',
      staleValue.valuation === null && staleValue.reason === 'индекс пуст',
      JSON.stringify({ r: staleValue.reason, pool: staleValue.pool }));

    // Три участка в индексе есть, а оценки нет: три — это не выборка.
    // Отказ при этом РАЗНЫЙ по причине, и это важно: «индекс пуст»
    // чинится обходом, «мало похожих» не чинится ничем.
    await seedMarket(3, 'sale', 'land', 'Ош', 20000, 1740000, 500, 0, 'Поле', null, iso());
    const fewLand = await estimate({
      deal: 'sale', kind: 'land', city: 'Ош', zone: null,
      rooms: null, area: 500, currency: 'USD', period: null,
    });
    check('три объявления — это отказ, а не оценка',
      fewLand.valuation === null && fewLand.reason === 'мало похожих' && fewLand.pool === 3,
      JSON.stringify({ r: fewLand.reason, pool: fewLand.pool }));

    // Город, которого в индексе нет вовсе. Типы здесь ограничены теми,
    // которые обход умеет брать: оценивать гараж нечем, и это запрещено
    // типом, а не проверкой во время работы.
    // Оценка для собственника на публичной странице.
    {
      const form = (o: Record<string, string>) => homeSpec((k) => o[k] ?? '');
      check('без площади или комнат оценка на сайте не считается',
        form({ rooms: '2' }) === null && form({ area: '60' }) === null
        && form({ rooms: '2', area: '5' }) === null);
      check('чужое место и чужое состояние не роняют разбор',
        JSON.stringify(form({ rooms: '2', area: '60,4', place: 'Марс', condition: 'x' }))
        === '{"deal":"sale","place":null,"rooms":2,"area":60,"floor":null,"condition":null}');

      await seedMarket(6, 'sale', 'flat', 'Бишкек', 700000, null, 500, 7, 'Молл 1', null, iso());
      await db.prepare(`update market_listings set place_code = 122 where address = 'Молл 1'`).run();
      const big = form({ rooms: '7', area: '500', place: 'Азия Молл' })!;
      const got = await estimateHome(big);
      check('оценка на сайте считает по месту и отдаёт только выводы',
        got.state === 'ok' && got.answer.scope === 'place' && got.answer.count === 6
        && got.answer.currency === 'USD' && !JSON.stringify(got).includes('http'),
        JSON.stringify(got));

      const even = rounded({
        lowMinor: 108_092_00, midMinor: 114_658_00, highMinor: 122_447_00, perMetreMinor: 1_849_00,
        currency: 'USD', count: 31, scope: 'near', skipped: [],
      });
      check('цена округлена до 500, за метр до 10',
        even.lowMinor === 108_000_00 && even.midMinor === 114_500_00
        && even.highMinor === 122_500_00 && even.perMetreMinor === 1_850_00, JSON.stringify(even));

      const far = await estimateHome({ ...big, place: 'Юбилейка' });
      check('нет района — сказано, что посчитано по городу',
        far.state === 'ok' && far.answer.scope === 'city', JSON.stringify(far));

      // Комнатность пришлось бы снять: собственнику такое число не отдаём.
      const odd = await estimateHome({ ...big, rooms: 10 });
      check('по чужой комнатности цифру не называем', odd.state === 'few', JSON.stringify(odd));

      check('в записке агенту числа из базы',
        /Азия Молл, 7-комн\., 500 м².*Показали: .*объявлений: 6/.test(await estimateNote(big)),
        await estimateNote(big));

      await db.prepare(
        `with recursive n(i) as (select 1 union all select i + 1 from n where i < ?)
         insert into public_estimates select 'x' || i, 'null', ? from n`,
      ).bind(PER_HOUR, iso()).run();
      check('сверх предела новое не считается, а посчитанное отдаётся',
        (await estimateHome({ ...big, area: 480 })).state === 'busy'
        && (await estimateHome(big)).state === 'ok');
      await db.prepare('delete from public_estimates').run();
      await db.prepare(`delete from market_listings where address = 'Молл 1'`).run();
    }

    const emptySegment = await estimate({
      deal: 'sale', kind: 'flat', city: 'Нарын', zone: null,
      rooms: 2, area: 60, currency: 'USD', period: null,
    });
    check('пустой сегмент отличается от «мало похожих»',
      emptySegment.reason === 'индекс пуст', String(emptySegment.reason));


    // -----------------------------------------------------------------
    // Проверка своего объекта по площадке
    // -----------------------------------------------------------------
    //
    // Ради этого и собирался индекс. «Проверен» — обещание, и проверяемо
    // оно здесь: объект, который уже висит на площадке под другой ценой,
    // виден агенту до того, как карточка уйдёт в работу.

    check('«Чуй» не теряется из-за длины слова',
      addressOverlap('Чуй 120', 'ул. Чүй 120/1').words.join() === 'чуй',
      JSON.stringify(addressOverlap('Чуй 120', 'ул. Чүй 120/1')));

    check('служебные слова совпадением не считаются',
      addressOverlap('ул. Советская 5, дом', 'улица Ахунбаева 7, дом').words.length === 0,
      JSON.stringify(addressOverlap('ул. Советская 5, дом', 'улица Ахунбаева 7, дом')));

    // В Бишкеке половина адресов — микрорайоны, и они записаны числами.
    // Без отдельного признака такой адрес распадался на цифры и не
    // сличался никогда.
    check('микрорайон — это признак места, а не номер дома',
      addressOverlap('12 мкр 57/1', 'мкр 12, д. 57/1').words.join() === 'мкр-12',
      JSON.stringify(addressOverlap('12 мкр 57/1', 'мкр 12, д. 57/1')));
    check('разные микрорайоны не совпадают',
      addressOverlap('12 мкр 57', '6 мкр 57').words.length === 0);

    const ourFlat = {
      address: 'Чуй 120', zone: 'Центр', rooms: 2, area: 60, floor: 5,
      price: 80000, currency: 'USD',
    };
    const theirs = (over: Partial<Parameters<typeof resemble>[1]> = {}) => ({
      id: 'x', url: 'https://www.house.kg/details/x', address: 'ул. Чүй 120/1',
      rooms: 2, area: 60, floor: 5, priceUsd: 90000, priceKgs: null,
      sellerKind: 'agency' as const, sellerName: 'Этажи', bumpedAt: null, ...over,
    });

    check('совпали улица и площадь — объявление показывается',
      resemble(ourFlat, theirs(), null) !== null);

    // Одной похожей площади мало: в доме таких квартир десяток.
    check('одна лишь похожая площадь совпадением не считается',
      resemble(ourFlat, theirs({ address: 'Ахунбаева 7' }), null) === null);

    const found = resemble(ourFlat, theirs(), null);
    check('расхождение в цене названо числом и процентом',
      found?.differences.some((d) => d.what === 'цена' && d.theirs.includes('+13%')) === true,
      JSON.stringify(found?.differences));

    check('у ЧУЖОГО объявления сказано, кто его подаёт',
      found?.differences.some((d) => d.what === 'подаёт' && d.theirs.includes('Этажи')) === true);

    /* СВОЁ ОБЪЯВЛЕНИЕ — НЕ РАСХОЖДЕНИЕ ПО ПОДАТЕЛЮ.
       Писало «подаёт — у нас агентство (мы), там агентство —
       Liberterra» прямо под строкой «подано нами же»: карточка спорила
       сама с собой, и настоящие расхождения тонули в этом. Своя подпись
       — признак, по ней объявление и опознали. */
    const mineFound = resemble(ourFlat, theirs({ sellerName: 'Liberterra' }), null, 'Liberterra');
    check('своё объявление опознано',
      mineFound?.ours === true);
    check('у своего объявления податель НЕ расхождение',
      mineFound?.differences.some((d) => d.what === 'подаёт') === false,
      JSON.stringify(mineFound?.differences));
    check('у своего объявления подпись — признак',
      mineFound?.signals.includes('подписано нами') === true,
      JSON.stringify(mineFound?.signals));

    // Регистр и пробелы по краям не должны мешать узнать себя.
    check('своя подпись узнаётся без оглядки на регистр',
      resemble(ourFlat, theirs({ sellerName: '  liberterra ' }), null, 'Liberterra')?.ours === true);

    // А однофамильца чужого агентства своим считать нельзя.
    check('чужое агентство своим не становится',
      resemble(ourFlat, theirs({ sellerName: 'Этажи' }), null, 'Liberterra')?.ours === false);

    const areaOff = resemble(ourFlat, theirs({ area: 72 }), null);
    check('расхождение в площади названо',
      areaOff?.differences.some((d) => d.what === 'площадь') === true,
      JSON.stringify(areaOff?.differences));

    // Сортировка: сперва то, где признаков больше. Агент смотрит первое.
    const ranked = resembleAll(ourFlat, [
      theirs({ id: 'слабое', address: 'Чуй 200', area: 60.5 }),
      theirs({ id: 'сильное' }),
    ], null);
    check('первым показывается то, где признаков больше',
      ranked[0]?.candidate.id === 'сильное',
      ranked.map((r) => `${r.candidate.id}:${r.signals.length}`).join(' '));

    // --- по настоящей базе -------------------------------------------

    await db.prepare(
      `insert into market_listings
         (id, source, source_id, url, deal_type, kind, city, address, rooms, area, floor,
          price_usd_minor, price_kgs_minor, seller_kind, seller_name, search_text,
          first_seen_at, last_seen_at)
       values (?, 'house.kg', ?, 'https://www.house.kg/details/dup', 'sale', 'flat',
               'Бишкек', 'ул. Чүй 120/1', 2, 60, 5, ?, null, 'owner', null, 'чуй', ?, ?)`,
    ).bind(crypto.randomUUID(), crypto.randomUUID(), 90000_00, iso(), iso()).run();

    const lookalike = await marketLookalikes({
      kind: 'flat', deal_type: 'sale', city: 'Бишкек', address: 'Чуй 120',
      zone: null, rooms: 2, area: 60, floor: 5, price: 80000, currency: 'USD',
    });
    check('свой объект находится среди объявлений площадки',
      lookalike.comparable && lookalike.found.length === 1,
      JSON.stringify({ c: lookalike.comparable, n: lookalike.found.length }));

    // Типы, которых обход не берёт, сравнивать не с чем — и об этом
    // надо сказать, а не показывать «ничего не нашлось».
    const noCompare = await marketLookalikes({
      kind: 'garage', deal_type: 'sale', city: 'Бишкек', address: 'Чуй 120',
      zone: null, rooms: null, area: 20, floor: null, price: 10000, currency: 'USD',
    });
    check('«сравнивать не с чем» отличается от «не нашлось»',
      noCompare.comparable === false && noCompare.found.length === 0);


    // -----------------------------------------------------------------
    // Поиск собственников
    // -----------------------------------------------------------------

    // Дата публикации берётся со страницы объявления: в выдаче написано,
    // когда объявление ПОДНЯЛИ, а не когда подали. Поднятое сегодня
    // может висеть с весны — и именно такой продавец устал продавать сам.
    const listingHtml = '<script type="application/ld+json">'
      + '{"@context":"https://schema.org","@type":"RealEstateListing",'
      + '"datePosted":"2026-11-11T11:36:17",'
      + '"about":{"geo":{"latitude":42.8251,"longitude":74.5832}}}</script>';
    const parsedPage = parseListingPage(listingHtml);
    check('дата публикации читается со страницы объявления',
      parsedPage.postedAt === '2026-11-11T05:36:17.000Z',
      String(parsedPage.postedAt));
    check('координаты оттуда же',
      parsedPage.latitude === 42.8251 && parsedPage.longitude === 74.5832);
    check('страница без разметки не выдумывает дату',
      parseListingPage('<html>пусто</html>').postedAt === null);

    const ownerRow = (over: Partial<OwnerRow> = {}): OwnerRow => ({
      id: crypto.randomUUID(), url: 'https://www.house.kg/details/o',
      address: 'Чуй 120', rooms: 2, area: 60, priceUsd: 80000, priceKgs: null,
      postedAt: null, firstSeenAt: new Date().toISOString(), bumped: false,
      drops: 0, dropPercent: 0, ...over,
    });

    const nowMs = Date.UTC(2026, 10, 27, 12, 0, 0);
    const longAgoIso = new Date(nowMs - 200 * 24 * 3600_000).toISOString();

    // Свежее объявление без снижения — обычный продавец, полный надежд.
    // Звонить ему не за чем, и в списке его быть не должно.
    check('свежее объявление без признаков в список не идёт',
      rank([ownerRow({ firstSeenAt: new Date(nowMs).toISOString() })], nowMs).length === 0);

    const ownerOld = rank([ownerRow({ postedAt: longAgoIso })], nowMs)[0];
    check('давний срок — признак, и он назван словами',
      ownerOld?.signals.some((x) => x.text.includes('полугода')) === true,
      JSON.stringify(ownerOld?.signals));
    check('срок считается от публикации, а не от нашего обхода',
      ownerOld?.daysFrom === 'публикация' && ownerOld?.days === 200,
      JSON.stringify({ from: ownerOld?.daysFrom, days: ownerOld?.days }));

    // Своей даты нет — считаем от первой встречи, НО говорим об этом:
    // настоящий срок может быть больше.
    const seenOnly = rank([ownerRow({ firstSeenAt: longAgoIso })], nowMs)[0];
    check('без своей даты срок считается от обхода и это названо',
      seenOnly?.daysFrom === 'наш обход' && seenOnly?.days === 200,
      JSON.stringify({ from: seenOnly?.daysFrom, days: seenOnly?.days }));

    const ownerDropped = rank([ownerRow({ drops: 2, dropPercent: 12 })], nowMs)[0];
    check('снижение цены названо числом и количеством раз',
      ownerDropped?.signals[0]?.text.includes('снижалась 2 раза, всего на 12%') === true,
      JSON.stringify(ownerDropped?.signals));

    // Уступка в 40% чаще означает, что объявление начиналось с фантазии,
    // а не что продавец сговорчив. Поэтому вес ограничен.
    const ownerHuge = rank([ownerRow({ drops: 1, dropPercent: 60 })], nowMs)[0];
    const ownerModest = rank([ownerRow({ drops: 1, dropPercent: 20 })], nowMs)[0];
    check('огромная уступка не перевешивает всё остальное',
      ownerHuge?.score === ownerModest?.score,
      JSON.stringify({ ownerHuge: ownerHuge?.score, ownerModest: ownerModest?.score }));

    const ownerOrder = rank([
      ownerRow({ id: 'слабый', bumped: true }),
      ownerRow({ id: 'сильный', postedAt: longAgoIso, drops: 1, dropPercent: 10, bumped: true }),
    ], nowMs);
    check('сверху тот, у кого признаков больше',
      ownerOrder[0]?.row.id === 'сильный',
      ownerOrder.map((l) => `${l.row.id}:${l.score}`).join(' '));

    // Черновик письма собирается ИЗ ФАКТОВ. Выдуманная в нём деталь —
    // «вижу, вы давно продаёте» про объявление недельной давности —
    // стоит сделки и репутации.
    const letterOld = invitation(ownerOld!, 'Liberterra', 'Анна');
    check('в письме стоит настоящий срок',
      letterOld.includes('200 дн. назад') && letterOld.includes('Анна'),
      letterOld.slice(0, 120));

    const ownerFresh = rank([ownerRow({ drops: 1, dropPercent: 5 })], nowMs)[0];
    const letterFresh = invitation(ownerFresh!, 'Liberterra', 'Анна');

    // Черновик не навязывает агенту род: половина агентов — женщины, и
    // «увидел» в письме за подписью Анны читается как чужой текст.
    check('в черновике нет глаголов, навязывающих род',
      !letterOld.includes('Увидел') && !letterOld.includes('Вижу'),
      letterOld.slice(0, 140));
    check('свежему объявлению не приписывается долгий срок',
      !letterFresh.includes('дн. назад') && letterFresh.includes('Цену вы уже снижали'),
      letterFresh.slice(0, 160));

    // --- по настоящей базе -------------------------------------------

    const seedOwner = async (sourceId: string, seller: string, posted: string | null) => {
      const oid = crypto.randomUUID();
      await db.prepare(
        `insert into market_listings
           (id, source, source_id, url, deal_type, kind, city, address, rooms, area,
            price_usd_minor, price_kgs_minor, seller_kind, search_text, posted_at,
            first_seen_at, last_seen_at)
         values (?, 'house.kg', ?, 'https://www.house.kg/details/' || ?, 'sale', 'flat',
                 'Каракол', 'Гагарина 7', 2, 60, ?, null, ?, 'гагарина', ?, ?, ?)`,
      ).bind(oid, sourceId, sourceId, 50000_00, seller, posted, longAgoIso, iso()).run();
      return oid;
    };

    const ownerId = await seedOwner('own-1', 'owner', null);
    await seedOwner('ag-1', 'agency', null);

    const queue = await ownersWithoutDate(10);
    check('в очередь за датой идут только собственники',
      queue.some((q) => q.id === ownerId) && queue.length >= 1
      && !queue.some((q) => q.url.includes('ag-1')),
      JSON.stringify(queue.map((q) => q.url)));

    // Объявление, у которого даты нет на странице, не должно попадать в
    // очередь каждую ночь и съедать весь проход.
    await setListingPage(ownerId, { postedAt: null, latitude: null, longitude: null });
    const queueAgain = await ownersWithoutDate(10);
    check('объявление без даты не встаёт в очередь навсегда',
      !queueAgain.some((q) => q.id === ownerId),
      JSON.stringify(queueAgain.map((q) => q.url)));

    // Снижение цены считается по НАШЕЙ истории.
    await db.prepare(
      `insert into market_prices (id, listing_id, price_usd_minor, price_kgs_minor, seen_at)
       values (?, ?, ?, null, ?)`,
    ).bind(crypto.randomUUID(), ownerId, 60000_00, longAgoIso).run();
    await db.prepare(
      `insert into market_prices (id, listing_id, price_usd_minor, price_kgs_minor, seen_at)
       values (?, ?, ?, null, ?)`,
    ).bind(crypto.randomUUID(), ownerId, 50000_00, iso()).run();

    const karakol = await ownerLeads({ deal: 'sale', kind: 'flat', city: 'Каракол', zone: null });
    check('в списке только собственники, агентств там нет',
      karakol.length === 1, String(karakol.length));
    check('снижение цены посчитано по нашей истории',
      karakol[0]?.row.drops === 1 && karakol[0]?.row.dropPercent === 17,
      JSON.stringify({ d: karakol[0]?.row.drops, p: karakol[0]?.row.dropPercent }));
    check('«—» в дате не выдаётся за дату публикации',
      karakol[0]?.daysFrom === 'наш обход', String(karakol[0]?.daysFrom));


    // -----------------------------------------------------------------
    // Журнал выгрузки: что ушло в фид и кто его забирал
    // -----------------------------------------------------------------
    //
    // До этого кабинет не знал, опубликован ли объект на площадке:
    // таблица publication_channels существовала, но писал в неё НИКТО —
    // отметки только снимались. Ответить «наше объявление уже на
    // house.kg?» можно было, лишь сходив туда руками.

    check('первый заход площадки записывается',
      await recordPull('house_kg', 'MHouseBot/1.0') === true);

    // Фид открыт всем: его дёргают поисковые роботы и проверялки ссылок.
    // Писать на каждый запрос значило бы отдать публичному адресу право
    // нагружать базу.
    check('частый опрос второй записи не делает',
      await recordPull('house_kg', 'MHouseBot/1.0') === false);

    const pull = await lastPull('house_kg');
    check('заход записан с тем, кто приходил',
      pull?.pulls === 1 && pull?.last_agent === 'MHouseBot/1.0',
      JSON.stringify(pull));
    check('чужой фид считается отдельно', await lastPull('yandex') === null);

    // Отметка «ушёл в выгрузку» ставится на объекты из файла.
    const feedIds = (await mhouseOffers('https://example.kg')).ids;
    await markExported(feedIds);

    if (feedIds.length > 0) {
      const state = await exportState(feedIds[0]);
      check('объект отмечен ушедшим в выгрузку',
        state.exportedAt !== null && state.status === 'exported',
        JSON.stringify(state));
      check('рядом с отметкой видно, когда фид забирали',
        state.lastPullAt !== null, JSON.stringify(state));
    } else {
      check('в фиде нечего отмечать — проверка пропущена', true, 'фид пуст');
    }

    // Имя забравшего обязано дойти до карточки. Пока доходила одна дата,
    // карточка говорила «площадка забирала фид» про что угодно: 3 декабря
    // 2026 ссылку на фид отправили в WhatsApp, мессенджер пошёл строить
    // превью — и кабинет объявил приход площадки, которая не приходила ни
    // разу. Спрашивается у произвольного объекта: про заход за фидом
    // exportState отвечает одно и то же, объект тут ни при чём, и
    // проверка не должна зависеть от того, пуст ли фид.
    const pulled = await exportState('любой-идентификатор');
    check('карточка узнаёт, чем забравший назвался',
      pulled.lastPullAgent === 'MHouseBot/1.0', JSON.stringify(pulled));

    // --- о новом забравшем сообщают один раз ---------------------------
    //
    // Ждут прихода ПЛОЩАДКИ, и пока она не придёт, ни одно объявление на
    // неё не попадёт. Но ходят по открытому адресу все: тот же робот
    // превью в мессенджере — всякий раз, когда ссылку кому-то переслали.
    // Поэтому сообщается смена ИМЕНИ, а не каждый заход.

    const firstTold = await takeNewPullers();
    check('о первом заходе сообщают',
      firstTold.length === 1 && firstTold[0].agent === 'MHouseBot/1.0',
      JSON.stringify(firstTold));

    check('о том же заходе второй раз не сообщают',
      (await takeNewPullers()).length === 0);

    // Тот же забравший, пришедший снова, — не новость: по дате сообщение
    // уходило бы каждые сутки, пока ссылку пересылают.
    await db.prepare(
      `update feed_pulls set last_at = ?, pulls = pulls + 1 where channel = 'house_kg'`,
    ).bind(new Date(Date.now() + 86_400_000).toISOString()).run();
    check('тот же забравший снова — не новость',
      (await takeNewPullers()).length === 0);

    // А вот сменившееся имя — новость: именно так и будет выглядеть
    // приход площадки после робота превью.
    await db.prepare(
      `update feed_pulls set last_agent = 'WhatsApp/2.2646.103 W'
        where channel = 'house_kg'`,
    ).run();
    const renamed = await takeNewPullers();
    check('о новом имени сообщают',
      renamed.length === 1 && renamed[0].agent === 'WhatsApp/2.2646.103 W',
      JSON.stringify(renamed));

    // Приход без имени — тоже приход, и молчать о нём нельзя: площадка
    // вправе не называться вовсе.
    await db.prepare(
      `update feed_pulls set last_agent = null where channel = 'house_kg'`,
    ).run();
    const nameless = await takeNewPullers();
    check('о приходе без имени тоже сообщают',
      nameless.length === 1 && nameless[0].agent === null,
      JSON.stringify(nameless));

    // -----------------------------------------------------------------
    // Перенос своих объявлений с house.kg в кабинет
    // -----------------------------------------------------------------
    //
    // На площадке под аккаунтом агентства висело 66 объявлений, а в
    // кабинете лежало 5. Шестьдесят одно существовало только на чужом
    // сайте: подбор их не находил, оценка по ним не считала, в выгрузку
    // они не попадали.

    await saveCards('sale', 'flat', 'Бишкек', [{
      sourceId: 'своё-1', url: 'https://www.house.kg/details/своё-1',
      rooms: 2, area: 58, floor: 3, floorsTotal: 9,
      priceUsd: 72_000, priceKgs: null, period: null,
      address: 'Медерова 44/2', city: 'Бишкек',
      sellerKind: 'agency', sellerName: 'Liberterra',
      views: 10, favorites: 1, bumped: false, bumpedText: null,
      marketNote: null, kind: 'flat', attrs: { condition: 9, serie: 11, year: 2027, place: 122 },
    }], () => null);

    {
      const card = {
        sourceId: 'своё-1', url: 'https://www.house.kg/details/своё-1',
        rooms: 2, area: 58, floor: 3, floorsTotal: 9,
        priceUsd: 72_000, priceKgs: null, period: null,
        address: 'Медерова 44/2', city: 'Бишкек',
        sellerKind: 'agency' as const, sellerName: 'Liberterra',
        views: 10, favorites: 1, bumped: false, bumpedText: null,
        marketNote: null, kind: 'flat' as const,
        attrs: { condition: 3, serie: null, year: null, place: null },
      };
      const kept = () => db.prepare(
        `select condition_code as c, serie_code as s, build_year as y, place_code as p
           from market_listings where source_id = 'своё-1'`,
      ).first<{ c: number; s: number; y: number; p: number }>();
      const was = await kept();
      check('коды состояния, серии и года записаны',
        was?.c === 9 && was.s === 11 && was.y === 2027 && was.p === 122, JSON.stringify(was));
      await saveCards('sale', 'flat', 'Бишкек', [card], () => null);
      const next = await kept();
      check('новое обновляется, непрочитанное прежнее не стирает',
        next?.c === 3 && next.s === 11 && next.y === 2027 && next.p === 122, JSON.stringify(next));
    }

    // Чужое объявление рядом: перенос обязан взять ТОЛЬКО своё. Возьми он
    // чужое — агентство завело бы в свой каталог объект, которого не
    // продаёт, и предложило бы его клиенту.
    await saveCards('sale', 'flat', 'Бишкек', [{
      sourceId: 'чужое-1', url: 'https://www.house.kg/details/чужое-1',
      rooms: 1, area: 40, floor: 2, floorsTotal: 5,
      priceUsd: 40_000, priceKgs: null, period: null,
      address: 'Чужая 1', city: 'Бишкек',
      sellerKind: 'agency', sellerName: 'Этажи',
      views: 3, favorites: 0, bumped: false, bumpedText: null,
      marketNote: null, kind: 'flat', attrs: { condition: 9, serie: 11, year: 2027, place: 122 },
    }], () => null);

    // Описание, снимки и координаты в выдаче поиска не показаны — за ними
    // перенос идёт на страницу объявления. Подменяем её ответ: проверять
    // надо разбор и запись, а не доступность чужого сайта.
    const listingPage = (id: string) => `<html><head>
      <script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'RealEstateListing',
        name: '2-комн. кв., 58 м²',
        description: 'Светлая двушка.\r\nРядом парк.',
        url: `https://www.house.kg/details/${id}`,
        image: [
          'https://cdn.house.kg/house/images/a/b/c/one_1200x900.jpg',
          'https://cdn.house.kg/house/images/d/e/f/two_1200x900.jpg',
          'javascript:alert(1)',
        ],
        datePosted: '2026-10-01 12:00:00',
        about: { geo: { latitude: 42.87, longitude: 74.6 } },
      })}</script></head><body></body></html>`;

    const beforeImport = globalThis.fetch;
    const asked: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('house.kg/details/')) {
        asked.push(url);
        return new Response(listingPage(url.split('/').pop() ?? ''), { status: 200 });
      }
      return beforeImport(input, init);
    }) as typeof fetch;

    const houseMoved = await importOwnListings();

    check('перенесено только своё объявление',
      houseMoved.own === 1 && houseMoved.imported === 1 && asked.length === 1,
      JSON.stringify({ ...houseMoved, asked }));

    const movedRow = await db.prepare(
      `select id, kind, deal_type, address, city, rooms, area, floor, floors_total,
              price_minor, currency, description, photos, latitude, longitude,
              region, source, publication_state, published_at, zone, search_text
         from objects where source = ?`,
    ).bind(HOUSE_SOURCE).first<Record<string, unknown>>();

    check('карточка заведена ЧЕРНОВИКОМ, а не публикацией',
      movedRow?.publication_state === 'draft' && movedRow?.published_at === null,
      JSON.stringify(movedRow));

    // Цена в копейках в обеих таблицах, поэтому переносится как есть:
    // 72 000 $ — это 7 200 000. Перевод туда-обратно был бы лишним
    // местом, где теряются центы.
    check('цена, площадь и этаж приехали из выдачи',
      movedRow?.price_minor === 7_200_000 && movedRow?.currency === 'USD'
      && movedRow?.area === 58 && movedRow?.floor === 3
      && movedRow?.floors_total === 9 && movedRow?.rooms === 2,
      JSON.stringify(movedRow));

    check('описание и координаты — со страницы объявления',
      movedRow?.description === 'Светлая двушка.\nРядом парк.'
      && movedRow?.latitude === 42.87 && movedRow?.longitude === 74.6,
      JSON.stringify(movedRow));

    // Разметку страницы заполняет чужая сторона, и подставлять в <img>
    // что попало оттуда нельзя: «javascript:» адресом снимка не бывает.
    check('адресом снимка берётся только адрес снимка',
      JSON.parse(String(movedRow?.photos ?? '[]')).length === 2,
      String(movedRow?.photos));

    // Регион выводится из города — тем же правилом, которым его читает
    // выгрузка. Без него объявление в фид не идёт.
    check('регион выведен из города',
      movedRow?.region === 'Чуйская область / Бишкек', String(movedRow?.region));
    check('район заполнен по коду места и находится поиском',
      movedRow?.zone === 'Азия Молл' && String(movedRow?.search_text).includes('азия молл'),
      JSON.stringify([movedRow?.zone, movedRow?.search_text]));
    check('названия мест — те же, что в фильтре',
      [10, 16, 205, 11, 66, 44, 35, 23, 145, 53, null, 99999].map(zoneOfPlace).join('|')
        === '12 микрорайон|Кок-Жар|Кок-Жар|Асанбай|Нижний Джал|Верхний Джал|Аламедин-1|Достук|Магистраль|Рабочий городок||',
      [10, 16, 205, 11, 66, 44, 35, 23, 145, 53, null, 99999].map(zoneOfPlace).join('|'));
    check('село приводится к одному написанию, незнакомое остаётся как есть',
      cityOf('с. Бостери') === 'Бостери' && cityOf('', 'с. Кош-Коль') === 'Кош-Коль'
      && cityOf('Бишкек', 'с. Бостери') === 'Бишкек' && cityOf('с. Неведомое') === 'с. Неведомое'
      && cityOf('', 'Чужая 1') === '');
    {
      const plain = new Response('тело', { status: 201, headers: { 'content-security-policy': 'своя' } });
      plain.headers.append('set-cookie', 'a=1');
      plain.headers.append('set-cookie', 'b=2');
      const safe = withSecurity(plain);
      check('защитные заголовки не теряют ни тела, ни кода, ни двух cookie',
        safe.status === 201 && safe.headers.getSetCookie().length === 2 && await safe.text() === 'тело'
        && safe.headers.get('x-content-type-options') === 'nosniff');
      check('заголовок, поставленный маршрутом, не перебивается',
        safe.headers.get('content-security-policy') === 'своя');
      check('пустой ответ и переход остаются собой',
        withSecurity(new Response(null, { status: 304 })).status === 304
        && withSecurity(Response.redirect('https://liberterra.kg/ru', 302)).headers.get('location') === 'https://liberterra.kg/ru');
      check('кабинет нельзя вставить в чужую страницу, а Telegram можно',
        withSecurity(new Response('')).headers.get('content-security-policy')
          ?.includes("frame-ancestors 'self' https://*.telegram.org;") === true);
    }
    check('а на площадку село уходит её словами',
      townOf('Сары-Ой') === 'с. Сары-Ой' && townOf('Бишкек') === 'Бишкек');

    // ПОВТОРНЫЙ ПРОГОН НЕ ПРАВИТ ПЕРЕНЕСЁННОЕ. Карточка принадлежит
    // агентству: агент уточнит адрес и перезалил снимки, и ночное
    // переписывание тем, что лежит на площадке, стёрло бы эту работу
    // молча. Поэтому агент правит, а перенос обязан пройти мимо.
    await db.prepare(
      `update objects set address = ?, description = ? where id = ?`,
    ).bind('Медерова 44/2, кв. 15', 'Уточнено агентом.', 'hk-своё-1').run();

    const houseAgain = await importOwnListings();
    check('второй прогон ничего не заводит заново',
      houseAgain.imported === 0 && houseAgain.already === 1, JSON.stringify(houseAgain));

    const agentEdit = await db.prepare(
      'select address, description from objects where id = ?',
    ).bind('hk-своё-1').first<{ address: string; description: string }>();
    check('и не переписывает правку агента',
      agentEdit?.address === 'Медерова 44/2, кв. 15'
      && agentEdit?.description === 'Уточнено агентом.',
      JSON.stringify(agentEdit));

    // Площадка не ответила — это НЕ пропуск: объявление должно остаться в
    // очереди и приехать следующим прогоном. Иначе одна неудачная ночь
    // навсегда оставила бы объявление вне каталога.
    await saveCards('sale', 'flat', 'Бишкек', [{
      sourceId: 'своё-2', url: 'https://www.house.kg/details/своё-2',
      rooms: 3, area: 80, floor: 5, floorsTotal: 12,
      priceUsd: 95_000, priceKgs: null, period: null,
      address: 'Боконбаева 100', city: 'Бишкек',
      sellerKind: 'agency', sellerName: 'Liberterra',
      views: 1, favorites: 0, bumped: false, bumpedText: null,
      marketNote: null, kind: 'flat', attrs: { condition: 9, serie: 11, year: 2027, place: 122 },
    }], () => null);

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('house.kg/details/')) return new Response('', { status: 503 });
      return beforeImport(input, init);
    }) as typeof fetch;

    const quiet = await importOwnListings();
    check('молчание площадки оставляет объявление в очереди, а не теряет',
      quiet.unreachable === 1 && quiet.imported === 0 && quiet.skipped === 0,
      JSON.stringify(quiet));

    globalThis.fetch = beforeImport;

    // Повторная отметка не плодит вторую связь: у пары «объект + канал»
    // стоит ограничение уникальности, и вторая вставка упала бы.
    await markExported(feedIds);
    const links = await db.prepare(
      `select count(*) as n from publication_channels where channel = 'house_kg'`,
    ).first<{ n: number }>();
    check('повторная выгрузка не плодит связей',
      (links?.n ?? 0) === feedIds.length, JSON.stringify({ n: links?.n, ids: feedIds.length }));

    // Объект, которого в фиде нет, отметки не получает.
    const notInFeed = await exportState('нет-такого-объекта');
    check('объект без выгрузки отметки не имеет',
      notInFeed.exportedAt === null && notInFeed.status === null,
      JSON.stringify(notInFeed));

    // --- своё объявление на площадке ---------------------------------
    //
    // У агентства свой аккаунт на house.kg, и его объявления попадают в
    // наш же индекс. Без распознавания проверка пугала бы агента его же
    // работой: «похоже, объект уже висит на house.kg».

    const ourAd = resemble(ourFlat, { ...theirs(), sellerName: 'Liberterra' }, null, 'Liberterra');
    check('объявление с нашей подписью узнаётся как своё',
      ourAd?.ours === true, JSON.stringify({ ours: ourAd?.ours }));

    check('чужое агентство своим не считается',
      resemble(ourFlat, theirs(), null, 'Liberterra')?.ours === false);

    check('без названия агентства своим не считается никто',
      resemble(ourFlat, { ...theirs(), sellerName: 'Liberterra' }, null, null)?.ours === false);

    // Расхождения у своего объявления показываются ТОЖЕ, и они важнее
    // чужих: в кабинете одна цена, в нашем же объявлении другая.
    check('у своего объявления расхождения всё равно названы',
      ourAd?.differences.some((d) => d.what === 'цена') === true,
      JSON.stringify(ourAd?.differences));

    const mixed = resembleAll(ourFlat, [
      theirs({ id: 'чужое' }),
      { ...theirs({ id: 'своё' }), sellerName: 'Liberterra' },
    ], null, 'Liberterra');
    check('своё объявление показывается первым',
      mixed[0]?.candidate.id === 'своё',
      mixed.map((r) => `${r.candidate.id}:${r.ours}`).join(' '));


    // -----------------------------------------------------------------
    // Подбор под заявку: разбор запроса и классификация
    // -----------------------------------------------------------------
    //
    // Разбор фразы в фильтры делает модель, но граница доверия к ней —
    // validateQuery: сюда приходит сырой разбор JSON, отсюда выходит
    // только чистый QuerySpec. Это и проверяется (модель в прогоне
    // недоступна, а честность её ответа решает именно эта проверка).

    const good = validateQuery({
      deal: 'sale', kind: 'flat', rooms: [2, 2, '3', 25, 0],
      budgetMin: 40000, budgetMax: 60000, currency: 'USD', zone: '  Асанбай  ',
    });
    check('разбор принимает заданные поля и чистит комнаты',
      good?.deal === 'sale' && good?.kind === 'flat'
      && JSON.stringify(good?.rooms) === '[2]'
      && good?.budgetMax === 60000 && good?.zone === 'Асанбай',
      JSON.stringify(good));

    check('выдуманный вид объекта отбрасывается, а не подставляется',
      validateQuery({ kind: 'вилла', rooms: [2] })?.kind === null);

    check('бюджет строкой становится null, а не нулём',
      validateQuery({ deal: 'sale', budgetMax: 'сорок тысяч' })?.budgetMax === null);

    check('перепутанные границы бюджета меняются местами',
      (() => {
        const q = validateQuery({ deal: 'sale', budgetMin: 60000, budgetMax: 40000 });
        return q?.budgetMin === 40000 && q?.budgetMax === 60000;
      })());

    check('пустой разбор — это null, а не запрос без условий',
      validateQuery({}) === null && validateQuery({ foo: 1, rooms: [] }) === null);

    check('запрос с одним условием уже считается запросом',
      hasAnyCriterion(validateQuery({ zone: 'Джал' }) as QuerySpec) === true);

    // --- классификация: три уровня ---

    const spec: QuerySpec = {
      deal: 'sale', kind: 'flat', rooms: [2], budgetMin: null,
      budgetMax: 60000, currency: 'USD', zone: 'Асанбай',
    };
    const cand = (over: Partial<Candidate>): Candidate => ({
      id: crypto.randomUUID(), deal_type: 'sale', kind: 'flat',
      address: 'Асанбай 1', zone: 'Асанбай', rooms: 2, price: 50000,
      currency: 'USD', ...over,
    });

    const exactly = cand({ id: 'точный' });
    const roomsUnknown = cand({ id: 'без-комнат', rooms: null });
    const wrongRooms = cand({ id: 'тройка', rooms: 3 });
    const overBudget = cand({ id: 'дорогой', price: 80000 });
    const wrongZone = cand({ id: 'джал', zone: 'Джал', address: 'Джал 5' });

    const tiers = classify(spec, [exactly, roomsUnknown, wrongRooms, overBudget, wrongZone], 87);
    check('точное совпадение — все условия выполнены',
      tiers.exact.length === 1 && tiers.exact[0].object.id === 'точный',
      JSON.stringify(tiers.exact.map((x) => x.object.id)));
    check('незаполненная комнатность — это «может подойти», а не отказ',
      tiers.maybe.length === 1 && tiers.maybe[0].object.id === 'без-комнат'
      && tiers.maybe[0].missing === 'комнатность',
      JSON.stringify(tiers.maybe.map((x) => ({ id: x.object.id, m: x.missing }))));
    check('противоречие запросу отсеивается: комнаты, бюджет, район',
      tiers.excluded === 3, String(tiers.excluded));

    // Трёшка на запрос «двушка» — это НЕ «может подойти»: прямое
    // противоречие, показывать его обманом.
    check('объект с чужой комнатностью в «может» не попадает',
      !tiers.maybe.some((x) => x.object.id === 'тройка'));

    // Валюта бюджета и цены сводится курсом. Цена в сомах, бюджет в
    // долларах: 5 000 000 сом / 87 ≈ 57 471 $ — проходит в бюджет 60k.
    const somCand = cand({ id: 'в-сомах', currency: 'KGS', price: 5_000_000 });
    const somResult = classify(spec, [somCand], 87);
    check('цена в сомах приводится к бюджету в долларах по курсу',
      somResult.exact.length === 1, JSON.stringify(somResult));

    // Нет курса и валюты разные — бюджет непроверяем. Это единственное
    // непроверяемое условие, значит объект идёт в «может подойти».
    const noRateTiers = classify(spec, [cand({ id: 'без-курса', currency: 'KGS', price: 5_000_000 })], null);
    check('без курса бюджет не проверяется, а объект не выдумывается подходящим',
      noRateTiers.exact.length === 0 && noRateTiers.maybe.length === 1
      && noRateTiers.maybe[0].missing === 'бюджет',
      JSON.stringify({ e: noRateTiers.exact.length, m: noRateTiers.maybe.length }));

    // --- выборка из настоящего каталога ---

    await loginAs(db, anna);
    const seedObject = async (
      id: string, kind: string, deal: string, state: string,
      rooms: number | null, priceMinor: number, zone: string,
    ) => {
      await db.prepare(
        `insert into objects
           (id, kind, deal_type, address, city, zone, rooms, price_minor, currency,
            photos, search_text, publication_state, actual_at, created_by_agent_id,
            created_at, updated_at)
         values (?, ?, ?, ?, 'Бишкек', ?, ?, ?, 'USD', '[]', ?, ?, ?, ?, ?, ?)`,
      ).bind(id, kind, deal, `${zone} 1`, zone, rooms, priceMinor,
        zone.toLowerCase(), state, iso(), anna, iso(), iso()).run();
    };

    await seedObject('pick-flat-1', 'flat', 'sale', 'published', 2, 55000_00, 'Асанбай');
    await seedObject('pick-flat-2', 'flat', 'sale', 'published', 3, 70000_00, 'Джал');
    await seedObject('pick-draft', 'flat', 'sale', 'draft', 2, 50000_00, 'Асанбай');
    await seedObject('pick-house', 'house', 'sale', 'published', 4, 120000_00, 'Асанбай');
    // Виды для проверки режимов: без них «в коммерции квартир не бывает»
    // проходило бы на пустом списке и ничего не значило.
    await seedObject('pick-shop', 'commercial', 'sale', 'published', null, 300000_00, 'Центр');
    await seedObject('pick-land', 'land', 'sale', 'published', null, 90000_00, 'Орто-Сай');
    await seedObject('pick-garage', 'garage', 'sale', 'published', null, 12000_00, 'Джал');

    // Мандат на первый объект — чтобы считалась комиссия и доля партнёра.
    await db.prepare(
      `insert into mandates
         (id, object_id, valid_from, start_price_minor, listing_agent_id,
          status, created_at, updated_at)
       values (?, 'pick-flat-1', ?, ?, ?, 'active', ?, ?)`,
    ).bind(crypto.randomUUID(), iso(), 55000_00, boris, iso(), iso()).run();

    // Курс мог быть заведён ранними проверками каталога — ставим свой
    // поверх, чтобы подбор считал по известному числу.
    await db.prepare(
      `insert into fx_rates (code, som_per_unit, as_of, fetched_at)
       values ('USD', 87.0, ?, ?)
       on conflict (code) do update
          set som_per_unit = 87.0, as_of = excluded.as_of, fetched_at = excluded.fetched_at`,
    ).bind(iso(), iso()).run();

    const flats = await pickCandidates('sale', 'flat');
    // В пуле есть и объекты ранних проверок — поэтому не считаем их, а
    // проверяем, что наши опубликованные вошли, а черновик и дом нет.
    check('подбор берёт только опубликованные объекты нужного вида',
      flats.every((o) => o.kind === 'flat')
      && flats.some((o) => o.id === 'pick-flat-1')
      && !flats.some((o) => o.id === 'pick-draft')
      && !flats.some((o) => o.id === 'pick-house'),
      JSON.stringify(flats.map((o) => o.id)));

    const withMandate = flats.find((o) => o.id === 'pick-flat-1');
    // Условие партнёру в этом договоре не названо: комиссию считаем, а
    // долю за ведущего агента не обещаем.
    check('у объекта с мандатом считается комиссия, а неназванная доля не выдумана',
      withMandate !== undefined && withMandate.commission_total !== null
      && withMandate.partner_amount === null,
      JSON.stringify({ c: withMandate?.commission_total, p: withMandate?.partner_amount }));

    check('подбор берёт ВЕСЬ пул, а не только свои объекты',
      flats.some((o) => o.id === 'pick-flat-2'),
      JSON.stringify(flats.map((o) => o.id)));

    check('курс для подбора читается из fx_rates',
      await cabinetRate() === 87.0, String(await cabinetRate()));

    // Полный путь классификатора по настоящей выборке.
    const picked = classify(
      { deal: 'sale', kind: 'flat', rooms: [2], budgetMin: null,
        budgetMax: 60000, currency: 'USD', zone: 'Асанбай' },
      flats, await cabinetRate(),
    );
    check('подбор по настоящему каталогу находит двушку в Асанбае',
      picked.exact.length === 1 && picked.exact[0].object.id === 'pick-flat-1',
      JSON.stringify(picked.exact.map((x) => x.object.id)));

    // -----------------------------------------------------------------
    // Свежесть и чипы-подсказки
    // -----------------------------------------------------------------
    //
    // Признаки свежести — то, с чем агент идёт к собственнику, поэтому
    // проверяется не «похоже на правду», а каждое слово: по дате
    // публикации или по своему обходу, и что именно сказано.

    const DAY = 24 * 3600_000;
    const freshNow = Date.parse('2026-12-03T12:00:00.000Z');
    const at = (days: number) => new Date(freshNow - days * DAY).toISOString();
    const marksOf = (over: Partial<Parameters<typeof freshness>[0]>) => freshness({
      postedAt: null, firstSeenAt: null, bumpedAt: null,
      dropPercent: 0, risePercent: 0, ...over,
    }, freshNow).map((m) => m.text);

    check('свежеподанное зовётся новым',
      marksOf({ postedAt: at(1) }).includes('новое объявление'),
      JSON.stringify(marksOf({ postedAt: at(1) })));

    check('месяц на площадке — уже «висит»',
      marksOf({ postedAt: at(40) }).includes('висит 40 дн.'),
      JSON.stringify(marksOf({ postedAt: at(40) })));

    // Главная честность модуля: наш обход начался недавно, и объявление,
    // впервые увиденное вчера, может висеть год. Назвать его новым —
    // соврать агенту ровно в том, что он понесёт собственнику.
    check('по своему обходу новым НЕ зовётся',
      !marksOf({ firstSeenAt: at(1) }).includes('новое объявление'),
      JSON.stringify(marksOf({ firstSeenAt: at(1) })));

    check('и сказано ровно то, что известно',
      marksOf({ firstSeenAt: at(1) }).includes('впервые увидели вчера'),
      JSON.stringify(marksOf({ firstSeenAt: at(1) })));

    check('дата публикации важнее своего обхода',
      marksOf({ postedAt: at(2), firstSeenAt: at(100) }).includes('новое объявление'),
      JSON.stringify(marksOf({ postedAt: at(2), firstSeenAt: at(100) })));

    check('снижение цены названо первым',
      marksOf({ dropPercent: 6, postedAt: at(50) })[0] === 'цена снижалась на 6%',
      JSON.stringify(marksOf({ dropPercent: 6, postedAt: at(50) })));

    check('поднятие цены тоже названо',
      marksOf({ risePercent: 4 }).includes('цена поднималась на 4%'));

    // --- считанное по рынку хранится и не считается дважды ----------
    //
    // Пересчёт читает тысячи объявлений, и на карточке он занимал
    // секунды при КАЖДОМ открытии.
    {
      await loginAs(db, anna);
      const cached = await createObject({
        kind: 'flat', deal_type: 'sale', address: 'Кэшевая 1', city: 'Бишкек',
        area: 50, rooms: 2, price_minor: 5_000_000, currency: 'USD',
      });

      /* Карточка НЕ считает рынок на глазах у агента: перебор 28 тысяч
         объявлений занимает секунды, а база живёт в Калифорнии, и
         агент из Бишкека ждал от пяти до четырнадцати секунд. */
      const cold = await marketView({ ...cached, price: 50_000 });
      check('без сохранённого карточка не считает, а говорит «пусто»',
        cold.computed_at === null && cold.priced === null);
      check('и в базу ничего не пишет',
        (await db.prepare('select 1 as x from market_estimates where object_id = ?')
          .bind(cached.id).first()) === null);

      // Ожидание просят явно — кнопкой «пересчитать».
      const first = await marketView({ ...cached, price: 50_000 }, { wait: true });
      check('по просьбе считается и запоминается', first.computed_at !== null);

      const stored = await db.prepare(
        'select computed_at, length(valuation_json) as bytes'
        + ' from market_estimates where object_id = ?',
      ).bind(cached.id).first<{ computed_at: string; bytes: number | null }>();
      check('ответ лежит в базе', stored !== null);
      // Весь разбор в ответе оценки — сотни объявлений с текстом, 1,1 МБ
      // на объект. Храним выводы, а не разбор.
      check('и весит он немного, без разбора по объявлениям',
        (stored?.bytes ?? 0) < 4000, `${stored?.bytes} байт`);

      const second = await marketView({ ...cached, price: 50_000 });
      check('второй раз берётся сохранённое, а не считается заново',
        second.computed_at === first.computed_at);

      /* Сменилась цена — сохранённое устарело. Но карточка всё равно
         показывает его, с датой: устаревшее число, рядом с которым
         написано, когда его считали, честнее пустоты и быстрее
         пересчёта. Агент видит дату и решает сам. */
      const repriced = await marketView({ ...cached, price: 61_000 });
      check('после смены цены показывается прежнее, с его датой',
        repriced.computed_at === first.computed_at);
      const asked = await marketView({ ...cached, price: 61_000 }, { wait: true });
      check('а по просьбе пересчитывается',
        asked.computed_at !== first.computed_at);

      /* Расписание досчитывает отстающих — чтобы к приходу агента
         сохранённое уже было. */
      await forgetMarketView(cached.id);
      const warmed = await warmMarketViews(4);
      check('расписание досчитывает отстающих', warmed.посчитано > 0,
        JSON.stringify(warmed));
      check('и после него сохранённое есть',
        (await marketView({ ...cached, price: 61_000 })).computed_at !== null);

      await forgetMarketView(cached.id);
      check('«пересчитать» забывает сохранённое',
        (await db.prepare('select 1 as x from market_estimates where object_id = ?')
          .bind(cached.id).first()) === null);
    }

    /* --- реплики чтения: кто читает рядом, а кто первоисточник -------
     *
     * База в Калифорнии, агенты в Бишкеке. Реплика отвечает рядом, но
     * отстаёт на доли секунды, и цена ошибки тут несимметрична: лишний
     * перелёт стоит 150 мс, а решение по устаревшему чтению — неверная
     * запись навсегда. Поэтому правило проверяется тестом.
     */
    {
      const page = { method: 'GET', path: '/cabinet/objects', bookmark: null, signedIn: false };

      check('гостю страницу читает ближняя реплика',
        anchorFor(page) === 'first-unconstrained');

      check('со своей закладкой читает её же',
        anchorFor({ ...page, bookmark: 'bm-1', signedIn: true }) === 'bm-1');

      check('вошёл, а закладки нет — первоисточник',
        anchorFor({ ...page, signedIn: true }) === 'first-primary');

      check('действие формы всегда к первоисточнику',
        anchorFor({ ...page, method: 'POST', bookmark: 'bm-1', signedIn: true })
          === 'first-primary');

      check('и api тоже, даже на чтение',
        anchorFor({ ...page, path: '/api/cron/reminders', bookmark: 'bm-1' })
          === 'first-primary');

      /* Запись внутри сессии видна её же чтению — ради этого всё и
         затевалось: агент сохранил объект и сразу его видит. */
      const mark = newId();
      const seen = await withSession('first-primary', async () => {
        await run(
          'insert into districts (id, city, name, name_normalized, created_at)'
          + ' values (?, ?, ?, ?, ?)',
          mark, 'Бишкек', 'Сессионный', `сессионный-${mark}`, now(),
        );
        return one<{ name: string }>('select name from districts where id = ?', mark);
      });
      check('своя запись видна своему чтению', seen.value?.name === 'Сессионный');
      check('закладка возвращается или сессий тут нет',
        seen.bookmark === null || typeof seen.bookmark === 'string');

      check('после сессии чтение идёт прежним путём',
        (await one<{ name: string }>('select name from districts where id = ?', mark))
          ?.name === 'Сессионный');
    }

    // --- файлы сборки: узел на другой версии и открытая вкладка -------
    {
      const gone = { fetch: async () => new Response(null, {
        status: 404, headers: { 'cache-control': 'public, max-age=31536000, immutable' },
      }) };
      const ask = (path: string, method = 'GET') =>
        new Request(`https://liberterra.kg${path}`, { method });
      const css = '.а{content:"кириллица"}';
      const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(css)));
      await db.prepare(
        'insert into static_files (path, type, body, seen_at) values (?, ?, ?, ?)',
      ).bind('/_next/static/css/old.css', 'text/css; charset=utf-8', b64, now()).run();

      const saved = await buildFile(ask('/_next/static/css/old.css'), gone);
      check('файла нет в этой версии — отдаётся копия',
        saved.status === 200 && saved.headers.get('content-type') === 'text/css; charset=utf-8');
      check('и копия цела, с кириллицей', await saved.text() === css);

      const head = await buildFile(ask('/_next/static/css/old.css', 'HEAD'), gone);
      check('на HEAD тело не едет', head.status === 200 && await head.text() === '');

      const none = await buildFile(ask('/_next/static/css/none.css'), gone);
      check('нет нигде — 404, и браузер его не запоминает',
        none.status === 404 && none.headers.get('cache-control') === 'no-store');

      const own = await buildFile(ask('/_next/static/css/old.css'),
        { fetch: async () => new Response('своё') });
      check('свой файл важнее копии', await own.text() === 'своё');
    }

    /* --- обрыв связи при сохранении объекта --------------------------
     *
     * Привязка подменяется обёрткой, которая рвёт связь в нужном месте:
     * до записи или после неё, когда база записала, но ответ потерялся.
     */
    {
      await loginAs(db, anna);
      const real = env.DB;
      const cut = () => new Error('D1_ERROR: Network connection lost.');
      const broken = (over: Partial<Record<'batch' | 'prepare', unknown>>) => setEnv({
        ...(env as unknown as Record<string, unknown>),
        DB: {
          prepare: (q: string) => real.prepare(q),
          batch: (w: D1PreparedStatement[]) => real.batch(w),
          ...over,
        },
      });
      const heal = () => setEnv(env as unknown as Record<string, unknown>);
      const draftOf = (id: string) => ({
        id, kind: 'flat' as const, deal_type: 'sale' as const, address: 'Обрывная 1',
        price_minor: 5_000_000, currency: 'USD',
        owner_name: `Хозяин ${id.slice(0, 8)}`, owner_phone: null,
      });
      const count = async (id: string) => (await real.prepare(
        'select (select count(*) from objects where id = ?1) as o,'
        + ' (select count(*) from contacts where name = ?2) as c',
      ).bind(id, `Хозяин ${id.slice(0, 8)}`).first<{ o: number; c: number }>())!;

      const after = newId();
      broken({ batch: async (w: D1PreparedStatement[]) => { await real.batch(w); throw cut(); } });
      const survived = await createObject(draftOf(after)).catch(() => null);
      heal();
      check('ответ потерялся после записи — объект признан сохранённым',
        survived?.id === after);

      const before = newId();
      broken({ batch: async () => { throw cut(); } });
      const failed = await createObject(draftOf(before)).then(() => null, (e: unknown) => e);
      heal();
      check('связь оборвалась до записи — отказ, а не молчание', lostConnection(failed));
      check('и в базе пусто', (await count(before)).o === 0);

      const again = await createObject(draftOf(before));
      const twice = await createObject(draftOf(before));
      const n = await count(before);
      check('повторное нажатие сохраняет', again.id === before);
      check('а третье не заводит ни второй объект, ни второго собственника',
        twice.id === before && n.o === 1 && n.c === 1, JSON.stringify(n));

      let reads = 0;
      broken({ prepare: (q: string) => { if (reads++ === 0) throw cut(); return real.prepare(q); } });
      const read = await one<{ x: number }>('select 1 as x').catch(() => null);
      let writes = 0;
      broken({ prepare: () => { writes++; throw cut(); } });
      await one('update objects set zone = zone where id = ? returning id', before).catch(() => null);
      heal();
      check('оборвавшееся чтение повторяется', read?.x === 1 && reads === 2);
      check('а запись не повторяется никогда', writes === 1, String(writes));

      const said = explain(cut());
      check('об обрыве сказано честно: не подтверждено, а не «не сохранилось»',
        said.includes('не подтверждено') && !said.includes('ничего не сохранилось'), said);
    }

    // --- резкая перемена цены: исправление, а не уступка -------------
    //
    // Оба случая найдены на живой базе: участок «подешевел» с 504 до 270
    // тысяч, дом в аренду — с 3,5 млн сом до 40 тысяч. Назвать это
    // скидкой значило бы вручить агенту довод, который рассыплется в
    // первую минуту разговора с собственником.
    check('резкое падение не называется скидкой с процентом',
      marksOf({ dropPercent: 98 })[0] === 'цена менялась резко — похоже на исправление',
      JSON.stringify(marksOf({ dropPercent: 98 })));

    check('резкий рост — тоже исправление',
      marksOf({ risePercent: 70 })[0] === 'цена менялась резко — похоже на исправление');

    check('а уступка в пределах нормы названа процентом',
      marksOf({ dropPercent: 39 })[0] === 'цена снижалась на 39%',
      JSON.stringify(marksOf({ dropPercent: 39 })));

    check('без истории цены о цене молчит',
      marksOf({ postedAt: at(5) }).every((t) => !t.includes('цена')),
      JSON.stringify(marksOf({ postedAt: at(5) })));

    check('нет данных об обновлении — так и сказано',
      marksOf({ postedAt: at(5) }).includes('об обновлении данных нет'));

    check('снятое с площадки названо и предупреждением',
      freshness({
        postedAt: at(5), firstSeenAt: at(5), bumpedAt: at(1),
        dropPercent: 0, risePercent: 0, goneAt: at(1),
      }, freshNow)[0].tone === 'warn');

    // Свежая правка важнее: «обновлено сегодня» это повод звонить сейчас.
    check('обновлённое сегодня — сильный признак',
      freshness({
        postedAt: at(40), firstSeenAt: at(40), bumpedAt: at(0),
        dropPercent: 0, risePercent: 0,
      }, freshNow).some((m) => m.text === 'обновлено сегодня' && m.tone === 'good'));

    // --- история цены по настоящей базе -------------------------------
    //
    // Проверяется через estimate, а не через внутреннюю функцию: важно
    // именно то, что признак доезжает до таблицы, которую видит агент.
    {
      const seg = {
        source: 'house.kg', deal: 'sale' as const, kind: 'flat' as const,
        city: 'Бишкек',
      };
      const mkListing = async (n: number, usdMinor: number) => {
        const id = `marksOf-${n}`;
        await db.prepare(
          `insert into market_listings (
             id, source, source_id, url, deal_type, kind, city, address,
             rooms, area, price_usd_minor, seller_kind, search_text,
             first_seen_at, last_seen_at)
           values (?, ?, ?, ?, ?, ?, ?, ?, 2, 50, ?, 'unknown', ?, ?, ?)`,
        ).bind(
          id, seg.source, id, `https://www.house.kg/details/${id}`,
          seg.deal, seg.kind, seg.city, 'Свежая 1', usdMinor,
          'свежая 1', at(10), at(0),
        ).run();
        return id;
      };

      const ids: string[] = [];
      for (let i = 0; i < 6; i++) ids.push(await mkListing(i, 6_000_000 + i * 10_000));

      // У одного цена была выше: это и должно стать признаком.
      await db.prepare(
        `insert into market_prices (id, listing_id, price_usd_minor, seen_at)
         values (?, ?, ?, ?), (?, ?, ?, ?)`,
      ).bind(
        crypto.randomUUID(), ids[0], 7_000_000, at(10),
        crypto.randomUUID(), ids[0], 6_000_000, at(1),
      ).run();

      const est = await estimate({
        deal: 'sale', kind: 'flat', city: 'Бишкек', zone: null,
        rooms: 2, area: 50, currency: 'USD', period: null,
      });
      const dropped = est.valuation?.used.find((c) => c.id === ids[0]);
      check('снижение цены доезжает до таблицы аналогов',
        dropped?.dropPercent === 14,
        JSON.stringify({ drop: dropped?.dropPercent, used: est.valuation?.used.length }));

      // Валюта на концах истории разная — сравнивать нечего, и признак
      // ОБЯЗАН молчать: иначе сомы сравнятся с долларами и выйдет
      // «падение на 98%» там, где цена не менялась.
      await db.prepare(
        `insert into market_prices (id, listing_id, price_usd_minor, price_kgs_minor, seen_at)
         values (?, ?, null, ?, ?), (?, ?, ?, null, ?)`,
      ).bind(
        crypto.randomUUID(), ids[2], 525_000_000, at(10),
        crypto.randomUUID(), ids[2], 6_000_000, at(1),
      ).run();

      // Срок аренды сменился — тоже несравнимо.
      await db.prepare(
        `insert into market_prices
           (id, listing_id, price_usd_minor, rent_period, seen_at)
         values (?, ?, ?, 'month', ?), (?, ?, ?, 'day', ?)`,
      ).bind(
        crypto.randomUUID(), ids[3], 6_300_000, at(10),
        crypto.randomUUID(), ids[3], 220_000, at(1),
      ).run();

      const steady = est.valuation?.used.find((c) => c.id === ids[1]);
      check('у аналога без истории цена считается неизменной',
        steady?.dropPercent === 0 && steady?.risePercent === 0);

      // Пересчёт ПОСЛЕ вставки этих двух историй: проверяем сами
      // ограждения, а не то, что их не было при первом счёте.
      const again2 = await estimate({
        deal: 'sale', kind: 'flat', city: 'Бишкек', zone: null,
        rooms: 2, area: 50, currency: 'USD', period: null,
      });
      const switched = again2.valuation?.used.find((c) => c.id === ids[2]);
      check('смена валюты в истории изменением цены не считается',
        switched?.dropPercent === 0 && switched?.risePercent === 0,
        JSON.stringify({ drop: switched?.dropPercent, rise: switched?.risePercent }));

      const periodSwitched = again2.valuation?.used.find((c) => c.id === ids[3]);
      check('смена срока аренды изменением цены не считается',
        periodSwitched?.dropPercent === 0 && periodSwitched?.risePercent === 0,
        JSON.stringify({ drop: periodSwitched?.dropPercent }));

      check('дата нашего обхода доезжает тоже',
        typeof dropped?.firstSeenAt === 'string', String(dropped?.firstSeenAt));

      for (const id of ids) {
        await db.prepare('delete from market_listings where id = ?').bind(id).run();
      }
    }

    // --- режимы подбора: четыре вертикали ----------------------------
    //
    // Режим — настройка поиска, а не персонаж. Проверяется ровно то, что
    // он делает: доставляет незаполненное, ограничивает виды, и НЕ
    // переписывает сказанное агентом.

    const EMPTY = {
      deal: null, kind: null, rooms: [], budgetMin: null, budgetMax: null,
      currency: null, zone: null,
    } as QuerySpec;

    check('режим аренды подставляет сделку и сомы',
      JSON.stringify(applyMode(EMPTY, 'rent')) === JSON.stringify({
        ...EMPTY, deal: 'rent', currency: 'KGS',
      }),
      JSON.stringify(applyMode(EMPTY, 'rent')));

    check('режим покупки подставляет продажу и доллары',
      applyMode(EMPTY, 'buy').deal === 'sale'
        && applyMode(EMPTY, 'buy').currency === 'USD');

    // Главное правило: сказанное агентом сильнее кнопки.
    check('названная сделка сильнее режима',
      applyMode({ ...EMPTY, deal: 'sale' }, 'rent').deal === 'sale');

    check('названная валюта сильнее режима',
      applyMode({ ...EMPTY, currency: 'USD' }, 'rent').currency === 'USD');

    // Загородная и коммерция держат обе сделки: дом и продают, и сдают.
    check('загородная сделку не навязывает',
      applyMode(EMPTY, 'country').deal === null);

    check('коммерция сделку не навязывает',
      applyMode(EMPTY, 'commercial').deal === null);

    // Ограничение видов — главное действие режима в выдаче.
    check('без названного вида берутся виды режима',
      JSON.stringify(modeKinds(EMPTY, 'commercial')) === '["commercial","garage"]',
      JSON.stringify(modeKinds(EMPTY, 'commercial')));

    check('названный вид сужает до него одного',
      JSON.stringify(modeKinds({ ...EMPTY, kind: 'house' }, 'country')) === '["house"]');

    // Противоречие названо, а не подменено молча.
    check('квартира в коммерции — противоречие, и назван верный режим',
      wrongMode({ ...EMPTY, kind: 'flat' }, 'commercial') === 'buy',
      String(wrongMode({ ...EMPTY, kind: 'flat' }, 'commercial')));

    check('участок в покупке отправляет в загородную',
      wrongMode({ ...EMPTY, kind: 'land' }, 'buy') === 'country');

    check('дом уместен и в покупке, и в загородной',
      wrongMode({ ...EMPTY, kind: 'house' }, 'buy') === null
        && wrongMode({ ...EMPTY, kind: 'house' }, 'country') === null);

    check('без названного вида противоречия нет',
      wrongMode(EMPTY, 'commercial') === null);

    check('чужой режим из адреса не принимается',
      modeOf('почти-коммерция') === null && modeOf(undefined) === null);

    check('а свой принимается',
      modeOf('country') === 'country');

    // Каждый вид должен быть хоть в одном режиме, иначе объект стал бы
    // недоступен подбору вовсе — и заметили бы это не здесь, а в работе.
    {
      const covered = new Set(MODE_LIST.flatMap((m) => m.kinds));
      const all = ['flat', 'room', 'house', 'townhouse', 'land', 'commercial', 'garage'];
      check('все виды объектов покрыты режимами',
        all.every((k) => covered.has(k as never)),
        all.filter((k) => !covered.has(k as never)).join(', '));
    }

    // --- режим в выдаче по настоящей базе ----------------------------
    {
      const commercialKinds = await pickCandidates('sale', modeKinds(EMPTY, 'commercial'));
      check('в коммерции квартир не бывает',
        commercialKinds.every((c) => c.kind === 'commercial' || c.kind === 'garage'),
        [...new Set(commercialKinds.map((c) => c.kind))].join(', '));

      // Проверка не должна быть пустой: если в базе прогона нет ни
      // одного объекта других видов, «в коммерции квартир не бывает»
      // проходит само собой и ничего не значит.
      const allKinds = [...new Set((await pickCandidates(null, [])).map((c) => c.kind))];
      check('в базе прогона есть виды, которые режим обязан отсечь',
        allKinds.some((k) => ['flat', 'room'].includes(k))
          && allKinds.some((k) => ['land', 'commercial', 'garage'].includes(k)),
        allKinds.join(', '));

      const housing = await pickCandidates('sale', modeKinds(EMPTY, 'buy'));
      check('в покупке нет ни участков, ни коммерции',
        housing.every((c) => !['land', 'commercial', 'garage'].includes(c.kind)),
        [...new Set(housing.map((c) => c.kind))].join(', '));

      // Один вид по-прежнему работает строкой: старый вызов не сломан.
      const onlyFlats = await pickCandidates('sale', 'flat');
      check('вид одной строкой по-прежнему принимается',
        onlyFlats.every((c) => c.kind === 'flat'),
        [...new Set(onlyFlats.map((c) => c.kind))].join(', '));

      check('пустой список видов ничего не ограничивает',
        (await pickCandidates('sale', [])).length >= onlyFlats.length);
    }

    // --- чипы-подсказки ----------------------------------------------
    //
    // Чип обязан быть НАСТОЯЩИМ вопросом: он уходит на ту же страницу и
    // проходит тот же разбор. Поэтому проверяется не текст кнопки, а то,
    // что её вопрос вообще разбирается.

    const objChips = askChips(specOf('objects'), 'какие у меня объекты');
    check('чипы под ответом есть и их не больше четырёх',
      objChips.length > 0 && objChips.length <= 4, String(objChips.length));

    check('чип не повторяет уже заданный вопрос',
      !askChips(specOf('summary'), 'что у меня есть')
        .some((c) => c.q === 'что у меня есть'),
      JSON.stringify(askChips(specOf('summary'), 'что у меня есть').map((c) => c.q)));

    check('у ответа про аренду чипа «только аренда» нет',
      !askChips({ ...specOf('objects'), deal: 'rent' }, '')
        .some((c) => c.label === 'только аренда'));

    check('спросившему про выгрузку её не предлагают снова',
      !askChips({ ...specOf('objects'), feedGapsOnly: true }, '')
        .some((c) => c.label.includes('house.kg')));

    // --- чипы подбора: одно условие ослаблено ------------------------
    const pickSpec = {
      deal: 'sale' as const, kind: 'flat' as const, rooms: [2],
      budgetMin: null, budgetMax: 60000, currency: 'USD' as const, zone: 'Асанбай',
    };
    const pc = pickChips(pickSpec, '');
    const label = (l: string) => pc.find((c) => c.label === l)?.q ?? '';

    check('чип «без района» убирает только район',
      label('без района') === '2-комнатная квартира на продажу до 60 000 долларов',
      label('без района'));

    check('чип бюджета поднимает его на 20% и сохраняет район',
      label('бюджет выше на 20%')
        === '2-комнатная квартира на продажу до 72 000 долларов в Асанбай',
      label('бюджет выше на 20%'));

    check('чип «±1 комната» расширяет комнатность',
      label('±1 комната').startsWith('1-3 комнаты квартира'),
      label('±1 комната'));

    // Вид и сделку чипы не трогают нарочно: участок на продажу вместо
    // квартиры в аренду — это другой запрос, а не расширение этого.
    check('вид объекта чипы не снимают',
      pc.every((c) => c.q.includes('квартира')),
      JSON.stringify(pc.map((c) => c.q)));

    check('сделку чипы не снимают',
      pc.every((c) => c.q.includes('на продажу')));

    // Обратный разбор: фраза чипа должна читаться теми же правилами, по
    // которым её собрали. Проверяем через validateQuery на разборе,
    // который дала бы модель на такой фразе.
    check('фраза чипа собрана в том же виде, что понимает разбор',
      phraseOf({ ...pickSpec, rooms: [] })
        === 'квартира на продажу до 60 000 долларов в Асанбай',
      phraseOf({ ...pickSpec, rooms: [] }));

    // -----------------------------------------------------------------
    // Вопрос по базе: разбор темы и подсчёт ответа
    // -----------------------------------------------------------------
    //
    // Тему вопроса выбирает модель, но граница доверия — validateAsk:
    // сюда приходит сырой JSON, отсюда выходит только AskSpec. Числа
    // модель не называет, их считает answerAsk по теме.

    check('тема из списка принимается',
      validateAsk({ topic: 'objects' })?.topic === 'objects');

    check('выдуманная тема отбрасывается целиком',
      validateAsk({ topic: 'комиссии-за-вторник' }) === null);

    // Это и есть главное: тема по умолчанию ответила бы НЕ на тот вопрос
    // правильным числом, и его унесли бы клиенту.
    check('без темы ответа нет, а не тема по умолчанию',
      validateAsk({ deal: 'rent', feedGapsOnly: true }) === null);

    check('условия разбираются',
      JSON.stringify(validateAsk({
        topic: 'objects', deal: 'rent', state: 'draft',
        zone: 'Асанбай', text: 'Киевская', feedGapsOnly: true,
      })) === JSON.stringify({
        topic: 'objects', deal: 'rent', state: 'draft',
        zone: 'Асанбай', text: 'Киевская', feedGapsOnly: true,
      }),
      JSON.stringify(validateAsk({
        topic: 'objects', deal: 'rent', state: 'draft',
        zone: 'Асанбай', text: 'Киевская', feedGapsOnly: true,
      })));

    check('выдуманное состояние отбрасывается, тема остаётся',
      validateAsk({ topic: 'objects', state: 'почти-продан' })?.state === null);

    check('выдуманная сделка отбрасывается',
      validateAsk({ topic: 'objects', deal: 'обмен' })?.deal === null);

    check('длинный район обрезается, а не отбрасывает весь разбор',
      validateAsk({ topic: 'objects', zone: 'я'.repeat(200) })?.zone?.length === 60);

    check('не объект — разбора нет',
      validateAsk('objects') === null && validateAsk(null) === null);

    check('признак выгрузки только строгим true',
      validateAsk({ topic: 'objects', feedGapsOnly: 'да' })?.feedGapsOnly === false);

    // --- ответ считает база, а не модель -----------------------------
    await loginAs(db, anna);

    const askObjects = await answerAsk(specOf('objects'));
    // Тем же запросом и с той же страницей: страница по умолчанию
    // отдаёт 20 строк, а помощник — до 200, и сравнивать надо сравнимое.
    const annaCount = (await objectList({ view: 'active', perPage: 200 })).rows.length;
    check('ответ об объектах совпадает со списком объектов',
      askObjects.facts.find((f) => f.label === 'Найдено')?.value
        === new Intl.NumberFormat('ru-RU').format(annaCount),
      JSON.stringify({ ответ: askObjects.facts, список: annaCount }));

    const askSummary = await answerAsk(specOf('summary'));
    const annaCounters = await cabinetCounters();
    check('сводка совпадает со счётчиками главной',
      askSummary.facts.find((f) => f.label === 'Объектов')?.value
        === new Intl.NumberFormat('ru-RU').format(annaCounters?.objects ?? 0),
      JSON.stringify({ ответ: askSummary.facts[0], счётчик: annaCounters?.objects }));

    const askDeals = await answerAsk(specOf('deals'));
    const askDealCounts = await dealCounts();
    check('сделки совпадают с их счётчиком',
      askDeals.facts.find((f) => f.label === 'В работе')?.value
        === new Intl.NumberFormat('ru-RU').format(askDealCounts.open));

    // Спрошенное состояние открывает архив: иначе «сколько снятых»
    // честно отвечало бы нулём, потому что рабочий срез архив прячет.
    const withdrawnSpec = { ...specOf('objects'), state: 'withdrawn' as const };
    const askWithdrawn = await answerAsk(withdrawnSpec);
    const withdrawnRows = (await objectList({ state: 'withdrawn', view: 'all' })).rows.length;
    /* CSV объектов отбирает то же, что страница. */
    const objTotal = (await objectList({ view: 'all', perPage: 5000 })).total;
    const objWrong: string[] = [];
    for (const qs of ['', 'state=withdrawn', 'kind=flat', 'kind=commercial', 'rooms=2',
      'bmin=100000&cur=USD', 'amin=80', 'stale=1', 'src=me', 'deal=sale']) {
      const shown = (await objectList({
        ...objectQuery(parseFilters(Object.fromEntries(new URLSearchParams(qs)))), perPage: 5000,
      })).total;
      const res = await exportObjects(new Request(`https://x/cabinet/objects/export?${qs}`));
      const filed = (await res.text()).replace(/"(?:[^"]|"")*"/g, '""')
        .trim().split(/\r?\n/).length - 1;
      if (filed !== shown || shown >= objTotal) objWrong.push(`${qs || 'без фильтра'}: ${filed}/${shown}/${objTotal}`);
    }
    check(`CSV объектов отбирает то же, что страница ${objWrong.join('; ')}`, objWrong.length === 0);
    check('вопрос о снятых смотрит в архив',
      askWithdrawn.facts.find((f) => f.label === 'Найдено')?.value
        === new Intl.NumberFormat('ru-RU').format(withdrawnRows),
      JSON.stringify({ ответ: askWithdrawn.facts, архив: withdrawnRows }));

    // Вопрос про выгрузку отбирает только опубликованные с пробелами.
    const askGaps = await answerAsk({ ...specOf('objects'), feedGapsOnly: true });
    check('про house.kg показываются только опубликованные с пробелами',
      askGaps.objects.every((o) =>
        o.publication_state === 'published' && o.feed_gaps.length > 0),
      JSON.stringify(askGaps.objects.map((o) => [o.publication_state, o.feed_gaps])));

    // Итоги по агентам — только админу, и это отказ, а не пустая сводка.
    await loginAs(db, vera);
    await db.prepare(`update agents set status = 'approved' where id = ?`).bind(vera).run();
    await loginAs(db, vera);
    const askMonths = await answerAsk(specOf('months'));
    check('итоги по агентам обычному агенту не считаются',
      askMonths.facts.length === 0 && (askMonths.note ?? '').includes('админ'),
      JSON.stringify(askMonths));

    await loginAs(db, anna);


    // -----------------------------------------------------------------
    // Проверка договора
    // -----------------------------------------------------------------
    //
    // Проверяется на связном тексте, а не на словах по одному: правило,
    // которое срабатывает на слове «срок» в любом контексте, бесполезно,
    // и увидеть это можно только на договоре целиком.

    const RENT_OK = [
      'ДОГОВОР НАЙМА ЖИЛОГО ПОМЕЩЕНИЯ',
      'г. Бишкек, 15 января 2026 г.',
      'Орозов Нурлан Бакытович, паспорт AN1234567, выдан МКК,',
      'именуемый Наймодатель, и Иванова Мария Петровна, паспорт AN7654321,',
      'именуемая Наниматель, заключили договор о следующем.',
      '1. Наймодатель передаёт квартиру № 45, расположенную по адресу:',
      'ул. Киевская 120, площадью 62 кв. м.',
      '2. Плата составляет 45 000 сом в месяц. Оплата не позднее 5 числа',
      'каждого месяца. Залог 45 000 сом возвращается при выезде за вычетом',
      'задолженности. Коммунальные платежи и электроэнергия — за счёт Нанимателя.',
      '3. Срок договора: с 15.01.2026 по 15.01.2027.',
      '4. Расторжение возможно по соглашению сторон, с предупреждением за 30 дней.',
      '5. Квартира передаётся по акту приёма-передачи.',
      'Подписи сторон: ___________ / ___________',
    ].join('\n');

    const rentReport = checkContract(RENT_OK, 'rent');
    const miss = (r: typeof rentReport) =>
      r.items.filter((i) => !i.found).map((i) => i.id);

    check('в полном договоре аренды ничего обязательного не теряется',
      rentReport.missingMust === 0, miss(rentReport).join(', '));

    check('и желательного тоже',
      rentReport.missingShould === 0, miss(rentReport).join(', '));

    // У каждого найденного пункта должен быть кусок текста: без него
    // проверке придётся верить на слово, а это ровно то, чего мы избегаем.
    check('у каждого найденного пункта показан кусок договора',
      rentReport.items.filter((i) => i.found).every((i) => (i.quote ?? '').length > 0),
      JSON.stringify(rentReport.items.filter((i) => i.found && !i.quote).map((i) => i.id)));

    // --- чего нет, то и названо ---------------------------------------
    const contractNoTerm = checkContract(RENT_OK.replace(
      '3. Срок договора: с 15.01.2026 по 15.01.2027.', '',
    ), 'rent');
    check('выброшенный срок замечен',
      miss(contractNoTerm).includes('term'), miss(contractNoTerm).join(', '));

    const noAct = checkContract(RENT_OK.replace(
      '5. Квартира передаётся по акту приёма-передачи.', '',
    ), 'rent');
    check('выброшенный акт приёма-передачи замечен',
      miss(noAct).includes('handover'), miss(noAct).join(', '));

    const noPay = checkContract(RENT_OK.replace(
      'Оплата не позднее 5 числа', 'Оплата когда получится',
    ).replace('каждого месяца. ', ''), 'rent');
    check('пропавший порядок оплаты замечен',
      miss(noPay).includes('pay_order'), miss(noPay).join(', '));

    // --- опасные формулировки -----------------------------------------
    const warned = checkContract(
      `${RENT_OK}\n6. Наймодатель вправе расторгнуть договор в одностороннем`
      + ' порядке. Залог не возвращается. Договор автоматически продлевается.'
      + ' За просрочку начисляется пеня 1% в день.',
      'rent',
    );
    const warnIds = warned.warnings.map((w) => w.id);
    check('односторонний выход назван',
      warnIds.includes('unilateral'), warnIds.join(', '));
    check('невозвратный залог назван',
      warnIds.includes('deposit_kept'), warnIds.join(', '));
    check('автопродление названо',
      warnIds.includes('auto_renew'), warnIds.join(', '));
    check('пеня названа',
      warnIds.includes('penalty'), warnIds.join(', '));

    check('у каждой формулировки показан кусок договора',
      warned.warnings.every((w) => w.quote.length > 0));

    // Нормальный договор не должен обрастать замечаниями на пустом месте:
    // проверка, которая кричит на всё, перестаёт работать как сигнал.
    check('в обычном договоре лишних замечаний нет',
      warned.warnings.length - rentReport.warnings.length === 4,
      JSON.stringify({ norm: rentReport.warnings.map((w) => w.id), warnIds }));

    // --- договор, написанный другими словами --------------------------
    //
    // У каждого пункта несколько выражений, и первый договор проверил
    // лишь те, что в нём встретились. Правило, где работает одно
    // выражение из трёх, проходит проверку и тихо врёт на живом
    // договоре, написанном иначе. Поэтому второй текст — нарочно в
    // другой манере: так договоры пишут сами собственники.
    const RENT_PLAIN = [
      'Договор аренды',
      'Бишкек, 02.02.2026',
      'Я, Асанов Талант, удостоверение личности ID2345678, сдаю,',
      'а Петров Сергей, ИНН 20101199000123, снимает жильё.',
      'Объект: г. Бишкек, улица Токтогула 55, кв. № 12, 48 м2.',
      'Стоимость: сом 38000 ежемесячно, предоплата за первый месяц.',
      'Обеспечительный платёж 38000 сом.',
      'Счётчики за свет и отопление оплачивает арендатор.',
      'Договор на 11 месяцев.',
      'Прекращение договора — по письменному уведомлению за 14 дней.',
      'Передаточный акт прилагается.',
      'Ф.И.О. и подписи сторон ниже.',
    ].join('\n');

    const plainRent = checkContract(RENT_PLAIN, 'rent');
    check('договор, написанный другими словами, разбирается так же',
      plainRent.missingMust === 0 && plainRent.missingShould === 0,
      plainRent.items.filter((i) => !i.found).map((i) => i.id).join(', '));

    // --- купля-продажа: свои пункты -----------------------------------
    const SALE = [
      'ДОГОВОР КУПЛИ-ПРОДАЖИ КВАРТИРЫ',
      'г. Бишкек, 20 января 2026 г.',
      'Продавец: Орозов Н.Б., паспорт AN1234567. Покупатель: Иванов И.И.,',
      'паспорт AN2222222.',
      'Предмет: квартира № 45 по адресу ул. Киевская 120, площадью 62 кв. м.',
      'Цена: 95 000 долларов США.',
      'Продавец заявляет, что квартира не заложена, не состоит в споре и под',
      'арестом не находится, обременений не имеет.',
      'Продавец обязуется снять с регистрационного учёта всех прописанных лиц.',
      'Договор подлежит нотариальному удостоверению и регистрации в',
      'Госрегистре.',
      'Расторжение — по соглашению сторон.',
      'Квартира передаётся по акту приёма-передачи.',
      'Подписи: ___________ / ___________',
    ].join('\n');

    const saleReport = checkContract(SALE, 'sale');
    check('в договоре купли-продажи ничего обязательного не теряется',
      saleReport.missingMust === 0, miss(saleReport).join(', '));

    // Срок и залог — пункты аренды, и в купле-продаже их спрашивать нельзя:
    // проверка, требующая лишнего, учит агента не читать её ответы.
    check('пункты аренды в купле-продаже не спрашиваются',
      !saleReport.items.some((i) => ['term', 'deposit', 'notice', 'pay_order'].includes(i.id)),
      saleReport.items.map((i) => i.id).join(', '));

    check('а пункты купли-продажи не спрашиваются в аренде',
      !rentReport.items.some((i) => ['notary', 'encumbrance', 'registered'].includes(i.id)),
      rentReport.items.map((i) => i.id).join(', '));

    const noNotary = checkContract(SALE.replace(
      'Договор подлежит нотариальному удостоверению и регистрации в', '',
    ).replace('Госрегистре.', ''), 'sale');
    check('отсутствие нотариуса и регистрации замечено',
      miss(noNotary).includes('notary'), miss(noNotary).join(', '));

    const byProxy = checkContract(
      `${SALE}\nПродавец действует на основании доверенности.`, 'sale',
    );
    check('подпись по доверенности названа отдельно',
      byProxy.warnings.some((w) => w.id === 'proxy'));

    // --- границы -------------------------------------------------------
    check('два абзаца договором не считаются',
      tooShort('Договор аренды. Сдаю квартиру за 40 тысяч.'));

    check('а полный договор считается',
      !tooShort(RENT_OK));

    // Кириллица и границы слова: ровно та ловушка, на которой уже
    // спотыкался разбор house.kg — \b в JavaScript работает с латиницей.
    check('границы слова работают с кириллицей',
      checkContract(
        `${'я'.repeat(300)} срок договора: с 01.01.2026 по 01.01.2027`, 'rent',
      ).items.find((i) => i.id === 'term')?.found === true);

    check('число проверяемых пунктов называется и оно разное у сделок',
      ruleCount('rent') > 0 && ruleCount('sale') > 0
        && ruleCount('rent') !== ruleCount('sale'),
      `${ruleCount('rent')} / ${ruleCount('sale')}`);

    // -----------------------------------------------------------------
    // История обращений к ассистентам
    // -----------------------------------------------------------------
    //
    // Хранится вопрос, а не ответ, и своя история — только своя. Второе
    // проверяется отдельно и под админом: это инвариант, а не вежливость.

    await loginAs(db, anna);

    await recordAsk({
      surface: 'pick', phrase: 'двушка до 60 тысяч в Асанбае',
      extra: 'Покупка', href: '/cabinet/pick?mode=buy&q=1',
    });
    const histOne = await historyOf('pick');
    check('заданный вопрос попадает в историю',
      histOne.length === 1 && histOne[0].phrase === 'двушка до 60 тысяч в Асанбае',
      JSON.stringify(histOne.map((h) => h.phrase)));

    // Запись идёт при отрисовке ответа, поэтому обновление страницы и
    // возврат «назад» не должны плодить строки — иначе список сбоку
    // через минуту работы состоял бы из одного запроса двадцать раз.
    await recordAsk({
      surface: 'pick', phrase: 'двушка до 60 тысяч в Асанбае',
      extra: 'Покупка', href: '/cabinet/pick?mode=buy&q=1',
    });
    const histAgain = await historyOf('pick');
    check('повторный тот же вопрос не плодит строки, а считается',
      histAgain.length === 1 && histAgain[0].asked === 2,
      JSON.stringify({ n: histAgain.length, asked: histAgain[0]?.asked }));

    // Тот же текст в другом режиме — другой вопрос: выдача будет другая.
    await recordAsk({
      surface: 'pick', phrase: 'двушка до 60 тысяч в Асанбае',
      extra: 'Аренда', href: '/cabinet/pick?mode=rent&q=1',
    });
    check('та же фраза в другом режиме — отдельный вопрос',
      (await historyOf('pick')).length === 2);

    // Ассистенты не смешиваются.
    await recordAsk({
      surface: 'ask', phrase: 'что у меня есть', href: '/cabinet/ask?q=2',
    });
    check('история одного ассистента не попадает к другому',
      (await historyOf('ask')).length === 1 && (await historyOf('pick')).length === 2);

    check('пустая фраза в историю не идёт',
      (await recordAsk({ surface: 'ask', phrase: '   ', href: '/x' }),
        (await historyOf('ask')).length) === 1);

    // Список обрезается: список сбоку, который надо прокручивать,
    // перестаёт быть списком последних.
    for (let i = 0; i < 25; i++) {
      await recordAsk({
        surface: 'value', phrase: `оценка ${i}`, href: `/cabinet/assistant?a=${i}`,
      });
    }
    const trimmed = await historyOf('value');
    check('история не растёт без предела',
      trimmed.length === 20, String(trimmed.length));
    check('и обрезается с конца, а не с начала',
      trimmed[0].phrase === 'оценка 24' && !trimmed.some((h) => h.phrase === 'оценка 0'),
      JSON.stringify(trimmed.slice(0, 2).map((h) => h.phrase)));

    // --- своя история только своя ------------------------------------
    //
    // ИНВАРИАНТ. По истории поиска видно, кого агент ищет, сколько раз
    // возвращался и чего не нашёл. Админу чужая не видна тоже.
    await loginAs(db, boris);
    await db.prepare(`update agents set status = 'approved' where id = ?`).bind(boris).run();
    await loginAs(db, boris);
    check('чужую историю не видно',
      (await historyOf('pick')).length === 0,
      JSON.stringify(await historyOf('pick')));

    await recordAsk({
      surface: 'pick', phrase: 'дом в Орто-Сае', href: '/cabinet/pick?q=3',
    });
    const borisOwn = await historyOf('pick');
    check('своя история при этом ведётся',
      borisOwn.length === 1 && borisOwn[0].phrase === 'дом в Орто-Сае');

    // Чужую строку не удалить, даже зная её идентификатор: условие по
    // агенту сидит в самом delete, а не в проверке перед ним.
    await loginAs(db, anna);
    const annaHistRow = (await historyOf('pick'))[0];
    check('строка Анны для проверки на месте', annaHistRow !== undefined);
    if (!annaHistRow) throw new Error('история Анны пуста — проверять нечего');
    await loginAs(db, boris);
    await forgetAsk(annaHistRow.id);
    await loginAs(db, anna);
    check('чужую строку истории удалить нельзя',
      (await historyOf('pick')).some((h) => h.id === annaHistRow.id),
      JSON.stringify((await historyOf('pick')).map((h) => h.phrase)));

    // А свою — можно, и это не удобство: журнал своей работы, который
    // нельзя стереть, это слежка.
    await forgetAsk(annaHistRow.id);
    check('свою строку истории удалить можно',
      !(await historyOf('pick')).some((h) => h.id === annaHistRow.id));

    await clearHistory('pick');
    check('и всю историю у ассистента — тоже',
      (await historyOf('pick')).length === 0);

    const valueLeft = (await historyOf('value')).length;
    check('а у другого ассистента она осталась',
      valueLeft === 20, String(valueLeft));

    // История Бориса при этом нетронута: чистилось только своё.
    await loginAs(db, boris);
    check('чужая история чисткой не затронута',
      (await historyOf('pick')).length === 1);
    await loginAs(db, anna);

    check('чужой ассистент из адреса не принимается',
      surfaceOf('подбор') === null && surfaceOf('pick') === 'pick');


    // -----------------------------------------------------------------
    // Автоподбор под потребность
    //
    // Отбор и отслеживание считают по одному разбору (judge), и главное,
    // что здесь проверяется, — что они не разошлись: да/нет трека обязан
    // быть следствием разбора, а не вторым правилом рядом с ним.
    // -----------------------------------------------------------------
    {
      const req: MatchReq = {
        deal_type: 'sale', budgetMin: null, budgetMax: 100000, budgetCurrency: 'USD',
        zones: ['Асанбай'], rooms: [3], kinds: ['flat'],
        areaMin: 80, areaMax: 120,
      };
      const obj = (over: Record<string, unknown> = {}) => ({
        deal_type: 'sale' as const, kind: 'flat', address: 'Асанбай 7',
        zone: 'Асанбай', rooms: 3, area: 100, price: 95000, currency: 'USD',
        ...over,
      });

      // ВИД ПОМЕЩЕНИЯ: тип «коммерческая» сходился у склада и у салона
      // красоты одинаково, и цветочному приносило ангары за городом.
      {
        const shop: MatchReq = {
          deal_type: 'rent', budgetMin: null, budgetMax: null, budgetCurrency: 'USD',
          zones: [], rooms: [], kinds: ['commercial'], subkinds: ['retail'],
          areaMin: null, areaMax: null,
        };
        const space = (subkind: string | null) => ({
          deal_type: 'rent' as const, kind: 'commercial', subkind,
          address: 'Чүй 120', zone: null, rooms: null, area: null,
          price: 900, currency: 'USD',
        });

        check('магазин сходится магазину',
          judge(shop, space('retail'), 87).fits.includes('space'));
        check('а склад — промах, а не совпадение',
          judge(shop, space('warehouse'), 87).misses.includes('space'));
        // Половина коммерческих карточек пришла из Битрикса без вида:
        // промахом они исчезли бы из подбора целиком.
        check('объект без вида — «не знаем», не промах',
          judge(shop, space(null), 87).unknown.includes('space'));
        // Не назвал вид — не сравниваем: иначе у всех жилых заявок
        // появился бы шестой промах из ниоткуда.
        check('вид не назван — условие не сравнивается',
          judge({ ...shop, subkinds: [] }, space('warehouse'), 87).misses.length === 0);
      }

      const all5 = judge(req, obj(), 87);
      check('сошлись все пять условий, промахов нет',
        all5.fits.length === 5 && all5.misses.length === 0 && all5.unknown.length === 0,
        JSON.stringify(all5));
      check('и да/нет трека — следствие того же разбора',
        objectMatchesRequirement(req, obj(), 87) === true);

      // Дороже на 10% — это «рядом»: разговор с клиентом такое решает.
      const over10 = judge(req, obj({ price: 110000 }), 87);
      check('дороже на десятую — промах, но рядом',
        over10.misses.length === 1 && over10.near.length === 1
          && over10.near[0] === 'budget', JSON.stringify(over10));
      check('подпись промаха называет, насколько дороже',
        nearNote(req, obj({ price: 110000 }), 87, 'budget') === 'дороже на 10%',
        nearNote(req, obj({ price: 110000 }), 87, 'budget'));
      check('но для трека это всё равно НЕ совпадение',
        objectMatchesRequirement(req, obj({ price: 110000 }), 87) === false);

      // Вдвое дороже — не «рядом» ни при какой доброте.
      const over100 = judge(req, obj({ price: 200000 }), 87);
      check('вдвое дороже — промах и не рядом',
        over100.misses.length === 1 && over100.near.length === 0);

      // Соседняя комнатность — рядом, через две — нет.
      check('двушка вместо трёшки — рядом',
        judge(req, obj({ rooms: 2 }), 87).near.includes('rooms'));
      check('однушка вместо трёшки — уже нет',
        judge(req, obj({ rooms: 1 }), 87).near.length === 0);
      check('подпись говорит, в какую сторону',
        nearNote(req, obj({ rooms: 2 }), 87, 'rooms') === 'на комнату меньше');

      // Район и тип «рядом» не бывают никогда: гараж не почти квартира.
      check('другой район — промах без снисхождения',
        judge(req, obj({ zone: 'Джал', address: 'Джал 5' }), 87).near.length === 0);
      check('другой тип — тоже',
        judge(req, obj({ kind: 'garage' }), 87).near.length === 0);

      // Нехватка данных — «неизвестно», а не «подходит» и не «рядом».
      const noArea = judge(req, obj({ area: null }), 87);
      check('объект без площади: неизвестно, а не совпадение',
        noArea.unknown.includes('area') && !noArea.fits.includes('area')
          && !noArea.misses.includes('area'), JSON.stringify(noArea));
      check('и трек о нём молчит',
        objectMatchesRequirement(req, obj({ area: null }), 87) === false);

      // Бюджет в сомах. Хранится как названо, а сравнивается в долларах
      // — иначе «6 000 000 сом» читалось бы как шесть миллионов долларов
      // и под потребность подошло бы всё, что есть в базе.
      const som: MatchReq = { ...req, budgetMax: 8_700_000, budgetCurrency: 'KGS' };
      check('сомовый бюджет сравнивается с долларовой ценой через курс',
        judge(som, obj({ price: 95000 }), 87).fits.includes('budget'),
        JSON.stringify(judge(som, obj({ price: 95000 }), 87)));
      check('и дороже него — промах, а не совпадение',
        judge(som, obj({ price: 120000 }), 87).misses.includes('budget'));

      // Курса нет — сравнивать нечем. «Неизвестно», а не «подходит»:
      // выдать непроверенное за совпадение значило бы соврать ровно там,
      // ради чего подбор затеян.
      const noRate = judge(som, obj({ price: 95000 }), null);
      check('сомовый бюджет без курса: неизвестно, а не совпадение',
        noRate.unknown.includes('budget') && !noRate.fits.includes('budget'),
        JSON.stringify(noRate));
      check('и трек о таком молчит',
        objectMatchesRequirement(som, obj({ price: 95000 }), null) === false);
      check('а долларовый бюджет без курса сравнивается как обычно',
        judge(req, obj({ price: 95000 }), null).fits.includes('budget'));

      // Непереводима может быть и вторая сторона — цена объекта.
      check('сомовая цена без курса — тоже неизвестно',
        judge(req, obj({ price: 8_700_000, currency: 'KGS' }), null)
          .unknown.includes('budget'));

      // Незаданное условие не сравнивается вовсе.
      const loose: MatchReq = {
        deal_type: 'sale', budgetMin: null, budgetMax: null, budgetCurrency: 'USD',
        zones: [], rooms: [], kinds: ['flat'], areaMin: null, areaMax: null,
      };
      const one = judge(loose, obj({ area: null, rooms: null }), null);
      check('незаполненные условия не сравниваются и неясности не создают',
        one.fits.length === 1 && one.misses.length === 0 && one.unknown.length === 0,
        JSON.stringify(one));
    }

    // --- автоподбор по настоящей базе ---
    {
      await loginAs(db, anna);

      const pickClient = await createContact({
        name: 'Подборов Клиент', phone: '0555 61 62 63',
      });
      const pickNeed = await createRequirement({
        contact_id: pickClient.id, deal_type: 'sale',
        budget_max_minor: 100_000_00,
        zones: ['Асанбай'], rooms: [3], kinds: ['flat'],
        area_min: 80, area_max: 120,
      });

      // Собственник один на все четыре объекта: телефон в базе
      // уникален, и четыре «хозяина подбора» с одним номером не
      // заведутся — это свойство базы, а не помеха проверке.
      const pickOwner = await createContact({
        name: 'Хозяин Подбора', phone: '0700 61 62 63',
      });
      const mk = (over: Record<string, unknown>) => createObject({
        kind: 'flat', deal_type: 'sale', address: 'Асанбай 7',
        zone: 'Асанбай', rooms: 3, area: 100,
        price_minor: 95_000_00, currency: 'USD',
        owner_contact_id: pickOwner.id,
        ...over,
      } as Parameters<typeof createObject>[0]);

      const fitting = await mk({});
      const dear = await mk({ address: 'Асанбай 8', price_minor: 110_000_00 });
      const wrongZone = await mk({ address: 'Джал 5', zone: 'Джал' });
      const garage = await mk({ address: 'Асанбай 9', kind: 'garage' });

      const pick = await pickForRequirement(pickNeed.id);
      const ids = (rows: { id: string }[]) => rows.map((x) => x.id);

      check('подходящий объект попал в «сошлось всё»',
        ids(pick?.exact ?? []).includes(fitting.id),
        JSON.stringify(ids(pick?.exact ?? [])));
      check('дороже на десятую — в «почти», а не в «сошлось»',
        ids(pick?.close ?? []).includes(dear.id)
          && !ids(pick?.exact ?? []).includes(dear.id),
        JSON.stringify(ids(pick?.close ?? [])));
      check('у него подписано, насколько дороже',
        (pick?.close ?? []).find((x) => x.id === dear.id)?.near_note === 'дороже на 10%',
        (pick?.close ?? []).find((x) => x.id === dear.id)?.near_note);
      check('объект из другого района не предложен вовсе',
        !ids(pick?.exact ?? []).includes(wrongZone.id)
          && !ids(pick?.close ?? []).includes(wrongZone.id));
      check('гараж не предложен вовсе',
        !ids(pick?.exact ?? []).includes(garage.id)
          && !ids(pick?.close ?? []).includes(garage.id));
      check('у подходящего перечислено, что именно сошлось',
        ((pick?.exact ?? []).find((x) => x.id === fitting.id)?.fits ?? []).length === 5,
        JSON.stringify((pick?.exact ?? []).find((x) => x.id === fitting.id)?.fits));

      // Уже подобранное не предлагаем заново: оно и так на странице выше.
      await createMatch(fitting.id, pickNeed.id);
      const after = await pickForRequirement(pickNeed.id);
      check('подобранный объект исчезает из предложений',
        !ids(after?.exact ?? []).includes(fitting.id),
        JSON.stringify(ids(after?.exact ?? [])));

      // Потребность без единого условия: подбирать не по чему, и выдавать
      // весь каталог под видом подбора нельзя.
      const bare = await createRequirement({
        contact_id: pickClient.id, deal_type: 'sale',
      });
      const barePick = await pickForRequirement(bare.id);
      check('без условий подбор пуст, а не равен каталогу',
        barePick?.criteria === 0 && barePick.exact.length === 0
          && barePick.close.length === 0,
        JSON.stringify(barePick));

      // Обратная сторона: заявка без условий не должна «подходить»
      // объекту. Разбор честно отвечает «промахов нет» — промахнуться не
      // обо что, — и на боевом объекту так подошло 325 заявок из 1343.
      const demandBare = await demandFor(fitting.id);
      const demandNeeds = await demandFor(dear.id);
      check('видно, у скольких из подходящих назван бюджет',
        (demandBare?.fitsWithBudget ?? -1) >= 0
        && (demandBare?.fitsWithBudget ?? 0) <= (demandBare?.fits ?? 0),
        JSON.stringify(demandBare));
      check('заявка без условий не считается подходящей',
        (demandBare?.fits ?? 0) >= 1 && (demandBare?.fits ?? 0) < 50,
        JSON.stringify(demandBare));
      // Список «кому подходит» — чтобы число не осталось похвальбой.
      check('видно, кому именно подходит, а не только сколько',
        (demandBare?.top.length ?? 0) > 0
        && (demandBare?.top.length ?? 0) <= 8
        && (demandBare?.top.length ?? 0) <= (demandBare?.fits ?? 0),
        JSON.stringify(demandBare?.top.map((r) => r.id)));
      check('кому объект дорог — видно по бюджету',
        demandNeeds !== null,
        JSON.stringify(demandNeeds));
    }

    // -----------------------------------------------------------------
    // Отслеживание заявки: новый подходящий объект становится задачей
    // -----------------------------------------------------------------

    // Предикат совпадения — консервативный: при любой неясности НЕ
    // совпадает, потому что ложное совпадение это спам-задача, от которой
    // отслеживание выключат, а пропуск — тихая мелочь.
    const needReq: MatchReq = {
      deal_type: 'sale', budgetMin: null, budgetMax: 60000, budgetCurrency: 'USD',
      zones: ['Асанбай'], rooms: [2],
      kinds: [], areaMin: null, areaMax: null,
    };
    const trkObj = (over: Partial<Parameters<typeof objectMatchesRequirement>[1]> = {}) => ({
      deal_type: 'sale' as const, kind: 'flat', address: 'Асанбай 1', zone: 'Асанбай',
      rooms: 2, area: 60, price: 55000, currency: 'USD', ...over,
    });

    check('совпадение: та сделка, бюджет, комнаты и район',
      objectMatchesRequirement(needReq, trkObj(), 87) === true);
    check('другая сделка не совпадает',
      objectMatchesRequirement(needReq, trkObj({ deal_type: 'rent' }), 87) === false);
    check('дороже бюджета не совпадает',
      objectMatchesRequirement(needReq, trkObj({ price: 80000 }), 87) === false);
    check('чужая комнатность не совпадает',
      objectMatchesRequirement(needReq, trkObj({ rooms: 3 }), 87) === false);
    check('незаполненная комнатность толкуется против совпадения',
      objectMatchesRequirement(needReq, trkObj({ rooms: null }), 87) === false);
    check('другой район не совпадает',
      objectMatchesRequirement(needReq, trkObj({ zone: 'Джал', address: 'Джал 5' }), 87) === false);
    // Цена в сомах приводится к долларам: 5 000 000 / 87 ≈ 57 471 < 60 000.
    check('цена в сомах сводится к бюджету в долларах',
      objectMatchesRequirement(needReq, trkObj({ currency: 'KGS', price: 5_000_000 }), 87) === true);

    // --- Заявка обязана сужать круг ---------------------------------------
    //
    // 7 декабря два опубликованных объекта завели 375 задач на четверых
    // агентов: отслеживаемых заявок было 941, и у 178 не стояло ни одного
    // условия. Пустая заявка проходила разбор без единого промаха —
    // промахнуться не обо что — и совпадала со всем каталогом.
    const emptyReq: MatchReq = {
      deal_type: 'sale', budgetMin: null, budgetMax: null, budgetCurrency: 'USD',
      zones: [], rooms: [], kinds: [], areaMin: null, areaMax: null,
    };
    check('пустая заявка ничего не сужает', requirementNarrows(emptyReq) === false);
    check('и потому не совпадает ни с чем',
      objectMatchesRequirement(emptyReq, trkObj(), 87) === false);

    // Тип жилья — не сужение: «квартира в аренду» это раздел каталога, а
    // не запрос клиента. Под него подходит всё, что в разделе лежит.
    const kindOnly: MatchReq = { ...emptyReq, kinds: ['flat'] };
    check('один только тип жилья не сужает', requirementNarrows(kindOnly) === false);
    check('заявка с одним типом задач не заводит',
      objectMatchesRequirement(kindOnly, trkObj(), 87) === false);

    // А любой сужающий признак — сужает, даже один.
    for (const [name, over] of [
      ['бюджет', { budgetMax: 60000 }],
      ['район', { zones: ['Асанбай'] }],
      ['комнаты', { rooms: [2] }],
      ['площадь', { areaMin: 50 }],
    ] as [string, Partial<MatchReq>][]) {
      check(`${name} сужает круг`,
        requirementNarrows({ ...emptyReq, ...over }) === true);
    }
    check('без курса сомовая цена против бюджета не проверяется и не совпадает',
      objectMatchesRequirement(needReq, trkObj({ currency: 'KGS', price: 5_000_000 }), null) === false);

    // --- трек-прогон по настоящей базе ---

    await loginAs(db, anna);
    const client = await createContact({ name: 'Клиент Отслеж', phone: '0555 77 00 11' });
    // Срок набран в Бишкеке: «15:00» — это 09:00 UTC, а не 15:00.
    {
      const obj = await db.prepare('select id from objects limit 1').first<{ id: string }>();
      const due = await createActivity({ kind: 'task', entity_type: 'object', entity_id: obj!.id,
        body: 'проверка пояса', due_at: '2027-02-01T15:00' });
      check('срок из поля хранится по Бишкеку', due.due_at === '2027-02-01T09:00:00.000Z', String(due.due_at));
      await db.prepare("update activities set due_at = '2027-01-11T18:00' where id = ?").bind(due.id).run();
      for (let i = 0; i < 2; i += 1) for (const sql of statementsOf(dueBishkekSql)) await db.prepare(sql).run();
      const old = await db.prepare('select due_at from activities where id = ?').bind(due.id).first<{ due_at: string }>();
      check('старый срок без пояса поправлен один раз', old?.due_at === '2027-01-11T12:00:00.000Z', String(old?.due_at));
      await db.prepare('delete from activities where id = ?').bind(due.id).run();
    }

    const trackedReq = await createRequirement({
      deal_type: 'sale', contact_id: client.id,
      budget_max_minor: 60000_00, zones: ['Асанбай'], rooms: [2],
    });

    // Включаем отслеживание и ставим отметку «посмотрено» в прошлое, чтобы
    // управлять тем, что считается новым.
    const mark = new Date(Date.now() - 3600_000).toISOString();
    await db.prepare(
      `update requirements set tracked = 1, tracked_checked_at = ? where id = ?`,
    ).bind(mark, trackedReq.id).run();

    await db.prepare(
      `insert or replace into fx_rates (code, som_per_unit, as_of, fetched_at)
       values ('USD', 87.0, ?, ?)`,
    ).bind(iso(), iso()).run();

    const seedPub = async (id: string, rooms: number | null, priceMinor: number,
      zone: string, publishedAt: string) => {
      await db.prepare(
        `insert into objects (id, kind, deal_type, address, city, zone, rooms, price_minor,
            currency, photos, search_text, publication_state, published_at, actual_at,
            created_by_agent_id, created_at, updated_at)
         values (?, 'flat', 'sale', ?, 'Бишкек', ?, ?, ?, 'USD', '[]', ?, 'published', ?, ?, ?, ?, ?)`,
      ).bind(id, `${zone} ${id}`, zone, rooms, priceMinor, zone.toLowerCase(),
        publishedAt, iso(), boris, iso(), iso()).run();
    };

    const pubAfter = iso();
    const pubBefore = new Date(Date.now() - 7200_000).toISOString();
    await seedPub('trk-match', 2, 55000_00, 'Асанбай', pubAfter);     // новый и подходит
    await seedPub('trk-old', 2, 55000_00, 'Асанбай', pubBefore);      // подходит, но старый
    await seedPub('trk-rooms', 3, 55000_00, 'Асанбай', pubAfter);     // новый, но трёшка
    await seedPub('trk-zone', 2, 55000_00, 'Джал', pubAfter);         // новый, но другой район

    const report1 = await trackRequirements();
    check('трек заводит задачу по новому подходящему объекту',
      report1.tasks === 1, JSON.stringify(report1));

    const trkTask = await db.prepare(
      `select a.id, a.kind, a.entity_type, a.entity_id, a.body, a.due_at, a.agent_id
         from activities a join track_finds f on f.activity_id = a.id
        where f.requirement_id = ?`,
    ).bind(trackedReq.id).first<{ id: string; kind: string; entity_type: string;
      entity_id: string; body: string; due_at: string | null; agent_id: string }>();
    check('задача — агенту заявки, со сроком, и называет район и цену, а не адрес',
      trkTask?.kind === 'task' && trkTask?.due_at !== null && trkTask?.agent_id === anna
      && trkTask.entity_id === 'trk-match'
      && trkTask.body.startsWith('1 новый объект по вашим заявкам')
      && trkTask.body.includes('Асанбай') && !trkTask.body.includes('trk-match'),
      JSON.stringify(trkTask));

    // Старый, трёшка и чужой район в находки не попали.
    const trkFinds = async () => (await db.prepare(
      'select object_id from track_finds where requirement_id = ? order by object_id',
    ).bind(trackedReq.id).all<{ object_id: string }>()).results.map((r) => r.object_id).join();
    check('старые и неподходящие объекты в находки не идут',
      await trkFinds() === 'trk-match', await trkFinds());

    // Второй прогон — ничего нового: отметка «посмотрено» уехала вперёд,
    // а published_at подходящего объекта её уже не превышает.
    const report2 = await trackRequirements();
    check('повторный прогон не повторяет задачу по тому же объекту',
      report2.tasks === 0, JSON.stringify(report2));

    // Заявка без единого условия не заводит задач, даже когда объект
    // новый и опубликован. Это тот самый прогон 7 декабря: 178 пустых
    // заявок совпали со всем каталогом разом.
    await db.prepare(
      `update requirements
          set tracked = 1, tracked_checked_at = ?, zones = '[]', rooms = '[]',
              kinds = '[]', budget_min_minor = null, budget_max_minor = null,
              area_min = null, area_max = null
        where id = ?`,
    ).bind(new Date(Date.now() - 3600_000).toISOString(), trackedReq.id).run();

    const beforeEmpty = await trkFinds();
    await seedPub('trk-empty', 2, 55000_00, 'Асанбай', iso());
    const reportEmpty = await trackRequirements();
    const afterEmpty = await trkFinds();
    check('заявка без условий задач не заводит',
      reportEmpty.tasks === 0 && afterEmpty === beforeEmpty,
      `${JSON.stringify(reportEmpty)}, было ${beforeEmpty}, стало ${afterEmpty}`);

    // Район и комнаты есть, бюджета нет — робот ждёт. Бюджет вписали —
    // следующий новый объект приходит, а пропущенный не догоняет.
    await db.prepare(
      `update requirements set tracked_checked_at = ?, zones = '["Асанбай"]', rooms = '[2]' where id = ?`,
    ).bind(new Date(Date.now() - 3600_000).toISOString(), trackedReq.id).run();
    check('заявка без бюджета задач не заводит',
      (await trackRequirements()).tasks === 0 && await trkFinds() === beforeEmpty, await trkFinds());
    await db.prepare(`update requirements set budget_max_minor = 6000000, tracked_checked_at = ? where id = ?`)
      .bind(new Date(Date.now() - 1000).toISOString(), trackedReq.id).run();
    await seedPub('trk-budget', 2, 55000_00, 'Асанбай', iso());
    const withBudget = await trackRequirements();
    check('бюджет вписали — робот заявку берёт',
      withBudget.tasks === 1 && (await trkFinds()).includes('trk-budget'), JSON.stringify(withBudget));
    await db.prepare(`delete from activities where id in
      (select activity_id from track_finds where object_id = 'trk-budget')`).run();

    // Ради чего переделано: два объекта на две заявки — одна задача, а не
    // четыре. Так у агента набиралось под триста задач за прогон.
    {
      const second = await createRequirement({
        deal_type: 'sale', contact_id: client.id, budget_max_minor: 70000_00, zones: ['Асанбай'],
      });
      const back = new Date(Date.now() - 1800_000).toISOString();
      await db.prepare(`update requirements set tracked = 1, tracked_checked_at = ?,
          zones = '["Асанбай"]', rooms = '[2]', budget_max_minor = 6000000 where id = ?`)
        .bind(back, trackedReq.id).run();
      await db.prepare('update requirements set tracked = 1, tracked_checked_at = ? where id = ?')
        .bind(back, second.id).run();
      // Всё, что вышло раньше, — уже не новость.
      await db.prepare("update objects set published_at = ? where id like 'trk-%'").bind(pubBefore).run();
      await seedPub('trk-two-a', 2, 55000_00, 'Асанбай', iso());
      await seedPub('trk-two-b', 2, 65000_00, 'Асанбай', iso());

      const many = await trackRequirements();
      check('два объекта и две заявки — одна задача агенту',
        many.tasks === 1 && many.finds === 3, JSON.stringify(many));
      const mineNow = (await myActivities('due', 1, 500)).rows.filter((r) => (r.finds?.length ?? 0) > 1);
      check('в списке задач она одна, с обоими объектами и клиентами',
        mineNow.length === 1 && mineNow[0].entity_title === MANY_FINDS
        && mineNow[0].finds!.map((f) => `${f.object_id}:${f.total}:${f.clients.length}`).join()
          === 'trk-two-a:2:2,trk-two-b:1:1'
        && mineNow[0].finds![0].clients[0].name === 'Клиент Отслеж',
        JSON.stringify(mineNow.map((r) => [r.entity_title, r.finds])));
      check('первым — объект, который подошёл большему числу клиентов',
        mineNow[0]?.entity_id === 'trk-two-a' && /2 новых объекта/.test(mineNow[0]?.body ?? '')
        && /подходит 2 клиентам/.test(mineNow[0]?.body ?? ''), mineNow[0]?.body ?? '');
      check('повтор прогона второй задачи не заводит', (await trackRequirements()).tasks === 0);

      // Перевод старых задач робота в записи: тем же текстом, что в схеме.
      const oldId = crypto.randomUUID();
      await db.prepare(`insert into activities (id, kind, entity_type, entity_id, agent_id, body, due_at, done, is_shared, created_at, updated_at)
        values (?, 'task', 'requirement', ?, ?, 'Новый объект по заявке: Чүй 1, 5 USD. Нашло отслеживание — посмотрите, подходит ли клиенту.', ?, 0, 0, ?, ?)`)
        .bind(oldId, second.id, anna, back, back, back).run();
      const human = await createActivity({ kind: 'task', entity_type: 'requirement', entity_id: second.id,
        body: 'Новый объект по заявке: позвонить', due_at: new Date(Date.now() + 864e5).toISOString() });
      for (const sql of statementsOf(trackFindsSql)) await db.prepare(sql).run();
      const olds = await db.prepare('select kind, due_at, done, body, updated_at from activities where id = ?')
        .bind(oldId).first<{ kind: string; due_at: string | null; done: number; body: string; updated_at: string }>();
      check('старая задача робота стала записью и работой агента не считается',
        olds?.kind === 'note' && olds.due_at === null && olds.done === 0
        && olds.body.endsWith('Задача закрыта автоматически.') && olds.updated_at === back,
        JSON.stringify(olds));
      check('задача, поставленная человеком, осталась задачей',
        (await db.prepare('select kind from activities where id = ?').bind(human.id).first<{ kind: string }>())?.kind === 'task');
      await db.prepare('delete from activities where id in (?, ?)').bind(oldId, human.id).run();
      await db.prepare('update requirements set tracked = 0 where id = ?').bind(second.id).run();
    }

    // Выключенное отслеживание трек не трогает.
    await db.prepare(`update requirements set tracked = 0 where id = ?`).bind(trackedReq.id).run();
    await seedPub('trk-after-off', 2, 55000_00, 'Асанбай', iso());
    const report3 = await trackRequirements();
    check('выключенную заявку трек не отслеживает',
      report3.requirements === 0 || report3.tasks === 0,
      JSON.stringify(report3));

    // Переключатель отслеживания и его право.
    await loginAs(db, anna);
    const toggled = await setRequirementTracked(trackedReq.id, true);
    check('включение отслеживания ставит отметку «посмотрено»',
      toggled.tracked === 1 && toggled.tracked_checked_at !== null,
      JSON.stringify({ t: toggled.tracked, at: toggled.tracked_checked_at }));

    await loginAs(db, boris);
    await throws('чужую заявку отслеживать нельзя',
      () => setRequirementTracked(trackedReq.id, false), Forbidden);
    await loginAs(db, anna);

    // -----------------------------------------------------------------
    // Звонки из МоиЗвонки: разбор, идемпотентность, связи
    // -----------------------------------------------------------------
    //
    // Главное, что здесь проверяется, — что звонок нельзя записать дважды
    // и что он находится по номеру контакта, даже если пришёл РАНЬШЕ, чем
    // контакт завели. На этих двух свойствах держится вся привязка: первое
    // разрешает вебхуку и добору не знать друг о друге, второе избавляет
    // от пересчёта связей руками.

    // Разбор сырого звонка. Направление у сервиса — число.
    const rawCall = (over: Record<string, unknown> = {}) => ({
      db_call_id: 'mz-1', direction: 1, client_number: '0709 87 65 43',
      start_time: 1_764_500_000, duration: 95, answered: 1, ...over,
    });

    // Настройки терпят то, что человек копирует из кабинета: там «Ваш
    // адрес API» — голый домен, а ключи приезжают с хвостовым пробелом.
    {
      const env = process.env as Record<string, string | undefined>;
      const was = { u: env.MOIZVONKI_API_URL, n: env.MOIZVONKI_USER, k: env.MOIZVONKI_API_KEY };
      const read = (url: string, user = ' кто@то.kg ', key = ' ключ\n') => {
        env.MOIZVONKI_API_URL = url; env.MOIZVONKI_USER = user; env.MOIZVONKI_API_KEY = key;
        const got = moizvonkiConfig();
        return 'config' in got ? got.config : null;
      };

      check('голый домен достраивается до полного адреса',
        read('liberterra.moizvonki.ru')?.apiUrl === 'https://liberterra.moizvonki.ru/api/v1',
        String(read('liberterra.moizvonki.ru')?.apiUrl));
      check('адрес без пути получает /api/v1',
        read('https://liberterra.moizvonki.ru')?.apiUrl === 'https://liberterra.moizvonki.ru/api/v1');
      check('полный адрес не трогается',
        read('https://liberterra.moizvonki.ru/api/v1')?.apiUrl === 'https://liberterra.moizvonki.ru/api/v1');
      check('хвостовая косая черта не плодит второй /api/v1',
        read('https://liberterra.moizvonki.ru/api/v1/')?.apiUrl === 'https://liberterra.moizvonki.ru/api/v1');
      check('пробелы и переносы по краям срезаются',
        read(' liberterra.moizvonki.ru ')?.userName === 'кто@то.kg'
        && read(' liberterra.moizvonki.ru ')?.apiKey === 'ключ');
      // Вид настроек для журнала: по нему видно обрезку и лишний знак,
      // но воспользоваться ключом по нему нельзя.
      {
        const shape = configShape({
          apiUrl: 'https://liberterra.moizvonki.ru/api/v1',
          userName: 'liberterra@ololo.kg',
          apiKey: 'abcdef0123456789',
        });
        check('ключ в журнал не попадает, только длина и состав',
          !JSON.stringify(shape).includes('abcdef0123456789')
          && shape.ключ_длина === 16 && shape.ключ_состав === 'буквы и цифры',
          JSON.stringify(shape));
        check('почта закрыта серединой, домен виден',
          shape.почта === 'li…a@ololo.kg', String(shape.почта));
        check('посторонний знак в ключе назван',
          configShape({ apiUrl: 'x', userName: 'a@b.kg', apiKey: 'ключ "с кавычкой"' })
            .ключ_состав !== 'буквы и цифры');
        check('значение без собачки опознаётся как не почта',
          String(configShape({ apiUrl: 'x', userName: 'liberterra', apiKey: 'k' }).почта)
            .includes('это не почта'));
      }

      check('пустое значение остаётся «не задано», а не пробелом',
        (() => { env.MOIZVONKI_API_URL = '   '; const r = moizvonkiConfig();
                 return 'error' in r && r.error.includes('MOIZVONKI_API_URL'); })());

      env.MOIZVONKI_API_URL = was.u; env.MOIZVONKI_USER = was.n; env.MOIZVONKI_API_KEY = was.k;
    }

    check('разбор: 1 — входящий, 2 — исходящий',
      toCall(rawCall({ direction: 0 }))?.direction === 'in'
      && toCall(rawCall())?.direction === 'out');

    // Неизвестное направление НЕ подменяется входящим: «не знаю» и
    // «входящий» — разные утверждения.
    check('разбор: неизвестное направление остаётся неизвестным',
      toCall(rawCall({ direction: 2 }))?.direction === 'unknown'
      && toCall(rawCall({ direction: undefined }))?.direction === 'unknown');

    // Присланное значение сохраняется как есть — иначе непонятное
    // направление остаётся непонятным навсегда: по 'unknown' не узнать,
    // что прислал сервис.
    check('разбор: сырое направление сохраняется',
      toCall(rawCall({ direction: 7 }))?.directionRaw === '7'
      && toCall(rawCall({ direction: undefined }))?.directionRaw === null
      && toCall(rawCall())?.directionRaw === '1');

    check('разбор: unix-секунды становятся ISO',
      toCall(rawCall())?.startedAt === new Date(1_764_500_000 * 1000).toISOString());

    // Три поля обязательны: без них звонок нельзя ни записать
    // идемпотентно, ни поставить в ленту, ни с кем связать.
    check('разбор: без идентификатора, времени или номера — отказ',
      toCall(rawCall({ db_call_id: null })) === null
      && toCall(rawCall({ start_time: 0 })) === null
      && toCall(rawCall({ client_number: '  ' })) === null);

    // Чужой JSON вправе прислать номер числом, и .trim() на нём падает.
    check('разбор: номер числом не роняет разбор',
      toCall(rawCall({ client_number: 709876543 }))?.clientPhone === '709876543');

    check('разбор: мусор вместо объекта — отказ, а не падение',
      toCall(null) === null && toCall('строка') === null && toCall([]) === null);

    // Время ответа — то же утверждение, что и признак ответа. Второе
    // страхует первое, когда поле не пришло.
    check('разбор: время ответа означает «ответили»',
      toCall(rawCall({ answered: undefined, answer_time: 1_764_500_010 }))?.answered === true
      && toCall(rawCall({ answered: 0, answer_time: 0 }))?.answered === false);

    // --- Идемпотентность -------------------------------------------------
    const callOf = (over: Record<string, unknown> = {}) => toCall(rawCall(over))!;

    const mzFirst = await saveCalls([callOf()]);
    check('звонок записался', mzFirst.received === 1 && mzFirst.created === 1);

    // Тот же внешний идентификатор — вебхук и добор принесли один звонок.
    const mzAgain = await saveCalls([callOf()]);
    check('повторная запись того же звонка не создаёт второй',
      mzAgain.created === 0, JSON.stringify(mzAgain));

    const howMany = await db.prepare(
      `select count(*) as n from calls where external_id = 'mz-1'`,
    ).first<{ n: number }>();
    check('в базе он один', howMany?.n === 1, String(howMany?.n));

    // Ссылка на запись разговора появляется ПОЗЖЕ звонка — добор обязан
    // её дописать, а не оставить прежнюю пустоту.
    await saveCalls([callOf({ recording: 'https://liberterra.moizvonki.ru/rec/1.mp3' })]);
    const withRec = await db.prepare(
      `select recording_url, duration from calls where external_id = 'mz-1'`,
    ).first<{ recording_url: string | null; duration: number | null }>();
    check('добор дописывает ссылку на запись разговора',
      withRec?.recording_url === 'https://liberterra.moizvonki.ru/rec/1.mp3',
      JSON.stringify(withRec));

    // И не стирает уже известное, когда поле не пришло.
    await saveCalls([callOf({ recording: undefined, duration: undefined })]);
    const mzKept = await db.prepare(
      `select recording_url, duration from calls where external_id = 'mz-1'`,
    ).first<{ recording_url: string | null; duration: number | null }>();
    check('пустое поле не стирает уже записанное',
      mzKept?.recording_url !== null && mzKept?.duration === 95, JSON.stringify(mzKept));

    // --- Связь с контактом, в том числе задним числом --------------------
    //
    // Звонок уже записан, контакта с этим номером ещё нет. Заводим его
    // ПОСЛЕ звонка — история обязана найтись, иначе связи пришлось бы
    // пересчитывать руками.
    await loginAs(db, anna);
    const mzCaller = await createContact({ name: 'Позвонивший', phone: '0709 87 65 43' });

    const mzFound = await contactCalls(mzCaller.id);
    check('звонок, пришедший до создания контакта, находится по его номеру',
      mzFound.length === 1 && mzFound[0].client_phone === '0709 87 65 43',
      JSON.stringify(mzFound.map((r) => r.client_phone)));

    // Номер того же человека в другой записи — та же нормализация.
    await saveCalls([callOf({ db_call_id: 'mz-2', client_number: '+996 709 876543' })]);
    const bothForms = await contactCalls(mzCaller.id);
    check('номер в другой записи считается тем же номером',
      bothForms.length === 2, String(bothForms.length));

    // Чужой номер в историю контакта не попадает.
    await saveCalls([callOf({ db_call_id: 'mz-3', client_number: '0709 00 00 11' })]);
    const stillTwo = await contactCalls(mzCaller.id);
    check('чужой номер в историю контакта не попадает',
      stillTwo.length === 2, String(stillTwo.length));

    // --- Сколько разговоров показывает карточка --------------------------
    //
    // Предел был пятьдесят — число из тех времён, когда звонков в базе
    // было полторы сотни за неделю. После переноса истории их шестьдесят
    // четыре тысячи, и карточка собственника со ста восемьюдесятью тремя
    // разговорами показывала пятьдесят, подписывая их «Звонки (50)». Это
    // не сокращение, а неверное число: агент решал, что видит всё.
    check('карточка показывает триста разговоров, а не полсотни',
      CALLS_SHOWN === 300, String(CALLS_SHOWN));
    check('предел всё же есть и слушается',
      (await contactCalls(mzCaller.id, 1)).length === 1);

    // --- НОВЫЕ ЗВОНКИ: колонка разбора ----------------------------------
    //
    // Звонок с номера, которого нет ни у одного контакта, попадал в базу
    // и пропадал из виду. Проверяем ровно три вещи, на которых держится
    // колонка: чужой номер в неё попадает, свой — нет, и разобранный
    // уходит насовсем.
    {
      const fresh = await newCalls();
      const mine = fresh.find((r) => r.phone_normalized === '709000011');
      check('звонок с незнакомого номера ждёт разбора', mine !== undefined);
      check('в колонке стоит сам номер, а не пустая строка',
        Boolean(mine?.phone), mine?.phone);

      // Номер контакта в колонке не нужен: его звонки видны на карточке.
      const known = fresh.some((r) => r.phone_normalized === normalizePhone('0700 11 22 33'));
      check('номер заведённого контакта в колонку не попадает', known === false);

      // Два звонка с одного номера — одна карточка: разбирают человека,
      // а не каждый его набор отдельно.
      await saveCalls([callOf({ db_call_id: 'mz-4', client_number: '0709 00 00 11' })]);
      const grouped = await newCalls();
      const same = grouped.filter((r) => r.phone_normalized === '709000011');
      check('повторный звонок не заводит вторую карточку', same.length === 1);
      check('сколько раз звонили — видно', (same[0]?.times ?? 0) >= 2, String(same[0]?.times));

      const was = await newCallsCount();
      await markCallsHandled('0709 00 00 11', 'не по делу');
      const now2 = await newCallsCount();
      check('разобранный номер уходит из колонки', now2 === was - 1, `${was} → ${now2}`);
      check('и не возвращается следующим запросом',
        (await newCalls()).every((r) => r.phone_normalized !== '709000011'));

      // ЗВОНОК ВИДИТ ТОТ, КОМУ ЗВОНИЛИ.
      //
      // Общий пул работал бы, пока в нём не начнут растаскивать: клиент
      // достался бы не тому, кто с ним говорил, а тому, кто быстрее
      // нажал. Проверка на то, что чужой звонок не виден и не
      // разбирается — вторая половина важнее первой: спрятать в списке
      // мало, если действие всё равно сработает по подставленному
      // номеру.
      const ownCall = 'mz-own';
      await saveCalls([callOf({ db_call_id: ownCall, client_number: '0770 55 44 33' })]);
      await db.prepare(`update calls set agent_id = ? where external_id = ?`)
        .bind(anna, ownCall).run();

      await loginAs(db, boris);
      check('чужой звонок в колонку не попадает',
        (await newCalls()).every((r) => r.phone_normalized !== '770554433'));
      check('и разобрать его нельзя даже по номеру',
        (await canHandleCall('0770 55 44 33')) === false);
      check('отметка по чужому номеру ничего не меняет',
        (await markCallsHandled('0770 55 44 33', 'не по делу')) === 0);

      await loginAs(db, anna);
      check('свой звонок на месте',
        (await newCalls()).some((r) => r.phone_normalized === '770554433'));

      // «НЕ ПО ДЕЛУ»: отложенный номер виден и возвращается — своему.
      await markCallsHandled('0770 55 44 33', 'не по делу');
      const put = (await asideCalls()).find((r) => r.phone_normalized === '770554433');
      check('отложенный номер виден в «Не по делу»', put !== undefined);
      check('видно, кто отложил', Boolean(put?.aside_by), String(put?.aside_by));
      check('счётчик отложенных сходится со списком',
        (await asideCallsCount()) === (await asideCalls()).length);

      await loginAs(db, boris);
      check('чужой отложенный номер не виден',
        (await asideCalls()).every((r) => r.phone_normalized !== '770554433'));
      check('и вернуть его нельзя', (await returnCalls('0770 55 44 33')) === 0);

      await loginAs(db, anna);
      check('свой возвращается', (await returnCalls('0770 55 44 33')) > 0);
      check('снова ждёт разбора',
        (await newCalls()).some((r) => r.phone_normalized === '770554433'));
      check('и из отложенных ушёл',
        (await asideCalls()).every((r) => r.phone_normalized !== '770554433'));

      // Возврат снимает только «не по делу»: заведённую заявку не трогает.
      await markCallsHandled('0770 55 44 33', 'спрос: купить');
      check('разобранный в заявку так не вернуть', (await returnCalls('0770 55 44 33')) === 0);
      await db.prepare(`update calls set handled_at = null, handled_by = null, handled_as = null
                         where external_id = ?`).bind(ownCall).run();

      // Позвонил снова — стоит в новых, а в отложенных его уже нет.
      await markCallsHandled('0770 55 44 33', 'не по делу');
      await saveCalls([callOf({ db_call_id: 'mz-again', client_number: '0770 55 44 33' })]);
      check('позвонил снова — из отложенных ушёл сам',
        (await asideCalls()).every((r) => r.phone_normalized !== '770554433'));
      await db.prepare(`delete from calls where external_id = 'mz-again'`).run();
      await db.prepare(`update calls set handled_at = null, handled_by = null, handled_as = null
                         where external_id = ?`).bind(ownCall).run();
    }

    // --- СЛАГ В АДРЕСЕ ОБЪЯВЛЕНИЯ --------------------------------------
    //
    // Слаг уходит в ссылку, то есть становится самой публичной строкой
    // на сайте. Поэтому первая проверка — не о красоте, а о том, что он
    // не выносит наружу точный адрес: это обошло бы инвариант 4 разом.
    {
      check('слаг говорит, что внутри',
        objectSlug({ deal_type: 'rent', kind: 'commercial', area: 25,
          place: 'Шабдан баатыра / Курманжан Датка' })
          === 'arenda-kommercheskaya-25-m2-shabdan-baatyra-kurmanzhan-datka',
        objectSlug({ deal_type: 'rent', kind: 'commercial', area: 25,
          place: 'Шабдан баатыра / Курманжан Датка' }));

      check('комнаты и метры попадают в адрес',
        objectSlug({ deal_type: 'sale', kind: 'flat', rooms: 2, area: 68, place: 'Южные ворота' })
          === 'prodazha-kvartira-2-komn-68-m2-yuzhnye-vorota');

      // Кыргызские буквы в адресах Бишкека встречаются постоянно.
      check('кыргызские буквы не ломают адрес',
        objectSlug({ deal_type: 'rent', kind: 'flat', place: 'Чүй / Көкө-Жар' })
          === 'arenda-kvartira-chui-koko-zhar',
        objectSlug({ deal_type: 'rent', kind: 'flat', place: 'Чүй / Көкө-Жар' }));

      check('пустое место не оставляет хвоста из дефисов',
        objectSlug({ deal_type: 'rent', kind: 'flat', place: null }) === 'arenda-kvartira');

      check('мусор вместо места даёт годный адрес, а не пустой',
        /^[a-z0-9-]+$/.test(objectSlug({ deal_type: 'sale', kind: 'land', place: '!!! ???' })));
    }

    // --- Связь с сотрудником по почте ------------------------------------
    await saveCalls([callOf({ db_call_id: 'mz-4', user_account: 'ANNA@example.kg' })]);
    const mzByAgent = await db.prepare(
      `select agent_id, user_account from calls where external_id = 'mz-4'`,
    ).first<{ agent_id: string | null; user_account: string | null }>();
    check('сотрудник находится по почте, регистр не мешает',
      mzByAgent?.agent_id === anna, JSON.stringify(mzByAgent));

    // Сотрудника с такой почтой в CRM нет — звонок всё равно записан, и
    // почта при нём осталась: «чей это звонок» должно иметь ответ.
    await saveCalls([callOf({ db_call_id: 'mz-5', user_account: 'никого@example.kg' })]);
    const mzNoAgent = await db.prepare(
      `select agent_id, user_account from calls where external_id = 'mz-5'`,
    ).first<{ agent_id: string | null; user_account: string | null }>();
    check('звонок незнакомого сотрудника не теряется, почта сохранена',
      mzNoAgent?.agent_id === null && mzNoAgent?.user_account === 'никого@example.kg',
      JSON.stringify(mzNoAgent));

    // --- Курсор добора ---------------------------------------------------
    const mzCursor = await lastCallAt();
    check('курсор добора выводится из самих звонков',
      mzCursor === new Date(1_764_500_000 * 1000).toISOString(), String(mzCursor));

    // Граница добора истории назад: самый ранний звонок, а не самый
    // поздний. Перепутать их значит либо топтаться на месте, либо
    // считать историю добранной, не начав.
    const mzOldest = await firstCallAt();
    check('граница истории — самый ранний звонок',
      mzOldest !== null && mzOldest <= (mzCursor ?? ''), String(mzOldest));

    // --- Запись разговора отдаётся только тому, кому открыт контакт ------
    //
    // Ссылка провайдера открывается без авторизации, то есть работает как
    // пароль. Поэтому в выдаче карточки её быть не должно вовсе, а читать
    // её можно только через те же ворота, что защищают телефон контакта.

    const mzShown = await contactCalls(mzCaller.id);
    check('ссылки провайдера в выдаче карточки нет',
      mzShown.every((r) => !('recording_url' in r)),
      JSON.stringify(Object.keys(mzShown[0] ?? {})));
    check('вместо неё — только признак наличия записи',
      mzShown.some((r) => r.has_recording === 1) && mzShown.some((r) => r.has_recording === 0),
      JSON.stringify(mzShown.map((r) => r.has_recording)));

    const mzWithRec = await db.prepare(
      `select id from calls where external_id = 'mz-1'`,
    ).first<{ id: string }>();
    const mzNoRec = await db.prepare(
      `select id from calls where external_id = 'mz-2'`,
    ).first<{ id: string }>();

    await loginAs(db, anna);
    check('кому открыт контакт — тому открыта и запись',
      (await callRecording(mzWithRec!.id)).url === 'https://liberterra.moizvonki.ru/rec/1.mp3');

    await throws('у звонка без записи записи нет, а не отказ в правах',
      () => callRecording(mzNoRec!.id), NotFound);
    await throws('несуществующий звонок — не найден',
      () => callRecording(crypto.randomUUID()), NotFound);

    // --- Отбор новых звонков ----------------------------------------------
    //
    // Два вопроса, которые агент задаёт каждый день: «кто мне звонил,
    // пока меня не было» и «кому я не дозвонился». Без отбора на них
    // отвечают глазами по двадцати карточкам.
    {
      const ncAll = await newCalls(100);
      const ncIn = await newCalls(100, { direction: 'in' });
      const ncOut = await newCalls(100, { direction: 'out' });
      check('отбор по направлению делит очередь, не теряя её',
        ncIn.length + ncOut.length <= ncAll.length
        && ncIn.every((r) => r.last_direction === 'in')
        && ncOut.every((r) => r.last_direction === 'out'),
        JSON.stringify({ all: ncAll.length, in: ncIn.length, out: ncOut.length }));

      // Агенты со счётчиками: выбор, ведущий в пустоту, в списке не
      // предлагается вовсе.
      const ncAgents = await newCallAgents();
      check('у каждого агента в фильтре есть звонки',
        ncAgents.every((a) => a.n > 0),
        JSON.stringify(ncAgents));

      if (ncAgents[0]) {
        const mine = await newCalls(100, { agentId: ncAgents[0].id });
        check('отбор по агенту оставляет только его звонки',
          mine.length > 0 && mine.every((r) => r.agent_id === ncAgents[0]!.id),
          JSON.stringify(mine.map((r) => r.agent_id)));
      }
    }

    // --- Подписи к снимкам -------------------------------------------------
    //
    // Подпись привязана к АДРЕСУ снимка, а не к его номеру: порядок
    // снимков меняют прямо на странице, и подпись по номеру оказалась бы
    // под чужой фотографией — соврала бы молча.
    {
      const pcA = 'https://cdn.example/a.jpg';
      const pcB = 'https://cdn.example/b.jpg';
      const pcObject = await createObject({
        kind: 'flat', deal_type: 'rent', address: 'Подписная 1',
        price_minor: 20_000_00, currency: 'KGS',
        photos: [pcA, pcB],
        photo_captions: { [pcA]: 'вид из окна на парк', [pcB]: '  ' },
      } as Parameters<typeof createObject>[0]);

      const pcCard = await objectCard(pcObject.id);
      check('подпись сохраняется под своим снимком',
        pcCard?.photo_captions[pcA] === 'вид из окна на парк',
        JSON.stringify(pcCard?.photo_captions));
      check('пустая подпись не хранится',
        pcCard !== null && !(pcB in pcCard.photo_captions),
        JSON.stringify(pcCard?.photo_captions));

      // Переставили снимки — подписи остались на своих фотографиях.
      await updateObject(pcObject.id, { photos: [pcB, pcA] });
      const pcMoved = await objectCard(pcObject.id);
      check('после перестановки подпись не съезжает',
        pcMoved?.photo_captions[pcA] === 'вид из окна на парк');

      // Удалили снимок — ушла и подпись: она больше ничего не подписывает.
      await updateObject(pcObject.id, {
        photos: [pcB], photo_captions: { [pcA]: 'вид из окна на парк' },
      });
      const pcGone = await objectCard(pcObject.id);
      check('подпись удалённого снимка не остаётся',
        pcGone !== null && !(pcA in pcGone.photo_captions),
        JSON.stringify(pcGone?.photo_captions));
    }

    // --- Состояние объекта одной фразой -----------------------------------
    //
    // Порядок частей не украшение: беда идёт первой. Снятый объект не
    // предлагают, каким бы ни был договор, а дочитывать до конца строки
    // ради «договора нет» никто не обязан.
    const slBase = {
      published: true, stateLabel: 'опубликован',
      publishedAt: '2026-12-01T00:00:00.000Z', actualAt: '2026-12-10T00:00:00.000Z',
      feedGaps: [] as string[], views: 0,
      mandate: { kind: 'exclusive' as const, confirmed: true, partner: '15% · 950 USD' },
    };
    const slNow = Date.parse('2026-12-12T00:00:00.000Z');

    check('без договора это сказано первым',
      statusParts({ ...slBase, mandate: null }, slNow)[0]?.text.includes('договора нет'));
    check('свежее подтверждение — сроком, а не датой',
      statusParts(slBase, slNow).some((p) => p.text === 'подтверждён 2 дня назад'));
    check('просроченное подтверждение помечено',
      statusParts({ ...slBase, actualAt: '2026-11-28T00:00:00.000Z' }, slNow)
        .some((p) => p.tone === 'warn' && p.text.includes('не подтверждали 14')));
    check('доля партнёра в строке есть',
      statusParts(slBase, slNow).some((p) => p.text === 'партнёру 15% · 950 USD'));
    // Об исправном молчим: «уйдёт на площадки» — обычный порядок вещей,
    // и строка состояния не отчёт, а ответ на вопрос «что не так».
    check('исправная выгрузка в строку не попадает',
      !statusParts(slBase, slNow).some((p) => p.text.includes('площадк')));
    check('а сломанная попадает',
      statusParts({ ...slBase, feedGaps: ['площадь', 'фото'] }, slNow)
        .some((p) => p.tone === 'warn' && p.text.includes('не хватает площадь, фото')));

    // --- Давно не подтверждали --------------------------------------------
    //
    // Подтверждение актуальности — обещание покупателю. Объявление, к
    // которому неделю не притрагивались, обещает то, чего, может быть,
    // уже нет; найти такие должен сам список.
    {
      const stObject = await createObject({
        kind: 'flat', deal_type: 'rent', address: 'Старый Эдик 7',
        price_minor: 30_000_00, currency: 'KGS',
      } as Parameters<typeof createObject>[0]);
      await db.prepare(
        `update objects set publication_state = 'published',
                            published_at = datetime('now','-40 days'),
                            actual_at = datetime('now','-30 days')
          where id = ?`,
      ).bind(stObject.id).run();

      const stale = await objectList({ view: 'active', stale: true, perPage: 50 });
      const all = await objectList({ view: 'active', perPage: 50 });
      check('несвежее объявление попадает в срез',
        stale.rows.some((r) => r.id === stObject.id),
        JSON.stringify(stale.rows.map((r) => r.address)));
      check('срез уже полного списка', stale.total <= all.total);

      // Подтвердили — ушло из среза. Иначе напоминание не кончается, и
      // его перестают замечать.
      await db.prepare("update objects set actual_at = datetime('now') where id = ?")
        .bind(stObject.id).run();
      const after = await objectList({ view: 'active', stale: true, perPage: 50 });
      check('подтверждённое уходит из среза',
        !after.rows.some((r) => r.id === stObject.id));

      // Снятое объявление никому ничего не обещает — и в напоминание не
      // идёт, сколько бы его ни не трогали.
      await db.prepare(
        `update objects set publication_state = 'withdrawn',
                            actual_at = datetime('now','-90 days') where id = ?`,
      ).bind(stObject.id).run();
      const hidden = await objectList({ view: 'all', stale: true, perPage: 50 });
      check('снятое в напоминание не идёт',
        !hidden.rows.some((r) => r.id === stObject.id));
    }

    // --- Переключение список ↔ карта --------------------------------------
    //
    // Человек отбирает двушки до 60 тысяч в Асанбае и хочет увидеть, где
    // они стоят. Ссылка «Карта» в шапке ведёт на чистую карту и стирает
    // отбор — после неё поиск начинается заново.
    {
      const vf = parseCatalogFilters({
        deal: 'rent', kind: 'flat', rooms: '2', zone: 'Асанбай',
        to: '60000', sort: 'cheap', page: '3',
      });
      const toMap = viewHref('ru', vf, 'map');
      const back = viewHref('ru', vf, 'list');
      check('на карту уходит тот же отбор',
        toMap.startsWith('/ru/map?') && toMap.includes('kind=flat')
        && toMap.includes('rooms=2') && toMap.includes('to=60000'), toMap);
      check('страница и сортировка на карту не едут',
        !toMap.includes('page=') && !toMap.includes('sort='), toMap);
      check('обратно в список — тот же отбор, с начала',
        back.startsWith('/ru?') && back.includes('zone=')
        && !back.includes('page='), back);
    }

    // --- Каталог: счётчики видов и числа доверия ---------------------------
    //
    // Счётчик в фильтре — обещание. Если он считает с учётом выбранного
    // вида, у выбранного всегда его же число, а у остальных нули, и
    // переключиться становится некуда.
    {
      const kcAll = await catalogKindCounts({ deal: 'rent' });
      const kcOne = await catalogKindCounts({ deal: 'rent', kind: 'flat' });
      check('счётчик видов не зависит от выбранного вида',
        JSON.stringify(kcAll) === JSON.stringify(kcOne),
        JSON.stringify({ kcAll, kcOne }));

      // А прочие условия он обязан учитывать: иначе обещает объекты,
      // которых по этому запросу нет.
      const kcCheap = await catalogKindCounts({ deal: 'rent', priceMax: 1 });
      check('прочие условия счётчик учитывает',
        kcCheap.reduce((s, k) => s + k.n, 0) <= kcAll.reduce((s, k) => s + k.n, 0),
        JSON.stringify(kcCheap));

      // Полоса доверия молчит, пока хвастаться нечем. Шесть объектов,
      // из которых подтверждён один, доказывают не живость базы, а
      // обратное — и читается это быстрее любого заголовка.
      check('полоса молчит на малой базе',
        !trustWorthShowing({ total: 6, confirmed: 1 })
        && !trustWorthShowing({ total: 6, confirmed: 6 }));
      check('полоса молчит, когда подтверждают редко',
        !trustWorthShowing({ total: 40, confirmed: 20 }));
      check('полоса говорит, когда база живая',
        trustWorthShowing({ total: 40, confirmed: 28 }));
      check('без чисел полосы нет', !trustWorthShowing(null));

      const tr = await catalogTrust();
      check('числа доверия не больше опубликованного',
        tr.confirmed <= tr.total && tr.fresh <= tr.total && tr.agents <= tr.total,
        JSON.stringify(tr));
    }

    // --- Предложение цены собственнику ------------------------------------
    //
    // Согласие собственника до сих пор жило в телефоне агента: цену
    // меняли, а доказать, что её согласовывали, было нечем.
    {
      const ppOwner = await createContact({ kind: 'person', name: 'Хозяин Цены' });
      const ppObject = await createObject({
        kind: 'flat', deal_type: 'rent', address: 'Ахунбаева 1',
        price_minor: 50_000_00, currency: 'KGS', owner_contact_id: ppOwner.id,
      } as Parameters<typeof createObject>[0]);

      const proposal = await proposePrice(ppObject.id, 45_000_00, ['в аренде 40 дней']);
      check('предложение создаётся со снимком доводов и старой цены',
        proposal.status === 'pending' && proposal.was_price_minor === 50_000_00
        && proposal.price_minor === 45_000_00 && proposal.reasons[0] === 'в аренде 40 дней',
        JSON.stringify(proposal));

      // Пока ответа нет — цена прежняя. Иначе ссылка была бы
      // уведомлением о свершившемся, а не вопросом.
      const stillOld = await db.prepare('select price_minor from objects where id = ?')
        .bind(ppObject.id).first<{ price_minor: number }>();
      check('до ответа цена не меняется', stillOld?.price_minor === 50_000_00);

      // Второе предложение отменяет первое: собственник с двумя
      // ссылками согласится на ту, что откроет первой.
      const second = await proposePrice(ppObject.id, 47_000_00, []);
      const list = await proposalsOf(ppObject.id);
      check('открытое предложение одно',
        list.filter((x) => x.status === 'pending').length === 1
        && list.find((x) => x.id === proposal.id)?.status === 'cancelled',
        JSON.stringify(list.map((x) => x.status)));

      // Токен — единственный ключ: собственник не входит в систему.
      const byToken = await proposalByToken(second.token);
      check('предложение открывается по токену без входа',
        byToken?.id === second.id && byToken?.address === 'Ахунбаева 1');
      check('чужой токен не открывает ничего',
        (await proposalByToken('a'.repeat(40))) === null);

      const approved = await decideProposal(second.token, 'approved');

      // СОГЛАСИЕ НЕ ЗАКАНЧИВАЕТСЯ ЦЕНОЙ. Цена поменялась сама, без
      // участия агента: в карточке должен остаться след, откуда она
      // такая, и задача — позвонить тем, кому объект теперь по карману.
      const ppActs = await db.prepare(
        `select kind, body, due_at from activities
          where entity_type = 'object' and entity_id = ? order by kind`,
      ).bind(ppObject.id).all<{ kind: string; body: string; due_at: string | null }>();
      check('после согласия в карточке остаётся след',
        ppActs.results.some((a) => a.kind === 'note' && a.body.includes('47')),
        JSON.stringify(ppActs.results));
      check('и задача обзвонить тех, кому объект стал по карману',
        ppActs.results.some((a) => a.kind === 'task' && a.due_at !== null),
        JSON.stringify(ppActs.results.map((a) => a.kind)));
      const after = await db.prepare('select price_minor from objects where id = ?')
        .bind(ppObject.id).first<{ price_minor: number }>();
      check('согласие меняет цену в тот же миг',
        approved?.status === 'approved' && after?.price_minor === 47_000_00,
        JSON.stringify({ status: approved?.status, price: after?.price_minor }));

      // Второй переход по той же ссылке ничего не меняет: письмо могли
      // открыть дважды, а цену второй раз менять нельзя.
      const again = await decideProposal(second.token, 'declined');
      const unchanged = await db.prepare('select price_minor from objects where id = ?')
        .bind(ppObject.id).first<{ price_minor: number }>();
      check('повторный ответ не переигрывает решение',
        again?.status === 'approved' && unchanged?.price_minor === 47_000_00);
    }

    // --- Предложение по цене ----------------------------------------------
    //
    // Молодое объявление ничего о цене не говорит: советовать снижение
    // на третий день — значит советовать его всем подряд.
    const paBase = {
      dealType: 'sale' as const, priceMinor: 100_000_00, views: 0, showings: 0,
      fits: 0, fitsWithBudget: 0, tooDear: null, market: null,
    };
    check('по молодому объявлению судить рано',
      priceAdvice({ ...paBase, days: 10 }).verdict === 'early');

    // Цена в рынке — держим, даже когда объявление давно висит: причина
    // тогда не в цене, и снижение её не найдёт.
    check('цена в рынке — не повод снижать',
      priceAdvice({ ...paBase, days: 60, market: { awayPercent: 2, midMinor: 99_000_00, count: 12 } })
        .verdict === 'hold');

    const paCut = priceAdvice({
      ...paBase, days: 60,
      market: { awayPercent: 12, midMinor: 92_300_00, count: 12 },
    });
    check('выше рынка — предложение снизить до середины',
      paCut.verdict === 'cut' && paCut.priceMinor === 92_500_00,
      JSON.stringify(paCut));

    // Глубже предела не советуем: это уже не поправка цены, а другой
    // разговор, и вести его в карточке нечестно.
    const paDeep = priceAdvice({
      ...paBase, days: 60,
      market: { awayPercent: 60, midMinor: 40_000_00, count: 9 },
    });
    check('глубже предела не советуем',
      paDeep.verdict === 'cut' && paDeep.priceMinor === 85_000_00,
      JSON.stringify(paDeep));

    // Заявки, где сошлось всё кроме бюджета, — довод сильнее рынка:
    // это не предположение, а люди с деньгами.
    const paDemand = priceAdvice({
      ...paBase, days: 60, tooDear: { count: 3, topBudgetMinor: 95_000_00 },
    });
    check('дорог троим — предложение по их бюджету',
      paDemand.verdict === 'cut' && paDemand.priceMinor === 95_000_00
      && paDemand.reasons.some((r) => r.includes('попадёт ещё в 3')),
      JSON.stringify(paDemand));

    // Смотрят, но не приходят — предупреждение, что дело может быть не
    // в цене. Молчать об этом нельзя: снижение тут ничего не исправит.
    const paViews = priceAdvice({
      ...paBase, days: 60, views: 40,
      market: { awayPercent: 12, midMinor: 92_000_00, count: 12 },
    });
    check('много просмотров без показов — отдельная причина',
      paViews.reasons.some((r) => r.includes('фотографиях')));

    // --- Просмотры объявления ---------------------------------------------
    //
    // День — бишкекский: вечерние просмотры, главные за сутки, при счёте
    // по UTC попадали бы в завтра, и ряд «вчера против позавчера» врал бы
    // ровно там, где его читают.
    check('день просмотра — бишкекский, а не UTC',
      viewDay(new Date('2026-12-09T20:30:00.000Z')) === '2026-12-10'
      && viewDay(new Date('2026-12-09T17:30:00.000Z')) === '2026-12-09');

    const vObject = (await db.prepare('select id from objects limit 1')
      .first<{ id: string }>())!.id;
    await recordView(vObject, '2026-12-08');
    await recordView(vObject, '2026-12-08');
    await recordView(vObject, '2026-12-09');
    const vRows = await objectViews(vObject, 3650);
    check('просмотры складываются по дням, свежие впереди',
      vRows[0]?.day === '2026-12-09' && vRows[0]?.views === 1
      && vRows[1]?.day === '2026-12-08' && vRows[1]?.views === 2,
      JSON.stringify(vRows.slice(0, 3)));
    check('за срок считается сумма', viewsTotal(vRows) === 3);

    // --- Расшифровка -----------------------------------------------------
    //
    // В очередь берутся только те звонки, где есть что расшифровывать:
    // запись, ответ и ненулевой разговор. Гудки пропущенного звонка
    // стоят тех же денег, что и разговор, а слов в них нет.
    const mzQueue = await callsToTranscribe(50);
    // Мусор модели не идёт в расшифровку. Он опаснее пустоты: пустое
    // видно сразу, а связная выдумка притворяется разговором.
    check('титры с видео — не расшифровка',
      !speechLike('Субтитры делал DimaTorzok Субтитры делал DimaTorzok Субтитры делал DimaTorzok'));
    check('зацикленное слово — не расшифровка',
      !speechLike('алло алло алло алло алло алло алло алло алло алло алло да'));
    check('пустое и знаки препинания — не расшифровка',
      !speechLike('') && !speechLike('... !!'));
    check('настоящий разговор проходит',
      speechLike('Алло, здравствуйте. Я вам вчера писал по поводу вашего объекта,'
        + ' вы просили позвонить сегодня. Квартира ещё сдаётся?'));

    // Границы по дате больше нет: расшифровывается вся история, потому
    // что спорным оказывается как раз старый разговор. Очередь ограничена
    // только числом за прогон.
    check('очередь не берёт больше запрошенного',
      (await callsToTranscribe(1)).length <= 1);

    check('в очередь на расшифровку — только записанные разговоры',
      mzQueue.some((r) => r.id === mzWithRec!.id)
      && !mzQueue.some((r) => r.id === mzNoRec!.id),
      JSON.stringify(mzQueue.map((r) => r.id)));

    await saveTranscript(mzWithRec!.id, { text: 'Здравствуйте, по дому на Манаса.' });
    const mzAfter = await callsToTranscribe(50);
    check('расшифрованный звонок в очередь больше не попадает',
      !mzAfter.some((r) => r.id === mzWithRec!.id));
    check('расшифровка видна в карточке контакта',
      (await contactCalls(mzCaller.id))
        .find((r) => r.id === mzWithRec!.id)?.transcript === 'Здравствуйте, по дому на Манаса.');

    // Неудача запоминается причиной: иначе прогон брал бы одну и ту же
    // нескачиваемую запись каждые четверть часа до конца времён.
    await saveTranscript(mzWithRec!.id, { error: 'запись не скачалась: 404' });
    const mzFailed = await callsToTranscribe(50);
    check('после отказа звонок в очередь не возвращается',
      !mzFailed.some((r) => r.id === mzWithRec!.id));

    // Борис контакт Анны не видит — значит не слышит и разговор с ним.
    await loginAs(db, boris);
    await throws('чужой контакт — чужая запись',
      () => callRecording(mzWithRec!.id), Forbidden);

    // Звонок с номера, которого нет ни у одного контакта, в кабинете не
    // виден нигде. Свой разговор агент переслушать может, чужой — нет.
    await loginAs(db, anna);
    await saveCalls([callOf({
      db_call_id: 'mz-6', client_number: '0709 00 00 22',
      user_account: 'anna@example.kg', recording: 'https://liberterra.moizvonki.ru/rec/6.mp3',
    })]);
    const mzOrphan = await db.prepare(
      `select id from calls where external_id = 'mz-6'`,
    ).first<{ id: string }>();

    check('свой звонок без контакта переслушать можно',
      (await callRecording(mzOrphan!.id)).url === 'https://liberterra.moizvonki.ru/rec/6.mp3');

    await loginAs(db, boris);
    await throws('чужой звонок без контакта — отказ',
      () => callRecording(mzOrphan!.id), Forbidden);
    await loginAs(db, anna);

    // --- Подлинность вебхука ---------------------------------------------
    //
    // У МоиЗвонки нет ни подписи события, ни ключа в теле: единственное,
    // что отличает событие от чужого запроса, — секрет в адресе. Поэтому
    // отказ без него проверяется так же строго, как у бота.
    const callHook = (body: string, secret?: string) => moizvonkiWebhook(new Request(
      'https://liberterra.kg/api/moizvonki/webhook'
        + (secret === undefined ? '' : `?secret=${encodeURIComponent(secret)}`),
      { method: 'POST', headers: { 'content-type': 'application/json' }, body },
    ));

    const hookBody = JSON.stringify(rawCall({ db_call_id: 'mz-hook' }));

    delete (process.env as Record<string, string | undefined>).MOIZVONKI_WEBHOOK_SECRET;
    check('без секрета обработчик звонков отключён',
      (await callHook(hookBody)).status === 503);

    process.env.MOIZVONKI_WEBHOOK_SECRET = 'настоящий-секрет-звонков';

    check('без секрета в адресе — отказ',
      (await callHook(hookBody)).status === 401);
    check('с чужим секретом — отказ',
      (await callHook(hookBody, 'подделка')).status === 401);

    const afterDenied = await db.prepare(
      `select count(*) as n from calls where external_id = 'mz-hook'`,
    ).first<{ n: number }>();
    check('после отказов звонок не записан', afterDenied?.n === 0, String(afterDenied?.n));

    const mzAccepted = await callHook(hookBody, 'настоящий-секрет-звонков');
    check('с верным секретом звонок принят', mzAccepted.status === 200);
    const afterHook = await db.prepare(
      `select count(*) as n from calls where external_id = 'mz-hook'`,
    ).first<{ n: number }>();
    check('и записан', afterHook?.n === 1, String(afterHook?.n));

    // Повторная доставка того же события — не второй звонок.
    await callHook(hookBody, 'настоящий-секрет-звонков');
    const afterRetry = await db.prepare(
      `select count(*) as n from calls where external_id = 'mz-hook'`,
    ).first<{ n: number }>();
    check('повторная доставка события не плодит звонки',
      afterRetry?.n === 1, String(afterRetry?.n));

    // Событие без пригодного звонка — 200, иначе сервис повторял бы вечно.
    const mzEmpty = await callHook(JSON.stringify({ hello: 'world' }), 'настоящий-секрет-звонков');
    check('непонятое событие не вызывает бесконечный повтор', mzEmpty.status === 200);

    // --- Архив вне рабочего списка --------------------------------------
    // Рабочий список отвечает на «чем заниматься». Завершённый объект на
    // этот вопрос не отвечает и только удлиняет список.
    await loginAs(db, anna);
    const liveObj = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'ул. Живая, 1',
      city: 'Бишкек', price_minor: 50_000_00, currency: 'USD',
    });
    const doneObj = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'ул. Завершённая, 2',
      city: 'Бишкек', price_minor: 60_000_00, currency: 'USD',
    });
    const pausedObj = await createObject({
      kind: 'flat', deal_type: 'sale', address: 'ул. Отложенная, 3',
      city: 'Бишкек', price_minor: 70_000_00, currency: 'USD',
    });
    await withdrawObject(doneObj.id, 'closed_by_us');
    await withdrawObject(pausedObj.id, 'paused');

    const working = (await objectList({ view: 'active' })).rows.map((r) => r.id);
    check('завершённый объект ушёл из рабочего списка', !working.includes(doneObj.id));
    check('отложенный тоже: он в архиве', !working.includes(pausedObj.id));
    check('живой объект на месте', working.includes(liveObj.id));

    const closedList = (await objectList({ view: 'closed' })).rows.map((r) => r.id);
    check('завершённый — в завершённых', closedList.includes(doneObj.id));
    // ГЛАВНОЕ. Пауза лежит в том же состоянии «withdrawn», что и
    // завершение, и отличается только причиной. Попади она в завершённые —
    // раздел врал бы: по паузе работа продолжится.
    check('пауза в завершённые не попадает', !closedList.includes(pausedObj.id),
      'пауза показана как завершённая сделка');
    check('живой объект в завершённые не попадает', !closedList.includes(liveObj.id));

    // Состояние, выбранное руками, главнее среза: иначе фильтр «в архиве»
    // не показывал бы ничего.
    const archived = (await objectList({ state: 'withdrawn', view: 'all' })).rows.map((r) => r.id);
    check('фильтр «в архиве» показывает и паузу, и завершение',
      archived.includes(pausedObj.id) && archived.includes(doneObj.id));

    // --- Удаление объекта -------------------------------------------------
    await loginAs(db, boris);
    await throws('обычный агент объект не удаляет',
      () => deleteObject(liveObj.id), Forbidden);

    await loginAs(db, anna);
    await throws('несуществующий объект удалить нельзя',
      () => deleteObject('нет-такого'), NotFound);

    await deleteObject(pausedObj.id);
    check('удалённого объекта больше нет', (await getObject(pausedObj.id)) === null);
    const afterDelete = (await objectList({ state: 'withdrawn', view: 'all' })).rows.map((r) => r.id);
    check('и из списка он пропал', !afterDelete.includes(pausedObj.id));

    // --- Сравнение агентов ------------------------------------------------
    // Сводка показывает заработок всех разом. Слой доступа разрешает видеть
    // сделку только её сторонам, поэтому сводка обязана быть админской —
    // иначе она обходит это правило с чёрного хода.
    await loginAs(db, boris);
    await throws('обычный агент сводку по агентам не получает',
      () => agentMonths(6), Forbidden);
    await throws('«Команда сегодня» закрыта для агента', () => teamToday(), Forbidden);

    await loginAs(db, anna);
    const stats = await agentMonths(6);
    check('шесть месяцев, последний — текущий',
      stats.months.length === 6 && stats.months[5] === new Date().toISOString().slice(0, 7),
      stats.months.join(','));

    const curIdx = 5;
    const feeByAgent = new Map(stats.agents.map((a) => [a.id, a.fee[curIdx]]));
    check('обе стороны закрытой сделки получили свою долю',
      (feeByAgent.get(anna) ?? 0) > 0 && (feeByAgent.get(boris) ?? 0) > 0,
      `анна ${feeByAgent.get(anna)}, борис ${feeByAgent.get(boris)}`);

    // ГЛАВНОЕ. Агенту принадлежит ДОЛЯ, а не вся комиссия сделки. Припиши
    // каждой стороне полную сумму — деньги агентства удвоятся, и отчёт
    // станет врать ровно вдвое. Сверяем сумму розданного с тем, что
    // в сделках и лежит.
    const closedSum = await db.prepare(
      `select coalesce(sum(commission_total_minor), 0) as s from deals
        where status = 'closed' and strftime('%Y-%m', closed_at) = ?`,
    ).bind(stats.months[curIdx]).first<{ s: number }>();
    let handed = 0;
    stats.agents.forEach((a) => { handed += a.fee[curIdx]; });
    check('роздано ровно столько, сколько заработано — не вдвое',
      Math.round(handed) === Math.round((closedSum?.s ?? 0) / 100),
      `роздано ${Math.round(handed)}, в сделках ${Math.round((closedSum?.s ?? 0) / 100)}`);

    // Объекты считаются по заведшему, и у Анны они в этом наборе есть.
    const objByAgent = new Map(stats.agents.map((a) => [a.id, a.objects[curIdx]]));
    check('объекты разложены по тем, кто их завёл',
      (objByAgent.get(anna) ?? 0) > 0, `у Анны ${objByAgent.get(anna)}`);

    // --- Гонка недели ---------------------------------------------------
    {
      const runner = await seedAgent(db, 'Гонщикова');
      const rival = await seedAgent(db, 'Соперник');
      // Далёкая неделя: чужих звонков и закрытий прогона в ней нет.
      const wed = new Date('2031-03-05T12:00:00+06:00');
      const ring = (agent: string, digits: string, dir: string, ok: number, when: string) =>
        db.prepare(
          `insert into calls (id, external_id, direction, client_phone, client_phone_normalized,
                              agent_id, answered, started_at, created_at, updated_at)
           values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(crypto.randomUUID(), crypto.randomUUID(), dir, digits, digits, agent, ok,
          new Date(when).toISOString(), iso(), iso()).run();

      // Понедельник, минута после полуночи по Бишкеку — уже эта неделя.
      await ring(runner, '880000001', 'in', 1, '2031-03-03T00:01:00+06:00');
      await ring(runner, '880000001', 'in', 1, '2031-03-04T10:00:00+06:00');
      await ring(runner, '880000002', 'in', 0, '2031-03-04T10:00:00+06:00');
      await ring(runner, '880000003', 'out', 0, '2031-03-04T10:00:00+06:00');
      await ring(rival, '880000004', 'out', 1, '2031-03-04T10:00:00+06:00');
      // Воскресенье, минута до полуночи — ещё прошлая.
      await ring(rival, '880000005', 'in', 1, '2031-03-02T23:59:00+06:00');

      const need = await createRequirement({ client_name: 'Гоночный', deal_type: 'rent' });
      const close = (at: string | null) => db.prepare(
        "update requirements set agent_id = ?, status = ?, closed_at = ? where id = ?",
      ).bind(rival, at ? 'closed' : 'new', at && new Date(at).toISOString(), need.id).run();

      await loginAs(db, boris);
      const open = await weekRace(wed);
      const mine = open.now.find((a) => a.id === runner);
      check('повторный номер считается раз, непринятый не считается, исходящий — да',
        mine?.taken === 1 && mine.made === 1 && mine.points === 3, JSON.stringify(mine));
      check('границы недели — по Бишкеку',
        open.from === '2031-03-03' && open.to === '2031-03-09'
        && open.last.find((a) => a.id === rival)?.taken === 1, `${open.from} ${open.to}`);
      check('чемпион прошлой недели — кто набрал тогда',
        champions(open.last).map((a) => a.id).join() === rival);
      check('по плану вровень — впереди та, у кого больше очков',
        open.now[0].id === runner && open.now.find((a) => a.id === rival)?.place === 2
        && open.now.find((a) => a.id === rival)?.behind === 0);
      check('четыре звонка из ста — это старт, а не финиш',
        percent(progressOf({ shows: 0, deals: 0, out: 4 })) === 1);

      await close('2031-03-05T09:00:00+06:00');
      const after = await weekRace(wed);
      check('закрытая сделка выводит вперёд',
        after.now[0].id === rival && after.now[0].deals === 1 && after.now[0].points === 31,
        JSON.stringify(after.now[0]));
      // --- План недели ---
      const show = (when: string, done: number, kind = 'showing') => db.prepare(
        `insert into activities (id, kind, entity_type, entity_id, agent_id, body, due_at, done, done_at,
                                 created_at, updated_at)
         values (?, ?, 'requirement', ?, ?, 'гонка-план', ?, ?, ?, ?, ?)`,
      ).bind(crypto.randomUUID(), kind, need.id, rival, new Date(when).toISOString(), done,
        done ? new Date(when).toISOString() : null, iso(), iso()).run();
      await show('2031-03-04T12:00:00+06:00', 1);
      await show('2031-03-04T13:00:00+06:00', 1);
      await show('2031-03-04T14:00:00+06:00', 0);
      await show('2031-03-04T15:00:00+06:00', 1, 'task');
      await show('2031-03-02T12:00:00+06:00', 1);
      await ring(rival, '880000004', 'out', 0, '2031-03-04T11:00:00+06:00');
      const plan = await weekRace(wed);
      const his = plan.now.find((a) => a.id === rival);
      check('показ засчитан проведённым и в свою неделю, звонки — все, очки — за разные номера',
        his?.shows === 2 && his.out === 2 && his.made === 1
        && plan.last.find((a) => a.id === rival)?.shows === 1, JSON.stringify(his));
      check('не выполнил прошлую и эту — стоит значок',
        plan.failed.includes(rival), JSON.stringify(plan.failed));
      await db.prepare('update agents set created_at = ? where id = ?')
        .bind('2031-02-26T00:00:00.000Z', rival).run();
      check('за неполную неделю план не спрашивается', !(await weekRace(wed)).failed.includes(rival));
      await db.prepare("delete from activities where body = 'гонка-план'").run();
      check('денег в гонке нет', !/fee|share|minor|price/.test(JSON.stringify(after)));
      // Дашборд считает закрытое тем же правилом, что и гонка: без комиссии тоже.
      await loginAs(db, anna);
      const won = async (p: DashPeriod) => (await dashboard(null, p, wed)).won;
      const w = await won('week');
      check('на дашборде закрыто ровно столько, сколько в гонке, и видно, кем',
        w.n === after.now.reduce((n, r) => n + r.deals, 0) && w.n === 1 && w.before === 0
        && w.who.length === 1 && w.who[0].name === 'Соперник', JSON.stringify(w));
      await close('2031-03-04T23:59:00+06:00');
      const [today, yesterday] = [await won('today'), await won('yesterday')];
      check('«сегодня» и «вчера» — дни Бишкека, а не последние сутки',
        today.n === 0 && today.before === 1 && yesterday.n === 1 && yesterday.before === 0,
        JSON.stringify([today, yesterday]));
      await close(null);
      await db.prepare("delete from calls where client_phone_normalized like '88000000%'").run();

      // --- Дашборд: новые, воронка сейчас и забытые ---
      {
        const own = async (at = wed) => {
          await loginAs(db, rival);
          return dashboard(null, 'week', at);
        };
        await db.prepare(
          "update requirements set status = 'new', stage = null, created_at = ?, origin_at = null, agent_id = ? where id = ?",
        ).bind(new Date('2031-03-04T10:00:00+06:00').toISOString(), rival, need.id).run();
        const newOne = await own();
        check('агенту по умолчанию своё, новая заявка посчитана',
          newOne.mode === 'mine' && newOne.fresh.n === 1 && newOne.fresh.before === 0, JSON.stringify(newOne.fresh));
        check('в воронке она на первом этапе и не забыта',
          newOne.pipeline[0].n === 1 && newOne.pipeline.every((x) => x.quiet === 0), JSON.stringify(newOne.pipeline));

        const later = new Date('2031-05-20T12:00:00+06:00');
        await db.prepare("update requirements set stage = 'kp_sent' where id = ?").bind(need.id).run();
        const quiet = await own(later);
        check('два месяца тишины после КП — забыта, и это видно на этапе',
          quiet.hot.n === 1 && quiet.hot.quiet === 1
          && quiet.pipeline.find((x) => x.key === 'kp_sent')?.quiet === 1, JSON.stringify(quiet.pipeline));

        const at = new Date('2031-05-10T12:00:00+06:00').toISOString();
        const act = (id: string, kind: string, made: string, due: string | null) => db.prepare(
          `insert into activities (id, kind, entity_type, entity_id, agent_id, body, due_at, done, created_at, updated_at)
           values (?, ?, 'requirement', ?, ?, 'тишина', ?, 0, ?, ?)`,
        ).bind(id, kind, need.id, rival, due, made, made).run();
        const alive = async (name: string, undo: string) => {
          const d = await own(later);
          check(name, d.hot.n === 1 && d.hot.quiet === 0, JSON.stringify(d.hot));
          await db.prepare(undo).run();
        };
        const wipe = "delete from activities where body = 'тишина'";
        await act('quiet-1', 'note', at, null);
        await alive('свежая заметка — уже не забыта', wipe);
        await act('quiet-r', 'note', at, null);
        await db.prepare("update activities set body = 'Новый объект по заявке: Чуй' where id = 'quiet-r'").run();
        check('запись робота движением не считается', (await own(later)).hot.quiet === 1);
        await db.prepare("delete from activities where id = 'quiet-r'").run();
        const long = new Date('2031-03-05T12:00:00+06:00').toISOString();
        await act('quiet-2', 'task', long, new Date('2031-06-01T12:00:00+06:00').toISOString());
        await alive('поставлена задача на будущее — не забыта', wipe);
        await act('quiet-3', 'task', long, long);
        check('а давно просроченная задача заявку не спасает', (await own(later)).hot.quiet === 1);
        await db.prepare(wipe).run();

        const digits = (await db.prepare(
          `select p.phone_normalized as n from contact_phones p join requirements r on r.contact_id = p.contact_id
            where r.id = ? limit 1`,
        ).bind(need.id).first<{ n: string }>())?.n ?? null;
        const phone = digits ?? '880000099';
        if (!digits) {
          await db.prepare(
            `insert into contact_phones (id, contact_id, phone, phone_normalized, created_at)
             select 'quiet-p', contact_id, ?, ?, ? from requirements where id = ?`,
          ).bind(phone, phone, iso(), need.id).run();
        }
        await ring(rival, phone, 'in', 1, at);
        await alive('клиент звонил в этом месяце — не забыта',
          `delete from calls where client_phone_normalized = '${phone}' and started_at > '2031'`);
        await db.prepare(
          `insert into audit_log (entity_type, entity_id, action, actor_agent_id, diff, at)
           values ('requirements', ?, 'update', ?, '{"stage":"kp_sent"}', ?)`,
        ).bind(need.id, rival, at).run();
        await alive('перенесли по этапам — не забыта',
          `delete from audit_log where entity_id = '${need.id}' and at > '2031'`);
        await db.prepare(
          `insert into audit_log (entity_type, entity_id, action, actor_agent_id, diff, at)
           values ('requirements', ?, 'update', ?, '{"stage":{"to":"kp_sent"},"source":"перенос этапа из Битрикса"}', ?)`,
        ).bind(need.id, rival, at).run();
        check('массовый перенос этапов движением не считается', (await own(later)).hot.quiet === 1);

        // Отбор в списке меряет от сегодняшнего дня.
        await db.prepare('update requirements set created_at = ? where id = ?')
          .bind(new Date(Date.now() - 60 * 86_400_000).toISOString(), need.id).run();
        await db.prepare("delete from audit_log where entity_type = 'requirements' and entity_id = ?").bind(need.id).run();
        const has = async (q: string) => (await requirementList({ quiet: q, agentId: rival, perPage: 200 })).rows
          .some((r) => r.id === need.id);
        check('забытая находится отбором «Без движения», и после КП тоже', await has('1') && await has('hot'));
        await db.prepare("update requirements set stage = 'qualified' where id = ?").bind(need.id).run();
        check('до КП она забыта, но не из горячих', await has('1') && !(await has('hot')));
        await db.prepare("delete from contact_phones where id = 'quiet-p'").run();
        await loginAs(db, anna);
        check('администратору по умолчанию команда, «Мои» — по просьбе',
          (await dashboard()).mode === 'team' && (await dashboard('mine')).mode === 'mine');
      }

      const s = (id: string, deals: number, taken: number, made: number) =>
        ({ id, name: id, deals, taken, made, shows: 0, out: made });
      check('полное равенство — чемпионов двое, без очков — никого',
        champions(standings([s('а', 0, 1, 2), s('б', 0, 1, 2), s('в', 0, 0, 2)])).length === 2
        && champions(standings([s('а', 0, 0, 0)])).length === 0);
      const mixed = standings([s('звонарь', 0, 5, 9), s('сделка', 1, 0, 1), s('тихий', 0, 0, 0)]);
      check('сделка выводит вперёд, а огонь остаётся у того, кто больше звонит',
        mixed[0].id === 'сделка' && onFire(mixed) === 'звонарь'
        && onFire(standings([s('а', 1, 0, 0)])) === null);
      const full = { shows: PLAN.shows, deals: PLAN.deals, out: PLAN.out };
      check('план: показывает недобор, выполненный — пусто',
        planLeft(full).length === 0
        && JSON.stringify(planLeft({ ...full, out: 40 })) === '[{"what":"out","left":60}]');
      check('значок снимается сразу, как выполнен новый план, и не задним числом',
        planFailed({ ...full, deals: 0 }, { ...full, out: 1 }, '2026-12-28')
        && !planFailed({ ...full, deals: 0 }, full, '2026-12-28')
        && !planFailed(full, { ...full, out: 1 }, '2026-12-28')
        && !planFailed({ ...full, deals: 0 }, { ...full, out: 1 }, '2026-12-21'));
      check('горит с четверга по бишкекскому времени, в выходные сильнее',
        ['2026-12-30T23:59', '2026-12-31T00:01', '2027-01-01T12:00', '2027-01-02T00:01', '2027-01-03T23:59', '2027-01-04T00:01']
          .map((t) => planAlarm(new Date(`${t}:00+06:00`))).join() === ',soon,soon,last,last,');
      check('при равных очках выше тот, у кого сделка',
        standings([s('а', 0, 15, 0), s('б', 1, 0, 0)])[0].id === 'б');
      check('на финише только закрывший всё: перебор одного другого не заменяет',
        progressOf(full) === 1 && progressOf({ ...full, out: 900, shows: 0 }) < 0.67
        && percent(progressOf({ ...full, out: 99 })) === 99
        && percent(progressOf({ ...full, shows: 17 })) === 98);
      check('впереди тот, кто дальше по плану, а не у кого больше принятых',
        standings([s('принимает', 0, 40, 1), { ...s('показывает', 0, 0, 1), shows: 9 }])[0].id === 'показывает');
      check('недели до плана остаются по очкам: объявленный чемпион не меняется',
        champions(standings([s('принимал', 0, 40, 1), { ...s('звонил', 0, 0, 5), out: 60 }], false))
          .map((a) => a.id).join() === 'принимал');
    }

    // --- Компания клиента и откуда он пришёл -------------------------------
    {
      const hers = await seedAgent(db, 'Фирмина');
      const stranger = await seedAgent(db, 'Чужанин');
      await loginAs(db, hers);
      const c = await createContact({ name: 'Аймира Фирменная', phone: '+996 555 71 71 71' });
      await updateContact(c.id, { company: '  ОсОО «Ромашка» ', lead_source: 'LALAFO' });
      const row = async () => (await contactCard(c.id));
      check('компания и источник записаны, «LALAFO» стал кодом',
        (await row())?.company === 'ОсОО «Ромашка»' && (await row())?.lead_source === 'lalafo', JSON.stringify(await row()));
      const found = async (q: string, only = {}) =>
        (await contactList(q, null, 'desc', 1, null, 200, only)).rows.map((x) => x.id);
      check('клиент находится по компании, без учёта регистра', (await found('ромашка')).join() === c.id);
      await updateContact(c.id, { name: 'Аймира Новая' });
      check('сменили имя — по компании находится всё равно',
        (await found('ромашка')).includes(c.id) && (await found('аймира новая')).includes(c.id));
      check('отбор по источнику и «не указано»',
        (await found('', { lead: 'lalafo' })).join() === c.id
        && !(await found('', { lead: 'none' })).includes(c.id) && (await found('', { lead: 'house' })).length === 0);
      await updateContact(c.id, { lead_source: 'сосед  по офису' });
      check('своё слово остаётся словом', (await row())?.lead_source === 'сосед по офису');

      const need = await createRequirement({
        client_name: 'Директор', deal_type: 'rent', client_company: 'Василёк', client_lead_source: 'ololo' });
      const card = await requirementCard(need.id);
      check('вместе с заявкой — тоже, и править может тот, чей клиент',
        card?.client_company === 'Василёк' && card.client_lead_source === 'ololo' && card.client_mine === true);
      check('клиент заявки находится по компании', (await found('василёк')).length === 1);

      await loginAs(db, stranger);
      const seen = await requirementCard(need.id);
      const inList = (await requirementList({ perPage: 500 })).rows.find((r) => r.id === need.id);
      check('чужому агенту компания закрыта, как и имя',
        seen?.client_name === null && seen.client_company === null && seen.client_lead_source === null
        && inList?.client_company === null, JSON.stringify([seen?.client_company, inList?.client_company]));
      await throws('и записать её чужому клиенту нельзя', () => updateContact(c.id, { company: 'Моя' }), Forbidden);

      await loginAs(db, hers);
      const twin = await createContact({ name: 'Аймира Двойник', company: 'Лишняя', lead_source: 'house' });
      await updateContact(c.id, { company: '' });
      await mergeContacts(c.id, twin.id);
      check('при объединении пустая компания берётся у второй записи, записанный источник — нет',
        (await row())?.company === 'Лишняя' && (await row())?.lead_source === 'сосед по офису'
        && (await found('лишняя')).includes(c.id));
      await db.prepare('delete from requirements where id = ?').bind(need.id).run();
      await db.prepare('delete from contacts where owner_agent_id = ?').bind(hers).run();
    }

    // --- Валюта новой потребности -----------------------------------------
    {
      await loginAs(db, await seedAgent(db, 'Валютная'));
      const saved = async (currency?: string) => {
        const { id } = await createRequirement({
          client_name: 'Бюджетный', deal_type: 'rent', budget_max_minor: 200_000_00, budget_currency: currency,
        });
        const row = await db.prepare('select budget_max_minor as m, budget_currency as c from requirements where id = ?')
          .bind(id).first<{ m: number; c: string }>();
        await db.prepare('delete from requirements where id = ?').bind(id).run();
        return `${row?.m} ${row?.c}`;
      };
      check('новая потребность в сомах остаётся в сомах', (await saved('KGS')) === '20000000 KGS');
      check('в долларах и без валюты — доллары',
        (await saved('USD')) === '20000000 USD' && (await saved()) === '20000000 USD');
    }

    // --- План недели в утреннем сообщении --------------------------------
    {
      const runner = await seedAgent(db, 'Плановая Нина');
      const chief = await seedAgent(db, 'Плановый Шеф', 'admin');
      await db.prepare('update agents set telegram_id = 555000777 where id = ?').bind(runner).run();
      await db.prepare('update agents set telegram_id = 555000778 where id = ?').bind(chief).run();
      // Далёкая неделя: чужих звонков в ней нет. Среда и четверг.
      const [wed, thu, sat] = ['2032-03-03', '2032-03-04', '2032-03-06'].map((d) => new Date(`${d}T09:04:00+06:00`));
      const calls = (n: number, from: number, agent = runner) => db.prepare(
        `insert into calls (id, external_id, direction, client_phone, client_phone_normalized,
                            agent_id, answered, started_at, handled_at, created_at, updated_at)
         with recursive k(i) as (select ?1 union all select i + 1 from k where i < ?1 + ?2 - 1)
         select 'plan' || ?3 || i, 'plan' || ?3 || i, 'out', '77', '7799' || i, ?3, 1, ?4, ?4, ?4, ?4 from k`,
      ).bind(from, n, agent, '2032-03-01T05:00:00.000Z').run();
      const bodyAt = async (at: Date, who = runner, only?: string) =>
        (await dailyDigests(at, only)).find((d) => d.agent_id === who)?.body ?? '';

      check('не в гонке — плана нет, и письма ради него тоже', (await bodyAt(wed)) === '');
      await calls(4, 1);
      await calls(4, 1, chief);
      const plain = await bodyAt(wed);
      check('план приходит и тому, у кого других дел нет',
        plain.includes('План недели: показы 0 из 18, сделки 0 из 1, звонки 4 из 100. Пройдено 1%.')
        && plain.includes('/cabinet?pokaz=1') && !plain.includes('🔥'), plain);
      check('у администратора плана нет', (await bodyAt(wed, chief)) === '');
      check('с четверга торопит, в выходные — сильнее',
        (await bodyAt(thu)).includes('🔥 Поднажмите! План') && (await bodyAt(sat)).includes('🔥 Последние дни! План'));
      check('«напомнить позже» ради одного плана не приходит', (await bodyAt(wed, runner, runner)) === '');

      await calls(100, 1000);
      const at = '2032-03-02T05:00:00.000Z';
      await db.prepare(
        `insert into activities (id, kind, entity_type, entity_id, agent_id, due_at, done, done_at, created_at, updated_at)
         with recursive k(i) as (select 1 union all select i + 1 from k where i < 18)
         select 'plan-show' || i, 'showing', 'object', ?1, ?2, ?3, 1, ?3, ?3, ?3 from k`,
      ).bind(forSale.id, runner, at).run();
      const need = await createRequirement({ client_name: 'Плановый', deal_type: 'rent' });
      await db.prepare("update requirements set agent_id = ?, status = 'closed', closed_at = ? where id = ?")
        .bind(runner, at, need.id).run();
      check('план выполнен, дел нет — утром не беспокоим', (await bodyAt(thu)) === '');
      await db.prepare(
        `insert into activities (id, kind, entity_type, entity_id, agent_id, body, due_at, done, created_at, updated_at)
         values ('plan-task', 'task', 'object', ?, ?, 'дело', ?, 0, ?, ?)`,
      ).bind(forSale.id, runner, thu.toISOString(), at, at).run();
      const met = await bodyAt(thu);
      check('а с делом — хвалим и ссылку на показ уже не суём',
        met.includes('🏁 План недели выполнен') && !met.includes('pokaz'), met);

      await db.prepare("delete from activities where id like 'plan-%'").run();
      await db.prepare("delete from calls where id like 'plan%'").run();
      await db.prepare('delete from requirements where id = ?').bind(need.id).run();
      await db.prepare('update agents set telegram_id = null where id in (?, ?)').bind(runner, chief).run();
    }

    // --- Забытые после КП в утреннем сообщении ----------------------------
    {
      const keeper = await seedAgent(db, 'Забывчивая Анара');
      await db.prepare('update agents set telegram_id = 555000779 where id = ?').bind(keeper).run();
      const nine = new Date('2033-03-02T09:04:00+06:00');
      const noon = new Date('2033-03-02T12:00:00+06:00');
      const bodyAt = async (at: Date, only?: string) =>
        (await dailyDigests(at, only)).find((d) => d.agent_id === keeper)?.body ?? '';
      const needs: string[] = [];
      const put = async (name: string, stage: string, born: string) => {
        const phone = `99677900${String(1000 + needs.length)}`;
        const r = await createRequirement({ client_name: name, client_phone: `+${phone}`, deal_type: 'rent' });
        await db.prepare('update requirements set agent_id = ?, status = ?, stage = ?, created_at = ?, origin_at = null where id = ?')
          .bind(keeper, stage === 'kp_sent' || stage === 'qualified' ? 'qualified' : 'in_showings', stage, `${born}T05:00:00.000Z`, r.id).run();
        await db.prepare('delete from audit_log where entity_id = ?').bind(r.id).run();
        needs.push(r.id);
        return r.id;
      };
      await put('Рано Квалова', 'qualified', '2032-06-01');
      check('до КП клиент в утреннее сообщение не попадает', (await bodyAt(nine)) === '');
      await put('Давняя КП', 'kp_sent', '2032-05-01');
      const fresh = await put('Недавняя КП', 'kp_sent', '2032-12-02');
      const shown = await put('Показова Зоя', 'showings', '2032-04-01');
      const decide = await put('Решаева Ия', 'deciding', '2032-03-01');
      await put('Живая Вера', 'kp_sent', '2033-02-20');
      await db.prepare('update requirements set requirements_text = ? where id = ?')
        .bind('дом у парка\r\n\r\nИз Битрикс24: воронка «Покупка», стадия «Новая», заведена 01.03.2032.', decide).run();

      const am = await bodyAt(nine);
      const order = ['Решаева Ия', 'Показова Зоя', 'Недавняя КП'].map((x) => am.indexOf(x));
      check('утром трое: ближе к сделке — первыми, при равном этапе — недавние',
        am.includes('Забытые клиенты после КП (4) — позвоните сегодня')
        && order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1]))
        && !/Давняя КП|Живая|Квалова/.test(am), am);
      check('в строке этап, сколько тишины, номер и ссылка на карточку',
        am.includes('«КП отправлено», тишина 89 дней') && am.includes('+996 779 00 10')
        && am.includes(`/cabinet/requirements/${fresh}`), am);
      check('пожелание видно, а приписка переноса — нет',
        am.includes('\n   дом у парка\n') && !am.includes('Битрикс'), am);

      const note = (id: string, who: string, body: string, at: Date) => db.prepare(
        `insert into activities (id, kind, entity_type, entity_id, agent_id, body, done, created_at, updated_at)
         values (?, 'note', 'requirement', ?, ?, ?, 0, ?, ?)`,
      ).bind(id, who, keeper, body, at.toISOString(), at.toISOString()).run();
      await note('keep-1', decide, 'думает до пятницы', new Date('2033-03-02T10:00:00+06:00'));
      await db.prepare(
        `insert into calls (id, external_id, direction, client_phone, client_phone_normalized, agent_id,
                            answered, started_at, handled_at, created_at, updated_at)
         select 'keep-c', 'keep-c', 'out', p.phone, p.phone_normalized, ?2, 0, ?3, ?3, ?3, ?3
           from contact_phones p join requirements r on r.contact_id = p.contact_id where r.id = ?1`,
      ).bind(shown, keeper, new Date('2033-03-02T10:30:00+06:00').toISOString()).run();
      const later = await bodyAt(noon, keeper);
      check('написал и позвонил — в напоминании остался один из троих, новых не подсунули',
        later.includes('сегодня ещё не позвонили') && later.includes('Недавняя КП')
        && !/Решаева|Показова|Давняя КП/.test(later), later);
      const team = await teamDigest('2033-03-02', noon);
      check('администратору видно: сколько забыто и сколько вспомнил',
        team.includes('забыто после КП: 2, вспомнил сегодня: 2'), team);

      await note('keep-2', fresh, 'не отвечает', new Date('2033-03-02T11:00:00+06:00'));
      check('все трое сделаны — напоминать не о чем', !(await bodyAt(noon, keeper)).includes('Забытые'));
      const next = await bodyAt(new Date('2033-03-03T09:04:00+06:00'));
      check('назавтра на их месте следующий',
        next.includes('Забытые клиенты после КП (1)') && next.includes('Давняя КП') && !next.includes('Решаева'), next);

      await db.prepare("delete from activities where id like 'keep-%'").run();
      await db.prepare("delete from calls where id = 'keep-c'").run();
      for (const id of needs) await db.prepare('delete from requirements where id = ?').bind(id).run();
      await db.prepare('update agents set telegram_id = null where id = ?').bind(keeper).run();
    }

    // --- Один клиент у двух агентов ---------------------------------------
    {
      const lead = await seedAgent(db, 'Ведущая Асель');
      const second = await seedAgent(db, 'Второй Тимур');
      const third = await seedAgent(db, 'Третья Нургуль');
      await db.prepare('update agents set telegram_id = 555000781, phone = ? where id = ?').bind('+996555000781', lead).run();
      await db.prepare('update agents set telegram_id = 555000782, phone = ? where id = ?').bind('+996555000782', second).run();
      const at = new Date('2034-03-02T14:00:00+06:00');
      let n = 0;
      const ring = (agent: string, phone: string, when: string, dir = 'in', answered = 1) => {
        n += 1;
        const t = new Date(`${when}+06:00`).toISOString();
        return db.prepare(
          `insert into calls (id, external_id, direction, client_phone, client_phone_normalized, agent_id,
                              answered, started_at, created_at, updated_at)
           values (?1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, ?7)`,
        ).bind(`clash-${n}`, dir, `+996${phone}`, phone, agent, answered, t).run();
      };
      const rowsOf = async (who: string) => (await db.prepare(
        'select body, path, status from client_clashes where agent_id = ? order by called_at',
      ).bind(who).all<{ body: string; path: string | null; status: string }>()).results;

      await loginAs(db, lead);
      const need = await createRequirement({
        client_name: 'Общая Бермет', client_phone: '+996778000001', deal_type: 'rent',
      });
      await db.prepare("update requirements set status = 'qualified', stage = 'kp_sent' where id = ?").bind(need.id).run();
      await ring(lead, '778000001', '2034-03-02T09:00:00');
      check('клиент звонит своему агенту — сообщать не о чем', (await findClashes(at)) === 0);
      await ring(second, '778000001', '2034-03-02T10:00:00', 'in', 0);
      await ring(second, '778000001', '2034-03-02T10:05:00', 'out');
      check('клиент позвонил другому, и тот перезвонил — одно уведомление каждому, со звонка клиента',
        (await findClashes(at)) === 2 && (await rowsOf(second))[0].body.includes('Он звонил вам: 02.03 в 10:00'));
      const [toSecond] = await rowsOf(second);
      const [toLead] = await rowsOf(lead);
      check('второму: кто ведёт, воронка, этап, карточка — но не имя клиента',
        /Ведущая Асель, \+996 555 00 07 81/.test(toSecond.body) && toSecond.body.includes('«Снять в аренду»')
        && toSecond.body.includes('«КП отправлено»') && toSecond.body.includes('не дозвонился')
        && toSecond.path === `/cabinet/requirements/${need.id}` && !toSecond.body.includes('Бермет'), toSecond.body);
      check('ведущему: какой клиент и кому звонил',
        toLead.body.includes('Общая Бермет') && toLead.body.includes('Второй Тимур, +996 555 00 07 82')
        && toLead.body.includes('02.03 в 10:00'), toLead.body);

      await ring(second, '778000001', '2034-03-02T11:00:00');
      check('позвонил ещё раз в ту же неделю — второй раз не пишем', (await findClashes(at)) === 0);

      const batch1 = await claimClashes(at);
      check('в Telegram уходит обоим, со ссылкой на карточку',
        batch1.length === 2 && batch1.every((x) => x.text.includes(`/cabinet/requirements/${need.id}`)), JSON.stringify(batch1));
      check('пока отправляется, второй прогон то же самое не берёт', (await claimClashes(at)).length === 0);
      await markClash(batch1[0].id, null);
      await markClash(batch1[1].id, 'Telegram ответил 500');
      const again = await claimClashes(new Date(at.getTime() + 11 * 60_000));
      check('недоставленное берут снова, доставленное — нет',
        again.length === 1 && again[0].id === batch1[1].id);

      await loginAs(db, second);
      const [mine] = await myClashes();
      check('в кабинете висит, пока не нажали «Понятно»', mine?.body === toSecond.body);
      await loginAs(db, third);
      await seeClash(mine.id);
      await loginAs(db, second);
      check('чужое «Понятно» моё не снимает', (await myClashes()).length === 1);
      await seeClash(mine.id);
      check('своё — снимает', (await myClashes()).length === 0);
      const seen = await clashesOf(need.contact_id);
      check('в карточке видно, кому ещё он звонил', seen.length === 1 && seen[0].name === 'Второй Тимур');

      // Агент сам набрал чужого клиента.
      await ring(third, '778000001', '2034-03-02T13:00:00', 'out');
      check('агент сам позвонил чужому клиенту — тоже узнают оба', (await findClashes(at)) === 2);
      const [dialled] = await rowsOf(third);
      const told = (await rowsOf(lead)).find((x) => x.body.includes('Третья Нургуль'));
      check('каждому сказано, кто кому звонил',
        dialled.body.includes('Вы звонили ему: 02.03 в 13:00, поговорили') && dialled.body.includes('Ведёт: Ведущая Асель')
        && !dialled.body.includes('Бермет')
        && Boolean(told?.body.includes('Общая Бермет') && told.body.includes('ему звонил другой агент')
          && told.body.includes('Кто: Третья Нургуль')), `${dialled.body}\n${told?.body}`);
      await db.prepare('delete from client_clashes where caller_id = ?').bind(third).run();
      await db.prepare("delete from calls where agent_id = ? and direction = 'out'").bind(third).run();

      // Звонил двоим, а карточки ещё не было: её завёл второй, и позже.
      await ring(lead, '778000002', '2034-03-01T10:00:00');
      await ring(second, '778000002', '2034-03-01T11:00:00');
      check('карточки нет ни у кого — и сказать нечего', (await findClashes(at)) === 0);
      await createRequirement({ client_name: 'Поздний', client_phone: '+996778000002', deal_type: 'sale' });
      check('карточку завели после звонков — узнают оба', (await findClashes(at)) === 2);
      const late = (await rowsOf(lead)).find((x) => x.body.includes('778 00 00 02'));
      check('ведёт тот, кто завёл карточку',
        Boolean(late?.body.includes('Ведёт: Второй Тимур') && late.body.includes('«Покупка»')), late?.body);

      // Собственник объекта и контакт без заявок.
      await loginAs(db, lead);
      const owner = await createContact({ name: 'Хозяин', phone: '+996778000003', roles: ['owner'] });
      await ring(third, '778000003', '2034-03-02T12:00:00');
      check('есть только карточка — тоже говорим', (await findClashes(at)) === 2);
      const [bare] = await rowsOf(third);
      check('ссылки на закрытую карточку второму не даём; без Telegram — только в кабинете',
        bare.path === null && bare.status === 'no_channel' && bare.body.includes('заявки пока нет'), JSON.stringify(bare));

      // Коллега, записанный контактом, клиентом не считается.
      await createContact({ name: 'Тимур', phone: '+996555000782', roles: [] });
      await ring(third, '555000782', '2034-03-02T12:30:00');
      check('звонок коллеги — не общий клиент', (await findClashes(at)) === 0);
      await ring(second, '778000003', '2034-02-20T12:30:00');
      check('старый звонок не поднимаем', (await findClashes(at)) === 0);

      const hook = await db.prepare("select sum(attempts) as n from client_clashes where status = 'no_channel'").first<{ n: number }>();
      check('кому слать некуда — в очередь не попадает', hook?.n === 0);
      await db.prepare("delete from calls where id like 'clash-%'").run();
      await db.prepare("delete from requirements where contact_id in (select contact_id from contact_phones where phone_normalized like '77800000%')").run();
      await db.prepare("delete from contacts where id in (select contact_id from contact_phones where phone_normalized like '77800000%' or phone_normalized = '555000782')").run();
      check('вместе со звонком уходит и уведомление',
        (await db.prepare('select count(*) as n from client_clashes').first<{ n: number }>())?.n === 0 && Boolean(owner));
      await db.prepare('update agents set telegram_id = null where id in (?, ?)').bind(lead, second).run();
      await loginAs(db, anna);
    }

    // --- Показ одной кнопкой ---------------------------------------------
    {
      const guide = await seedAgent(db, 'Показная Вера');
      const other = await seedAgent(db, 'Чужая Рита');
      await loginAs(db, guide);
      const flat = await createObject({
        deal_type: 'sale', kind: 'flat', address: 'Бишкек', landmark: 'Показная / Эркиндик',
        price_minor: 70_000_00, currency: 'USD', rooms: 2, area: 54,
      });
      check('в окне сначала свои, но только те, что на сайте', (await showingChoices('')).length === 0);
      await db.prepare("update objects set publication_state = 'published', published_at = ? where id = ?")
        .bind(iso(), flat.id).run();
      const own = await showingChoices('');
      check('свой опубликованный виден без набора, по ориентиру, а не «Бишкек»',
        own.length === 1 && own[0].id === flat.id && own[0].place === 'Показная / Эркиндик', JSON.stringify(own));

      const first = await recordShowing({ object_id: flat.id, note: '  Асель, подумает ' });
      const race = (await weekRace()).now.find((a) => a.id === guide);
      check('показ сразу сделан и сразу в плане недели',
        first.counted && first.week === 1 && race?.shows === 1 && (race?.progress ?? 0) > 0.018,
        JSON.stringify([first, race]));
      const feed = (await activityFeed('object', flat.id)).find((r) => r.id === first.id);
      check('в карточке объекта он стоит выполненным, с заметкой',
        feed?.kind === 'showing' && Boolean(feed.done) && feed.body === 'Асель, подумает', JSON.stringify(feed));

      // Шесть дней назад — почти всегда прошлая неделя; в воскресенье — эта.
      const old = await recordShowing({ object_id: flat.id, ago: 6 });
      const sunday = new Date(Date.now() + 6 * 3600_000).getUTCDay() === 0;
      check('забытый показ ложится в свой день, а не в сегодняшний',
        old.counted === sunday && old.week === (sunday ? 2 : 1)
        && new Date(old.at).toISOString().slice(11, 16) === '06:00', JSON.stringify(old));
      await throws('показ старше недели не записать', () => recordShowing({ object_id: flat.id, ago: 7 }), Invalid);
      await throws('завтрашний — тоже', () => recordShowing({ object_id: flat.id, ago: -1 }), Invalid);
      await throws('и на несуществующий объект', () => recordShowing({ object_id: 'нет такого' }), NotFound);

      await db.prepare("update objects set address = 'Тайная 17' where id = ?").bind(flat.id).run();
      await loginAs(db, other);
      check('чужой объект находится по любым словам места, без учёта регистра',
        (await showingChoices('эркиндик ПОКАЗНАЯ')).map((o) => o.id).join() === flat.id
        && (await showingChoices('')).length === 0);
      check('но точный адрес чужого поиском не нащупать',
        !(await showingChoices('тайная')).some((o) => o.id === flat.id));
      const hers = await recordShowing({ object_id: flat.id });
      check('показ чужого объекта засчитан тому, кто показывал', hers.week === 1);

      await db.prepare("delete from activities where entity_id = ?").bind(flat.id).run();
      await db.prepare("update objects set publication_state = 'withdrawn' where id = ?").bind(flat.id).run();
      check('снятый объект в окне не предлагается', (await showingChoices('показная')).length === 0);
      await db.prepare('update objects set address = ? where id = ?').bind('Бишкек', flat.id).run();
    }

    // --- Сообщение в группу ---------------------------------------------
    // Отправку видят сразу все, кто в группе, и отменить её нельзя. Поэтому
    // право проверяется в слое доступа, а не страницей: страница лишь
    // прячет ссылку, а адрес набирается руками.
    await loginAs(db, boris);
    await throws('обычный агент в группу не пишет',
      () => sendGroupMessage('Пробую от имени агента'), Forbidden);

    await loginAs(db, anna);
    await throws('пустое сообщение не уходит',
      () => sendGroupMessage('   '), Invalid);
    await throws('слишком длинное сообщение не уходит',
      () => sendGroupMessage('я'.repeat(2001)), Invalid);

    // Токена в прогоне нет, и это проверяет главное: причина доходит до
    // админа строкой, а не подменяется общей фразой. Сети здесь не будет —
    // отправка сдаётся до запроса, увидев пустой токен.
    await throws('без токена админ видит причину, а не общий отказ',
      () => sendGroupMessage('Заявка от «ТЕСТ» — техническая проверка.'), Conflict);

    // -----------------------------------------------------------------
    // Актуальность объявлений: напоминание и снятие с витрины
    // -----------------------------------------------------------------
    // Объявление, которое месяц никто не трогал, в каталоге выглядит как
    // вчерашнее — и этим обманывает посетителя. Подтверждение в площадке
    // было и раньше (инвариант 5), не было повода его нажать.
    //
    // Главное, что проверяется ниже: снятие считается ОТ НАПОМИНАНИЯ, а
    // не от даты актуальности. Иначе первый же прогон расписания снял бы
    // весь каталог, никого не предупредив.
    const ago = (d: number) => new Date(Date.now() - d * 24 * 60 * 60 * 1000).toISOString();

    const keeper = await seedAgent(db, 'keeper');
    await db.prepare('update agents set telegram_id = ? where id = ?')
      .bind(555000222, keeper).run();

    const addObjectRow = async (actualAt: string, agentId: string) => {
      const id = crypto.randomUUID();
      await db.prepare(
        `insert into objects (id, kind, deal_type, address, price_minor, currency,
                              publication_state, published_at, actual_at,
                              created_by_agent_id, created_at, updated_at)
         values (?, 'flat', 'sale', 'Проверочная 7', 1000000, 'USD',
                 'published', ?, ?, ?, ?, ?)`,
      ).bind(id, actualAt, actualAt, agentId, actualAt, actualAt).run();
      return id;
    };

    const fresh = await addObjectRow(iso(), keeper);
    const aged = await addObjectRow(ago(9), keeper);

    const overdue = await staleObjects();
    const staleIds = overdue.map((row) => row.object_id);
    check('подтверждённое на днях напоминания не получает', !staleIds.includes(fresh));
    check('пролежавшее больше недели — получает', staleIds.includes(aged));
    {
      const mine = overdue.filter((row) => row.telegram_id === 555000222);
      const letters = actualityLetters([
        ...mine, ...mine.map((row) => ({ ...row, telegram_id: 1 })),
        ...Array.from({ length: PER_LETTER }, (_, i) => ({ ...mine[0], object_id: `o${i}` })),
      ]);
      check('агенту одно письмо, длинный список делится, чужое не подмешивается',
        letters.length === 3 && letters.filter((l) => l.telegram_id === 1).length === 1
        && letters.every((l) => l.object_ids.length <= PER_LETTER && l.body.length < 4000),
        JSON.stringify(letters.map((l) => [l.telegram_id, l.object_ids.length, l.body.length])));
      check('в письме адрес, сделка, цена и кнопка на каждый объект',
        /Проверочная 7, продажа, 10\s000/.test(letters[0].body)
        && letters[0].buttons.length === letters[0].object_ids.length, letters[0].body);
      check('кнопка помнит объект и укладывается в предел Telegram',
        actualFrom(actualButton(aged)) === aged && actualButton(aged).length <= 64
        && actualFrom('actual:') === null && actualFrom('agent:approve:x') === null);

      const other = await seedAgent(db, 'not-keeper');
      await db.prepare('update agents set telegram_id = ? where id = ?').bind(555000223, other).run();
      await throws('чужой объект кнопкой не подтвердить', () => confirmFromBot(555000223, aged), Forbidden);
      await throws('посторонний Telegram не подтверждает', () => confirmFromBot(999, aged), Forbidden);
      const pressed = await addObjectRow(ago(9), keeper);
      await markActualityNudged(pressed);
      check('кнопка называет подтверждённый адрес',
        await confirmFromBot(555000222, pressed) === 'Проверочная 7');
      await db.prepare('update objects set actuality_nudged_at = ? where id = ?').bind(ago(8), pressed).run();
      check('подтверждённое кнопкой не снимается',
        !(await hideUnconfirmed()).some((row) => row.object_id === pressed));
      const moved = stampTimestamps(
        { publication_state: 'draft', published_at: null, actual_at: ago(24), price_minor: 1, photos: '[]' },
        { publication_state: 'published' }, iso());
      check('публикация считается подтверждением', moved.actual_at === moved.published_at);
      const again = stampTimestamps(
        { publication_state: 'published', published_at: ago(20), actual_at: ago(9), price_minor: 1, photos: '[]' },
        { publication_state: 'published' }, iso());
      check('а повторное сохранение опубликованного — нет', again.actual_at !== iso() && again.actual_at < ago(8));
    }

    await markActualityNudged(aged);
    check('второй раз за тот же период не напоминают',
      !(await staleObjects()).map((row) => row.object_id).includes(aged));

    // Снятие. Отметка свежая — ещё рано: неделя на ответ.
    check('сразу после напоминания ничего не снимается',
      (await hideUnconfirmed()).length === 0);

    // Неделя прошла, подтверждения не было.
    await db.prepare('update objects set actuality_nudged_at = ? where id = ?')
      .bind(ago(8), aged).run();
    const goneNow = await hideUnconfirmed();
    check('через неделю после напоминания объявление снято',
      goneNow.map((row) => row.object_id).includes(aged));

    const afterHide = await db.prepare(
      'select publication_state, withdrawn_reason from objects where id = ?',
    ).bind(aged).first<{ publication_state: string; withdrawn_reason: string }>();
    check('оно в архиве с причиной «не подтверждён»',
      afterHide?.publication_state === 'withdrawn'
      && afterHide?.withdrawn_reason === 'unconfirmed');
    check('причина названа по-русски и не выдаёт себя за исход сделки',
      reasonLabel('unconfirmed', 'sale') === 'не подтверждён');
    check('в завершённые такой объект не попадает',
      !CLOSE_OUTCOMES.includes('unconfirmed' as never));

    // Подтверждение после напоминания спасает объявление: actual_at
    // поднимается выше отметки, и условие снятия больше не выполняется.
    const saved = await addObjectRow(ago(9), keeper);
    await db.prepare('update objects set actuality_nudged_at = ? where id = ?')
      .bind(ago(8), saved).run();
    await db.prepare('update objects set actual_at = ? where id = ?')
      .bind(iso(), saved).run();
    check('подтверждённое после напоминания не снимают',
      !(await hideUnconfirmed()).map((row) => row.object_id).includes(saved));
    check('и напоминать ему заново пока не о чем',
      !(await staleObjects()).map((row) => row.object_id).includes(saved));

    // Агент без привязанного Telegram. Напомнить нечем — значит, и снимать
    // нельзя: иначе объявление исчезло бы у того, кого не предупреждали.
    const silent = await seedAgent(db, 'silent');
    const unreachable = await addObjectRow(ago(30), silent);
    check('без Telegram напоминание не ставится в очередь',
      !(await staleObjects()).map((row) => row.object_id).includes(unreachable));
    check('и объявление такого агента само не снимается',
      !(await hideUnconfirmed()).map((row) => row.object_id).includes(unreachable));

    // -----------------------------------------------------------------
    // Модерация новичков из чата
    // -----------------------------------------------------------------
    // Пока админ не одобрит, новичок работать не может. Кабинет открывают
    // раз в день, чат читают постоянно — решение в один тап сокращает
    // ожидание с суток до минут. Ради этого и затевалось.
    //
    // Главное ниже — ГРАНИЦА ПРАВ. У обработчика бота сессии нет, значит
    // проверка здесь своя, и она обязана быть не слабее requireAdmin.
    const moderator = await seedAgent(db, 'moderator', 'admin');
    const MOD_TG = 555000333;
    await db.prepare('update agents set telegram_id = ? where id = ?')
      .bind(MOD_TG, moderator).run();
    check('модератор — админ с привязанным Telegram',
      (await moderationAdmins()).includes(MOD_TG));


    // --- Анкета: без неё заявка админу не уходит ----------------------
    // Раньше извещение улетало сразу после входа по почте, и в нём стояло
    // «Имя: ящик@почта, Телефон: не указан» — одобрять было нечего.
    // Теперь обязательны имя, телефон и хотя бы одна сеть: админ должен
    // успеть посмотреть, кто подаёт заявку.
    check('у новичка сразу после входа анкета пуста',
      applicationGaps({
        full_name: 'kto@example.kg', email: 'kto@example.kg',
        phone: null, telegram_user: null, instagram: null, avatar_key: null,
      }).join(', ') === 'имя, телефон, снимок, Telegram или Instagram');

    check('имя, совпадающее с почтой, именем не считается',
      applicationGaps({
        full_name: 'Kto@Example.kg', email: 'kto@example.kg',
        phone: '0555 11 22 33', telegram_user: 'mirbek', instagram: null,
        avatar_key: 'a.jpg',
      }).includes('имя'));

    check('Telegram без Instagram — достаточно',
      applicationGaps({
        full_name: 'Пётр', email: 'p@example.kg',
        phone: '0555 11 22 33', telegram_user: 'mirbek', instagram: null,
        avatar_key: 'a.jpg',
      }).length === 0);

    check('Instagram без Telegram — тоже достаточно',
      applicationGaps({
        full_name: 'Пётр', email: 'p@example.kg',
        phone: '0555 11 22 33', telegram_user: null, instagram: 'mirbek',
        avatar_key: 'a.jpg',
      }).length === 0);

    check('без единой сети заявка не готова',
      applicationGaps({
        full_name: 'Пётр', email: 'p@example.kg',
        phone: '0555 11 22 33', telegram_user: null, instagram: null,
        avatar_key: 'a.jpg',
      }).join('') === 'Telegram или Instagram');

    check('без телефона — тоже',
      applicationGaps({
        full_name: 'Пётр', email: 'p@example.kg',
        phone: '   ', telegram_user: 'mirbek', instagram: null,
        avatar_key: 'a.jpg',
      }).join('') === 'телефон');

    // Снимок обязателен: агента видит клиент на карточке объекта, и он же
    // — самая быстрая проверка при одобрении.
    check('без снимка заявка не готова',
      applicationGaps({
        full_name: 'Пётр', email: 'p@example.kg',
        phone: '0555 11 22 33', telegram_user: 'mirbek', instagram: null,
        avatar_key: null,
      }).join('') === 'снимок');

    const rookie = await seedAgent(db, 'rookie');
    await db.prepare("update agents set status = 'pending' where id = ?")
      .bind(rookie).run();

    check('с незаполненной анкетой в извещения не попадает',
      !(await pendingAgents()).map((row) => row.agent_id).includes(rookie));

    // Заполняем анкету за новичка: телефон и обе сети.
    await db.prepare(
      `update agents set phone = ?, telegram_user = ?, instagram = ?, avatar_key = ?
        where id = ?`,
    ).bind('0555 11 22 33', 'rookie_kg', 'rookie.kg', 'rookie.jpg', rookie).run();

    const inQueue = await pendingAgents();
    check('с заполненной анкетой новичок попал в очередь',
      inQueue.some((row) => row.agent_id === rookie));
    check('в извещении названо имя, а не один лишь идентификатор',
      Boolean(inQueue.find((row) => row.agent_id === rookie
        && row.body.includes('rookie'))));
    check('контакты уходят ссылками, а не никами для переписывания руками',
      Boolean(inQueue.find((row) => row.agent_id === rookie
        && row.body.includes('https://t.me/rookie_kg')
        && row.body.includes('https://instagram.com/rookie.kg'))));
    check('и телефон в извещении есть',
      Boolean(inQueue.find((row) => row.agent_id === rookie
        && row.body.includes('0555 11 22 33'))));
    check('снимок тоже приходит ссылкой',
      Boolean(inQueue.find((row) => row.agent_id === rookie
        && row.body.includes('/photos/rookie.jpg'))));

    await markAgentNoticed(rookie);
    check('второй раз о том же новичке не извещают',
      !(await pendingAgents()).map((row) => row.agent_id).includes(rookie));

    // Решать может только админ. Обычный агент с привязанным Telegram —
    // не может, и это та самая граница.
    const outsider = await seedAgent(db, 'outsider');
    await db.prepare('update agents set telegram_id = ? where id = ?')
      .bind(555000444, outsider).run();
    await throws('обычный агент решение не принимает',
      () => decideAgent(rookie, 555000444, 'approve'), Forbidden);
    await throws('и незнакомый Telegram тоже',
      () => decideAgent(rookie, 999999999, 'approve'), Forbidden);
    check('после отказов новичок всё ещё ждёт',
      (await getAgent(rookie))?.status === 'pending');

    outbox.length = 0;
    const decided = await decideAgent(rookie, MOD_TG, 'approve');
    check('админ одобряет новичка кнопкой', (await getAgent(rookie))?.status === 'approved');
    check('итог называет и новичка, и решившего',
      decided.name === 'rookie' && decided.by === 'moderator');

    // Одобрение без письма — тайна: на экране ожидающего написано лишь
    // «обновите страницу», и человек может ждать сутками, не зная, что
    // его пустили.
    const welcome = outbox.find((letter) => letter.to === 'rookie@example.kg');
    check('одобренному уходит письмо', Boolean(welcome));
    check('в письме сказано, что доступ открыт, и куда идти',
      String(welcome?.subject).includes('открыт')
      && String(welcome?.text).includes('/login'));
    check('ссылки со входом внутри нет: вход выдаётся только по запросу',
      !String(welcome?.text).includes('token='));
    check('неудача письма не отменяет одобрения',
      decided.mail_failed === null && (await getAgent(rookie))?.status === 'approved');

    // Повтор. Второй админ нажмёт по тем же кнопкам, не зная, что вопрос
    // закрыт: решение не должно переигрываться.
    await throws('закрытый вопрос кнопкой не переигрывается',
      () => decideAgent(rookie, MOD_TG, 'reject'), NotFound);
    check('и состояние осталось прежним',
      (await getAgent(rookie))?.status === 'approved');

    // Из чата нельзя тронуть НИКОГО, кроме новичка в очереди: ни
    // работающего агента, ни админа. Полная админка — в кабинете.
    await throws('работающего агента из чата не заблокировать',
      () => decideAgent(boris, MOD_TG, 'reject'), NotFound);
    await throws('и админа тоже',
      () => decideAgent(anna, MOD_TG, 'reject'), NotFound);
    check('оба на месте',
      (await getAgent(boris))?.status === 'approved'
      && (await getAgent(anna))?.status === 'approved');

    // Отказ — это блокировка, а не удаление: иначе человек придёт снова, и
    // админ будет решать тот же вопрос, не помня первого раза.
    const turnedDown = await seedAgent(db, 'refused');
    await db.prepare("update agents set status = 'pending' where id = ?")
      .bind(turnedDown).run();
    outbox.length = 0;
    await decideAgent(turnedDown, MOD_TG, 'reject');
    check('отклонённый заблокирован, а не стёрт',
      (await getAgent(turnedDown))?.status === 'blocked');
    check('отклонённому писем не шлют',
      !outbox.some((letter) => letter.to === 'refused@example.kg'));

    // --- Уборка брошенных заявок --------------------------------------
    // Человек вошёл по почте, увидел анкету и не вернулся. Строка агента
    // уже заведена — она создаётся при первом входе, — и лежит вечно.
    // Админ её не видел ни разу: по незаполненной анкете извещение не
    // уходит. Это мусор, а не очередь на рассмотрение.
    const monthAgo = ago(40);

    const quitter = await seedAgent(db, 'quitter');
    await db.prepare(
      `update agents set status = 'pending', full_name = email, created_at = ?
        where id = ?`,
    ).bind(monthAgo, quitter).run();

    // Заполнил анкету и ждёт решения админа — это НЕ брошенная заявка.
    const waitingLong = await seedAgent(db, 'waiting-long');
    await db.prepare(
      `update agents set status = 'pending', created_at = ?, phone = ?,
              telegram_user = ?, avatar_key = ? where id = ?`,
    ).bind(monthAgo, '0555 00 00 01', 'waiting_kg', 'w.jpg', waitingLong).run();

    // Анкета пуста, но админу о ней уже говорили: вопрос его, и
    // расписание не вправе закрывать его молчанием.
    const seenByAdmin = await seedAgent(db, 'seen-by-admin');
    await db.prepare(
      `update agents set status = 'pending', full_name = email, created_at = ?,
              pending_notified_at = ? where id = ?`,
    ).bind(monthAgo, monthAgo, seenByAdmin).run();

    // Бросил, но вчера: месяц ещё не прошёл.
    const fresh2 = await seedAgent(db, 'fresh-quitter');
    await db.prepare(
      `update agents set status = 'pending', full_name = email, created_at = ?
        where id = ?`,
    ).bind(ago(2), fresh2).run();

    const swept = await sweepAbandonedApplications();
    check('брошенная заявка убрана', (await getAgent(quitter)) === null);
    check('убрана ровно одна', swept === 1, `убрано ${swept}`);
    check('заполненная заявка ждёт админа, а не убирается',
      (await getAgent(waitingLong))?.status === 'pending');
    check('заявку, о которой админу сказали, расписание не закрывает',
      (await getAgent(seenByAdmin))?.status === 'pending');
    check('вчерашняя заявка не трогается',
      (await getAgent(fresh2))?.status === 'pending');

    // За кем записана работа — тот уже не брошенная заявка. Внешние ключи
    // стоят на restrict, и такая строка не удалится; уборка остальных от
    // этого ломаться не должна.
    const withWork = await seedAgent(db, 'with-work');
    await db.prepare(
      `update agents set status = 'pending', full_name = email, created_at = ?
        where id = ?`,
    ).bind(monthAgo, withWork).run();
    await db.prepare(
      `insert into objects (id, kind, deal_type, address, price_minor, currency,
                            publication_state, actual_at,
                            created_by_agent_id, created_at, updated_at)
       values (?, 'flat', 'sale', 'Брошенная 1', 1000000, 'USD',
               'draft', ?, ?, ?, ?)`,
    ).bind(crypto.randomUUID(), monthAgo, withWork, monthAgo, monthAgo).run();

    const another = await seedAgent(db, 'quitter-two');
    await db.prepare(
      `update agents set status = 'pending', full_name = email, created_at = ?
        where id = ?`,
    ).bind(monthAgo, another).run();

    const sweptAgain = await sweepAbandonedApplications();
    check('строка с записанной работой не удаляется',
      (await getAgent(withWork))?.status === 'pending');
    check('и не мешает убрать остальные',
      sweptAgain === 1 && (await getAgent(another)) === null);

    await db.prepare('delete from agents where id in (?, ?, ?)')
      .bind(waitingLong, seenByAdmin, fresh2).run();

    // --- Нажатие, пришедшее обработчиком бота -------------------------
    const pressed: { method: string; body: Record<string, unknown> }[] = [];
    const beforeStub = globalThis.fetch;
    process.env.TELEGRAM_BOT_TOKEN = 'тест-токен';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('api.telegram.org')) {
        pressed.push({
          method: url.split('/').pop() ?? '',
          body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
        });
        return new Response('{"ok":true}', { status: 200 });
      }
      return beforeStub(input, init);
    }) as typeof fetch;

    const waiting = await seedAgent(db, 'waiting');
    await db.prepare("update agents set status = 'pending' where id = ?")
      .bind(waiting).run();

    const press = (data: string, fromId: number) => JSON.stringify({
      callback_query: {
        id: 'cb-1', data, from: { id: fromId },
        message: { message_id: 500, chat: { id: fromId } },
      },
    });

    await hit(press(`agent:approve:${waiting}`, MOD_TG), 'настоящий-секрет');
    check('нажатие админа одобряет новичка',
      (await getAgent(waiting))?.status === 'approved');
    check('Telegram получил ответ на нажатие — иначе у админа крутятся часики',
      pressed.some((c) => c.method === 'answerCallbackQuery'));
    check('кнопки заменены итогом решения',
      pressed.some((c) => c.method === 'editMessageText'
        && String(c.body.text).includes('одобрен')));

    // Чужое нажатие. Обработчик открыт в интернет, и идентификатор в
    // callback_query приходит от Telegram — подделать его нельзя, но
    // нажать кнопку в пересланном сообщении может кто угодно.
    const stranger = await seedAgent(db, 'stranger');
    await db.prepare("update agents set status = 'pending' where id = ?")
      .bind(stranger).run();
    pressed.length = 0;
    await hit(press(`agent:approve:${stranger}`, 555000444), 'настоящий-секрет');
    check('нажатие постороннего ничего не решает',
      (await getAgent(stranger))?.status === 'pending');
    check('но ответ на нажатие всё равно уходит, с причиной',
      pressed.some((c) => c.method === 'answerCallbackQuery'
        && String(c.body.text).length > 0));
    check('и сообщение не переписывается',
      !pressed.some((c) => c.method === 'editMessageText'));

    // Мусор в кнопке не роняет обработчик: Telegram повторил бы обновление.
    pressed.length = 0;
    const junk = await hit(press('agent:approve:не-идентификатор', MOD_TG), 'настоящий-секрет');
    check('кнопка с мусором отвечает 200 и не падает', junk.status === 200);
    check('и получает ответ «не распознана»',
      pressed.some((c) => c.method === 'answerCallbackQuery'));


    // -----------------------------------------------------------------
    // Карточка заявки в группе
    // -----------------------------------------------------------------
    // Вид взят у прежнего бота по просьбе владельца: в ленте группы
    // карточки идут подряд, и подписанные строки читаются с одного
    // взгляда. Поэтому поле, которого нет, пишется словом, а не
    // исчезает: пропавшая строка сдвигает остальные, и бюджет каждый раз
    // приходится искать заново.
    const lead = {
      phone: '0509271203', name: 'Айзада', deal: 'rent', offerDeal: null,
      spaceType: 'flat', rooms: 2, city: 'Бишкек', district: 'Кызыл-Аскер',
      budget: '30000', currency: 'KGS', wishes: null, whatsapp: false,
    };

    const leadCard = buildLeadMessage(lead, '@Liberterra_kg_bot');

    // В заявке лежит КЛЮЧ формы, а в группе его читают люди: «Тип: flat»
    // однажды и уехало в настоящую группу.
    check('тип помещения по-русски, а не ключом',
      buildLeadMessage({ ...lead, spaceType: 'flat' }, null).includes('🏠 Тип: Квартира'));
    check('и подробный тип тоже',
      buildLeadMessage({ ...lead, spaceType: 'warehouse' }, null).includes('🏠 Тип: Склад'));
    check('незнакомый ключ показываем как есть, а не прячем',
      buildLeadMessage({ ...lead, spaceType: 'яхта' }, null).includes('🏠 Тип: Яхта'));
    check('карточка открывается заголовком «ИЩУ ЖИЛЬЁ»',
      leadCard.startsWith('🔍 ИЩУ ЖИЛЬЁ'), leadCard.split('\n')[0]);
    check('строки подписаны и идут в известном порядке',
      leadCard.includes('🏠 Тип: Квартира')
      && leadCard.includes('📍 Район: Кызыл-Аскер, Бишкек')
      && leadCard.includes('🛏 Комнат: 2'));
    check('этаж без пожелания — «Не важно», а не пропуск строки',
      leadCard.includes('🏢 Этаж: Не важно'));
    check('выбранное пожелание по этажу попадает в карточку',
      buildLeadMessage({ ...lead, floorPref: 'not_first_last' }, null)
        .includes('🏢 Этаж: Не первый и не последний'));
    // \u00A0 — неразрывный пробел, намеренно: Telegram не перенесёт по
    // нему строку и не разорвёт число пополам. В исходнике он записан
    // escape-последовательностью, потому что глазами его не отличить от
    // обычного, и однажды кто-то «поправит» его обратно.
    check('бюджет с неразрывными пробелами и с периодом у аренды',
      leadCard.includes('💰 Бюджет: 30\u00A0000\u00A0сом/мес'),
      leadCard.split('\n').find((l) => l.startsWith('💰')));
    check('пустое поле пишется словом, а не исчезает',
      leadCard.includes('📝 Пожелания: Не указано'));
    check('подпись называет бота',
      leadCard.trimEnd().endsWith('| @Liberterra_kg_bot'));

    check('без имени бота подпись остаётся, но без адреса',
      buildLeadMessage(lead, '').trimEnd().endsWith('Liberterra'));

    // Сторона заявки задаёт заголовок: по нему карточку опознают в ленте.
    check('покупка — свой заголовок',
      buildLeadMessage({ ...lead, deal: 'buy' }, null)
        .startsWith('🔍 КУПЛЮ НЕДВИЖИМОСТЬ'));
    check('собственник, который сдаёт',
      buildLeadMessage({ ...lead, deal: null, offerDeal: 'rent' }, null)
        .startsWith('🏠 СДАЮ ЖИЛЬЁ'));
    check('собственник, который продаёт',
      buildLeadMessage({ ...lead, deal: null, offerDeal: 'sale' }, null)
        .startsWith('🏠 ПРОДАЮ НЕДВИЖИМОСТЬ'));

    // Период только у аренды: «в месяц» у покупки — бессмыслица.
    check('у покупки бюджет без «в месяц»',
      buildLeadMessage({ ...lead, deal: 'buy', budget: '55000', currency: 'USD' }, null)
        .includes('💰 Бюджет: 55\u00A0000\u00A0$')
      && !buildLeadMessage({ ...lead, deal: 'buy', budget: '55000', currency: 'USD' }, null)
        .includes('/мес'));

    check('WhatsApp отмечается у телефона',
      buildLeadMessage({ ...lead, whatsapp: true }, null)
        .includes('📞 Контакт: 0509271203 ✅ WhatsApp'));

    check('без имени заявка всё равно подписана источником',
      buildLeadMessage({ ...lead, name: null }, null)
        .includes('👤 Оставил: Без имени · сайт liberterra.kg'));

    check('пустой бюджет не превращается в ноль',
      buildLeadMessage({ ...lead, budget: null }, null)
        .includes('💰 Бюджет: Не указан'));

    // -----------------------------------------------------------------
    // Обход здоровья: что молча сломалось
    // -----------------------------------------------------------------
    // Писалось по следам 2 декабря 2026: старый бот месяцами шумел
    // ошибками и держал токен, а узнали об этом по снимку экрана от
    // владельца, не от надзора. Проверка ловит ровно такие тихие поломки
    // — сайт отвечает исправно, а показывает или делает не то.
    //
    // Чего она НЕ умеет: поймать настоящее падение. Она выполняется
    // внутри того же Worker, и упавший Worker её не выполнит. Это
    // записано в самом модуле, чтобы её не принимали за то, чем она не
    // является.
    const hookAnswers = { url: siteUrl('/api/telegram/webhook'), updates: ['message', 'callback_query'] as string[] };
    process.env.TELEGRAM_BOT_TOKEN = 'тест-токен';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('api.telegram.org/')) {
        if (url.endsWith('/getMe')) {
          return new Response(JSON.stringify({ ok: true, result: { username: 'bot' } }));
        }
        if (url.endsWith('/getWebhookInfo')) {
          return new Response(JSON.stringify({
            ok: true,
            result: {
              url: hookAnswers.url,
              pending_update_count: 0,
              allowed_updates: hookAnswers.updates,
            },
          }));
        }
        return new Response('{"ok":true}');
      }
      return beforeStub(input, init);
    }) as typeof fetch;

    // Курс свежий, объявление опубликовано, обработчик наш — жалоб нет.
    await db.prepare(
      `insert or replace into fx_rates (code, som_per_unit, as_of, fetched_at)
       values ('USD', 87.45, ?, ?)`,
    ).bind(iso().slice(0, 10), iso()).run();
    const healthyObject = await addObjectRow(iso(), keeper);

    const healthy = await siteHealth();
    check('на здоровой площадке жалоб нет',
      healthy.problems.length === 0, healthy.problems.join(' | '));
    check('и отчёт называет, что именно проверено',
      healthy.checked.join(', ')
        === 'обработчик бота, каталог, курс Нацбанка, заявки на месте');

    // Пропажа принятых заявок. 3 декабря 2026 из шестнадцати принятых в
    // таблице нашлись три: тринадцать строк исчезли мимо приложения —
    // такого места в коде нет вовсе. Предотвратить это отсюда нельзя, у
    // кого ключи Cloudflare, у того и прямой доступ; заметить — можно.
    const lostId = crypto.randomUUID();
    await db.prepare(
      `insert into audit_log (entity_type, entity_id, action, actor_agent_id, diff, at)
       values ('requests', ?, 'insert', null, '{}', ?)`,
    ).bind(lostId, iso()).run();

    const afterLoss = await siteHealth();
    check('пропавшая заявка замечена',
      afterLoss.problems.some((p) => p.includes('ПРОПАЛИ ПРИНЯТЫЕ ЗАЯВКИ')));
    check('и тревога называет, сколько именно',
      afterLoss.problems.some((p) => p.includes('1 шт.')));

    // Старая пропажа не шумит вечно: она уже случилась, и повторять о ней
    // каждое утро — то же, что ежедневное «всё хорошо».
    await db.prepare(`update audit_log set at = ? where entity_id = ?`)
      .bind(ago(30), lostId).run();
    check('пропажа старше недели в тревогу не идёт',
      !(await siteHealth()).problems.some((p) => p.includes('ПРОПАЛИ')));

    // Заявка, которая на месте, тревоги не поднимает.
    await db.prepare(`update audit_log set at = ? where entity_id = ?`)
      .bind(iso(), lostId).run();
    await db.prepare(
      `insert into requests (id, phone, phone_normalized, status, created_at, updated_at)
       values (?, '0555 00 00 09', '555000009', 'new', ?, ?)`,
    ).bind(lostId, iso(), iso()).run();
    check('вернувшаяся на место заявка тревогу снимает',
      !(await siteHealth()).problems.some((p) => p.includes('ПРОПАЛИ')));

    // Обработчик сняли — та самая поломка 2 декабря.
    hookAnswers.url = '';
    check('снятый обработчик замечен',
      (await siteHealth()).problems.some((p) => p.includes('НЕ НАЗНАЧЕН')));

    // Обработчик увели на чужой адрес.
    hookAnswers.url = 'https://chuzhoy.example/api/telegram/webhook';
    check('уведённый на чужой адрес обработчик замечен',
      (await siteHealth()).problems.some((p) => p.includes('НЕ СЮДА')));

    // Обработчик наш, но нажатия не доходят: тихий отказ, который можно
    // обнаружить только нажав — или вот этой проверкой.
    hookAnswers.url = siteUrl('/api/telegram/webhook');
    hookAnswers.updates = ['message'];
    check('молчащие кнопки замечены',
      (await siteHealth()).problems.some((p) => p.includes('callback_query')));
    hookAnswers.updates = ['message', 'callback_query'];

    // Пустой каталог. Витрина при этом отвечает 200 и выглядит рабочей.
    await db.prepare(
      `update objects set publication_state = 'withdrawn' where publication_state = 'published'`,
    ).run();
    check('опустевший каталог замечен',
      (await siteHealth()).problems.some((p) => p.includes('НЕТ опубликованных')));
    await db.prepare(
      `update objects set publication_state = 'published' where id = ?`,
    ).bind(healthyObject).run();

    // Протухший курс. Страницу он не ломает — он даёт неверные ответы в
    // поиске, и это хуже поломки: поломку видно.
    await db.prepare(`update fx_rates set as_of = ? where code = 'USD'`)
      .bind(ago(10).slice(0, 10)).run();
    check('протухший курс замечен',
      (await siteHealth()).problems.some((p) => p.includes('не обновлялся')));

    await db.prepare(`delete from fx_rates where code = 'USD'`).run();
    check('отсутствие курса замечено',
      (await siteHealth()).problems.some((p) => p.includes('Курса доллара нет')));

    globalThis.fetch = beforeStub;
    delete (process.env as Record<string, string | undefined>).TELEGRAM_BOT_TOKEN;


    // -----------------------------------------------------------------
    // Threads: разбор постов, текст ответа, очередь и отправка
    //
    // Главное, что здесь проверяется, — что мы НЕ отвечаем там, где не
    // надо, и не отвечаем дважды. Ответ под чужим постом неотменяем, и
    // ошибка в разборе стоит не красного теста, а репутации аккаунта.
    // -----------------------------------------------------------------
    {
      const sale = classifyPost({ body: 'Продаю 2-комнатную квартиру в Бишкеке, мкр Восток-5, 65 кв.м, 72000 $' });
      check('пост о продаже квартиры берётся в работу', sale.relevant && sale.deal === 'sale');
      check('и вид объекта узнан', sale.kind === 'flat', String(sale.kind));
      check('и язык русский', sale.lang === 'ru', sale.lang);

      const ky = classifyPost({ body: 'Бишкекте батир арендага берилет, Жал, айына 25000 сом. Телефон жазыңыз' });
      check('кыргызский пост об аренде берётся в работу',
        ky.relevant && ky.deal === 'rent_out', `${ky.relevant} ${ky.deal}`);
      check('и язык кыргызский', ky.lang === 'ky', ky.lang);

      const kySale = classifyPost({ body: 'Үй сатылат, Ош шаары, 4 бөлмө, баасы келишим турунде болот' });
      check('«үй сатылат» — это продажа дома',
        kySale.relevant && kySale.deal === 'sale' && kySale.kind === 'house',
        `${kySale.deal} ${kySale.kind}`);

      // Число комнат — не объект. На этом разбор уже ошибался: «Үй
      // сатылат, 4 бөлмө» он принимал за продажу комнаты.
      const realRoom = classifyPost({ body: 'Сдаю комнату в центре Бишкека девушке, 8000 сом в месяц' });
      check('комнату, которую действительно сдают, узнаём',
        realRoom.kind === 'room' && realRoom.deal === 'rent_out', `${realRoom.kind} ${realRoom.deal}`);

      const buy = classifyPost({ body: 'Бишкектен батир сатып алам, 2 бөлмө, баасы 50000 доллардан ашпасын' });
      check('«сатып алам» — покупка, а не продажа', buy.deal === 'buy', buy.deal);

      const want = classifyPost({ body: 'Сниму квартиру в аренду на длительный срок, район Асанбай, до 30000 сом' });
      check('«сниму в аренду» — это не «сдаю»', want.deal === 'rent_want', want.deal);

      // Запросы поиска и разбор обязаны сходиться: по чему ищем, то и
      // должны узнавать. Эти три поста находятся кыргызскими запросами, и
      // раньше разбор отправлял их мимо — слова «жер» и «кыймылсыз мүлк»
      // он не знал.
      const land = classifyPost({ body: 'Бишкектин четинен жер сатылат, 8 сотых, суу, свет бар' });
      check('«жер сатылат» — продажа участка',
        land.relevant && land.kind === 'land' && land.deal === 'sale',
        `${land.kind} ${land.deal}`);

      const shop = classifyPost({ body: 'Дүкөн арендага берилет, Ошто, 40 кв.м, айына 30000 сом' });
      check('«дүкөн арендага берилет» — коммерческое в аренду',
        shop.relevant && shop.kind === 'commercial' && shop.deal === 'rent_out',
        `${shop.kind} ${shop.deal}`);

      const generic = classifyPost({ body: 'Кыймылсыз мүлк сатып алгым келет, Бишкектен, кеңеш керек' });
      check('общий объект тоже берётся, но без вида',
        generic.relevant && generic.kind === null, `${generic.relevant} ${generic.kind}`);
      check('и весит меньше названного объекта', generic.score < land.score,
        `${generic.score} < ${land.score}`);

      const ground = classifyPost({ body: 'Балдар жерде ойноп жатышат, абасы жакшы, баары сонун болот' });
      check('«жерде» из разговора в кандидаты не попадает', !ground.relevant, String(ground.reason));

      const car = classifyPost({ body: 'Продаю Камри 2015 года в идеальном состоянии, торг у капота, 14000 $' });
      check('объявление о машине не наше', !car.relevant && car.reason !== null, String(car.reason));

      const chat = classifyPost({ body: 'Квартира получилась красивая, спасибо мастерам за ремонт, всем советую' });
      check('разговор без намерения не наш', !chat.relevant, String(chat.reason));

      const rent_car = classifyPost({ body: 'Сдаю машину в аренду посуточно, дом в Бишкеке, звоните' });
      check('чужой рынок отсекается по слову', !rent_car.relevant, String(rent_car.reason));

      const mine = classifyPost(
        { body: 'Продаю квартиру в Бишкеке, 3 комнаты, 80000 $', author: 'liberterra_kg' },
        'liberterra_kg',
      );
      check('под своим постом не отвечаем', !mine.relevant, String(mine.reason));

      const short = classifyPost({ body: 'Квартира продаю' });
      check('слишком короткий пост не берём', !short.relevant, String(short.reason));

      check('язык узнаётся по особым буквам', postLang('Батирдин баасы канча болөт') === 'ky');
      check('русский не принимается за кыргызский',
        postLang('Продаю квартиру в центре города, недорого') === 'ru');

      // Текст ответа.
      const ruText = replyFor({ id: 'post-1', lang: 'ru', deal: 'sale' });
      check('в ответе есть ссылка на заявку', ruText.includes('/ru/request'), ruText);
      check('и ссылка на группу', ruText.includes('t.me/NedvizhimostKGZ'));
      check('ответ не длиннее предела площадки', ruText.length <= MAX_REPLY, String(ruText.length));

      const kyText = replyFor({ id: 'post-1', lang: 'ky', deal: 'rent_want' });
      check('кыргызскому посту — кыргызская страница заявки', kyText.includes('/ky/request'), kyText);
      check('и кыргызский текст, а не русский',
        ['беребиз', 'жазыңыз', 'Арыз', 'Салам'].some((w) => kyText.includes(w)), kyText);

      check('один и тот же пост получает один и тот же текст',
        replyFor({ id: 'post-1', lang: 'ru', deal: 'sale' }) === ruText);
      check('разным постам достаются разные варианты',
        new Set(['a', 'bb', 'ccc', 'dddd', 'eeeee', 'ffffff']
          .map((id) => replyFor({ id, lang: 'ru', deal: 'sale' }))).size > 1);

      check('продавцу и арендатору пишем разное',
        replyFor({ id: 'post-2', lang: 'ru', deal: 'sale' })
        !== replyFor({ id: 'post-2', lang: 'ru', deal: 'rent_want' }));

      // Вид объекта. Человеку, который ищет офис, нельзя предлагать «жильё»:
      // под таким постом это читается как рассылка не глядя.
      const office = replyFor({ id: 'post-3', lang: 'ru', deal: 'rent_want', kind: 'commercial' });
      check('помещению не предлагаем жильё и квартиру',
        !/жил[ьё]|квартир/i.test(office), office);
      check('а говорим про помещение', /помещен|аянт|площад/i.test(office), office);
      check('ссылки в ответе про помещение на месте',
        office.includes('/ru/request') && office.includes('t.me/NedvizhimostKGZ'), office);
      check('ответ про помещение не длиннее предела', office.length <= MAX_REPLY, String(office.length));
      check('жилью и помещению пишем разное',
        office !== replyFor({ id: 'post-3', lang: 'ru', deal: 'rent_want' }));

      const officeKy = replyFor({ id: 'post-3', lang: 'ky', deal: 'rent_want', kind: 'commercial' });
      check('кыргызскому посту про помещение — кыргызский текст',
        officeKy.includes('/ky/request')
        && ['беребиз', 'жазыңыз', 'Арыз', 'Салам'].some((w) => officeKy.includes(w)), officeKy);
      check('во всех заготовках про помещение есть обе ссылки',
        (['sale', 'buy', 'rent_out', 'rent_want', 'unknown'] as const).every((deal) =>
          (['ru', 'ky'] as const).every((lang) =>
            ['a', 'bb', 'ccc', 'dddd', 'eeeee', 'ffffff', 'ggggggg'].every((id) => {
              const t = replyFor({ id, lang, deal, kind: 'commercial' });
              return t.includes('/request') && t.includes('t.me/') && t.length <= MAX_REPLY;
            }))));

      // Очередь.
      const found = {
        id: 'th-1', body: 'Продаю квартиру в Бишкеке, 2 комнаты, мкр Джал, 68000 $',
        author: 'seller_one', permalink: 'https://threads.net/@seller_one/post/1',
        publishedAt: iso(),
      };
      check('найденный пост ложится в очередь', (await saveFoundPost(found, 'liberterra_kg')) === 'added');
      check('тот же пост второй раз не заводится',
        (await saveFoundPost(found, 'liberterra_kg')) === 'known');

      check('не наш пост ложится помеченным, а не в очередь',
        (await saveFoundPost({
          id: 'th-2', body: 'Продаю Камри 2015 года, срочно, торг у капота',
          author: 'carseller', permalink: null, publishedAt: iso(),
        }, 'liberterra_kg')) === 'skipped');

      const queue1 = await queuedPosts(10);
      check('в очереди только подходящий пост',
        queue1.length === 1 && queue1[0].id === 'th-1', String(queue1.length));
      check('и у него готов текст ответа', Boolean(queue1[0].reply_text));

      // Выдержка по автору: ответили одному посту — второй пост того же
      // человека в очередь не идёт.
      await saveFoundPost({
        id: 'th-3', body: 'Сдаю квартиру в Бишкеке, район Тунгуч, 30000 сом в месяц',
        author: 'seller_one', permalink: null, publishedAt: iso(),
      }, 'liberterra_kg');
      await db.prepare(`update threads_posts set state = 'replied', reply_id = 'r1', replied_at = ? where id = 'th-1'`)
        .bind(iso()).run();

      const queue2 = await queuedPosts(10);
      check('второму посту того же автора мы не отвечаем',
        !queue2.some((p) => p.id === 'th-3'), queue2.map((p) => p.id).join(','));

      await db.prepare(`update threads_posts set replied_at = ? where id = 'th-1'`)
        .bind(ago(30)).run();
      const queue3 = await queuedPosts(10);
      check('через две недели автор снова доступен',
        queue3.some((p) => p.id === 'th-3'), queue3.map((p) => p.id).join(','));

      check('дважды отвеченным пост не станет', (await markReplied('th-1', 'r2')) === false);

      await markFailed('th-3', 'Threads: нет права на ответ');
      const failed = await db.prepare(`select state, reason from threads_posts where id = 'th-3'`)
        .first<{ state: string; reason: string }>();
      check('сорвавшаяся попытка помечена с причиной',
        failed?.state === 'failed' && failed.reason.includes('нет права'), JSON.stringify(failed));

      await requeuePost('th-3');
      check('сорвавшееся возвращается в очередь руками',
        (await queuedPosts(10)).some((p) => p.id === 'th-3'));

      // Правка текста руками: заготовка знает про пост только вид сделки
      // и вид объекта, а под постом читают ответ целиком.
      {
        const own = 'Здравствуйте! Видел, что вы ищете офис под съёмку — напишите метраж.';
        await editReply('th-3', `  ${own}  `);
        const edited = await db.prepare(`select state, reply_text from threads_posts where id = 'th-3'`)
          .first<{ state: string; reply_text: string }>();
        check('поправленный текст сохраняется и остаётся в очереди',
          edited?.state === 'queued' && edited.reply_text === own, JSON.stringify(edited));

        await throws('пустой ответ не сохраняется',
          () => editReply('th-3', '   '), Conflict);
        await throws('и слишком длинный тоже',
          () => editReply('th-3', 'я'.repeat(MAX_REPLY + 1)), Conflict);

        const kept = await db.prepare(`select reply_text from threads_posts where id = 'th-3'`)
          .first<{ reply_text: string }>();
        check('после отказа в базе остаётся прежний текст', kept?.reply_text === own, JSON.stringify(kept));

        await throws('у отправленного ответа текст не переписывается',
          () => editReply('th-1', 'поздняя правка'), Conflict);
      }

      await skipPost('th-3');
      check('снятое руками в очередь не возвращается само',
        !(await queuedPosts(10)).some((p) => p.id === 'th-3'));

      // Подключение аккаунта и отправка — с подменой сети. Проверяется
      // порядок шагов (контейнер, потом публикация) и то, что состояние в
      // базе меняется по ответу площадки, а не до него.
      const calls: string[] = [];
      const before = globalThis.fetch;
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input instanceof Request ? input.url : input);
        const body = typeof init?.body === 'string' ? init.body : '';
        // В журнал подмены кладём ПУТЬ и имена переданных полей, а не
        // первые байты тела: текст ответа длинный, и обрезанное тело
        // прятало бы ровно то поле, из-за которого ответ и становится
        // ответом, — reply_to_id.
        const fields = body ? [...new URLSearchParams(body).keys()].join(',') : '';
        calls.push(url.split('?')[0] + (fields ? ` | ${fields}` : ''));

        const json = (data: unknown) => new Response(JSON.stringify(data), {
          status: 200, headers: { 'content-type': 'application/json' },
        });

        if (url.includes('keyword_search')) {
          return json({ data: [{
            id: 'th-10', text: 'Куплю квартиру в Бишкеке, 2 комнаты, до 60000 $, рассмотрю варианты',
            username: 'buyer_one', permalink: 'https://threads.net/p/10', timestamp: iso(),
          }] });
        }
        if (url.includes('threads_publishing_limit')) {
          return json({ data: [{ reply_quota_usage: 3, reply_config: { quota_total: 1000 } }] });
        }
        if (url.includes('threads_publish')) return json({ id: 'reply-99' });
        if (url.endsWith('/threads')) return json({ id: 'container-99' });
        return json({ id: '777', username: 'liberterra_kg' });
      }) as typeof fetch;

      const connected = await connectThreads({ userId: '777', token: 'long-lived-token' });
      check('аккаунт подключается после проверки токена',
        connected.username === 'liberterra_kg', String(connected.username));

      const status = await threadsStatus();
      check('кабинет видит подключение', status.connected && status.username === 'liberterra_kg');
      check('и самостоятельная отправка по умолчанию выключена', status.autopost === false);
      check('токен в кабинет не отдаётся',
        !Object.prototype.hasOwnProperty.call(status, 'access_token'));

      const held = await publishQueued();
      check('с выключенным переключателем расписание никому не пишет',
        held.replied === 0 && held.held !== null, String(held.held));

      // Права токена: три запроса разом. Забытое право молчит до того дня,
      // когда в него упрётся работа, — список спрашивает обо всех сразу.
      const allRights = await checkRights();
      check('права проверяются списком из трёх',
        allRights.length === 3 && allRights.every((r) => r.ok),
        JSON.stringify(allRights));

      // Та же проверка, когда площадка отказывает в поиске: остальные два
      // права при этом обязаны остаться зелёными, иначе список не помогает
      // понять, что именно забыли.
      const okFetch = globalThis.fetch;
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.includes('keyword_search')) {
          return new Response(
            JSON.stringify({ error: { message: 'Application does not have permission for this action' } }),
            { status: 400, headers: { 'content-type': 'application/json' } },
          );
        }
        return okFetch(input, init);
      }) as typeof fetch;

      const partial = await checkRights();
      check('отказ в поиске не красит остальные права',
        partial[0].ok && partial[1].ok && !partial[2].ok, JSON.stringify(partial));
      check('и отказ площадки показан её же словами',
        partial[2].detail.includes('does not have permission'), partial[2].detail);
      globalThis.fetch = okFetch;

      // Проверка поиска: отличает «право не одобрено» от «никто не писал».
      const probeMine = await probeThreads('квартира');
      check('проверка поиска видит, что нашлись только свои посты',
        probeMine.count === 1 && probeMine.mineOnly === false, JSON.stringify(probeMine));

      // Тот же вопрос, но площадка отдаёт только наш собственный пост —
      // именно так выглядит неодобренное право на поиск по чужим постам.
      const realFetch = globalThis.fetch;
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.includes('keyword_search')) {
          return new Response(JSON.stringify({ data: [{
            id: 'th-own', text: 'Продаю квартиру в Бишкеке от агентства, 3 комнаты',
            username: 'liberterra_kg', permalink: null, timestamp: iso(),
          }] }), { status: 200, headers: { 'content-type': 'application/json' } });
        }
        return realFetch(input, init);
      }) as typeof fetch;

      const probeOwn = await probeThreads('квартира');
      check('и отличает выдачу, где все посты наши собственные',
        probeOwn.count === 1 && probeOwn.mineOnly === true, JSON.stringify(probeOwn));
      globalThis.fetch = realFetch;

      const scan = await scanThreads();
      // Поиск шлёт по запросу на каждое ключевое слово, и подмена отдаёт
      // на каждый один и тот же пост. Значит в очередь он должен попасть
      // ОДИН раз, а остальные тринадцать выдач — узнаться как уже
      // известные. Это и есть защита от повторного ответа.
      check('поиск складывает найденное в очередь один раз',
        scan.seen === scan.queries && scan.queued === 1 && scan.known === scan.queries - 1,
        JSON.stringify({ seen: scan.seen, queued: scan.queued, known: scan.known, q: scan.queries }));

      await setThreadsAutopost(true);
      const sent = await publishQueued({ limit: 1 });
      check('включённое расписание отправляет ответ', sent.replied === 1, JSON.stringify(sent));
      check('ответ шлётся в два шага: заготовка и публикация',
        calls.some((c) => c.includes('/threads |') && c.includes('reply_to_id'))
        && calls.some((c) => c.includes('threads_publish | creation_id')),
        calls.join(' ;; '));

      const after = await db.prepare(
        `select state, reply_id from threads_posts where state = 'replied' and reply_id = 'reply-99'`,
      ).first<{ state: string }>();
      check('отправленное помечено в базе', after?.state === 'replied');

      check('суточный счётчик считает отправленное', (await repliedLastDay()) >= 1);

      const counts = await threadsCounts();
      check('кабинет считает очередь и отправленное',
        counts.replied >= 1 && counts.skipped >= 1, JSON.stringify(counts));

      // Отказ площадки не теряется: он ложится в строку и виден в кабинете.
      // Для проверки нужен пост в очереди — предыдущие уже разобраны.
      await saveFoundPost({
        id: 'th-20', body: 'Продаю участок 6 соток в Бишкеке, Ак-Орго, 42000 $, документы готовы',
        author: 'land_owner', permalink: null, publishedAt: iso(),
      }, 'liberterra_kg');

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.endsWith('/threads')) {
          return new Response(
            JSON.stringify({ error: { message: 'Unsupported post request', code: 100 } }),
            { status: 400, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ id: '777', username: 'liberterra_kg' }), {
          status: 200, headers: { 'content-type': 'application/json' },
        });
      }) as typeof fetch;

      const rest = await queuedPosts(1);
      if (rest.length) {
        const refused = await publishOne(rest[0].id);
        check('отказ площадки передаётся словами площадки',
          typeof refused === 'string' && refused.includes('Unsupported post request'), String(refused));
        const row = await db.prepare('select state, reason from threads_posts where id = ?')
          .bind(rest[0].id).first<{ state: string; reason: string }>();
        check('и остаётся в базе, а не теряется',
          row?.state === 'failed' && row.reason.includes('Unsupported'), JSON.stringify(row));
      } else {
        check('в очереди остался пост для проверки отказа', false, 'очередь пуста');
      }

      // --- Разведка публичной страницы --------------------------------
      //
      // Проверка только читает, но читает НАШИМ сервером, поэтому первое,
      // что должно быть проверено, — что чужой адрес в поле не уведёт его
      // куда попало.
      {
        check('чужой адрес проверка не берёт',
          allowedPeekUrl('https://example.com/x') === null
          && allowedPeekUrl('http://threads.com/x') === null
          && allowedPeekUrl('https://threads.com.evil.net/x') === null
          && allowedPeekUrl('не адрес') === null);
        check('а threads.com и его поддомены — берёт',
          allowedPeekUrl('https://www.threads.com/search?q=офис') !== null
          && allowedPeekUrl('https://threads.net/@kto/post/ABC') !== null);

        const refused = await peekPage('https://example.com/');
        check('и говорит об этом словами, а не молчит',
          refused.error !== null && refused.status === 0, JSON.stringify(refused));

        globalThis.fetch = (async () => new Response(
          '<html><body><script>{"text":"Ищу квартиру в Бишкеке, 2 комнаты, до 500 долларов"}</script></body></html>',
          { status: 200, headers: { 'content-type': 'text/html' } },
        )) as typeof fetch;
        const full = await peekPage('https://www.threads.com/search?q=офис');
        check('в странице с текстами проверка их находит',
          full.texts === 1 && (full.sample ?? '').startsWith('Ищу квартиру'), JSON.stringify(full));

        globalThis.fetch = (async () => new Response(
          '<html><body><div id="root"></div><a href="/accounts/login">Log in or sign up</a></body></html>',
          { status: 200, headers: { 'content-type': 'text/html' } },
        )) as typeof fetch;
        const shell = await peekPage('https://www.threads.com/search?q=офис');
        check('а в пустой оболочке видит пустоту и просьбу войти',
          shell.texts === 0 && shell.login, JSON.stringify(shell));
      }

      // --- Подключение через окно авторизации -------------------------
      //
      // Проверяется то, из-за чего всё и затевалось: права просятся
      // списком, а не по одному, и чужой возврат аккаунт не подменяет.
      const link = authorizeUrl({
        appId: '123', redirectUri: `https://liberterra.kg${CALLBACK_PATH}`,
        state: 'abc', withSearch: true,
      });
      check('окно авторизации просит все права разом',
        link.includes('threads_content_publish') && link.includes('threads_manage_replies')
        && link.includes(SEARCH_SCOPE) && link.includes('response_type=code'), link);
      check('и без права на поиск, когда галочка снята',
        !authorizeUrl({
          appId: '123', redirectUri: 'https://x/y', state: 'abc', withSearch: false,
        }).includes(SEARCH_SCOPE));

      const jarValue = writeOauthCookie({ appId: '123', appSecret: 'shh', state: 'st-1' });
      check('память между формой и возвратом читается обратно',
        readOauthCookie(jarValue)?.state === 'st-1');
      check('испорченная память — не исключение, а отказ',
        readOauthCookie('не-base64') === null && readOauthCookie(null) === null);

      // Возврат с чужой меткой ничего не записывает.
      setCookie(OAUTH_COOKIE, jarValue);
      const foreign = await threadsCallback(
        new Request('https://liberterra.kg/api/threads/callback?code=c1&state=ДРУГАЯ'),
      );
      check('возврат с чужой меткой отвергается',
        foreign.status === 303 && (foreign.headers.get('location') ?? '').includes('%D0%BC%D0%B5%D1%82%D0%BA%D0%B0'),
        `${foreign.status} ${foreign.headers.get('location')}`);

      // Удачный возврат: код → короткий токен → долгий → запись.
      const steps: string[] = [];
      let sentRedirect = '';
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input instanceof Request ? input.url : input);
        steps.push(url.split('?')[0]);
        if (url.includes('/oauth/access_token') && init?.body instanceof FormData) {
          sentRedirect = String(init.body.get('redirect_uri') ?? '');
        }
        const json = (d: unknown) => new Response(JSON.stringify(d), {
          status: 200, headers: { 'content-type': 'application/json' },
        });
        if (url.includes('/oauth/access_token')) return json({ access_token: 'short-1', user_id: 999 });
        if (url.includes('/access_token')) return json({ access_token: 'long-1', expires_in: 5183944 });
        return json({ id: '999', username: 'liberterra_kg' });
      }) as typeof fetch;

      setCookie(OAUTH_COOKIE, jarValue);
      const good = await threadsCallback(
        new Request('https://liberterra.kg/api/threads/callback?code=c1&state=st-1'),
      );
      check('удачный возврат ведёт обратно в кабинет', good.status === 303);
      // В кабинете адрес сохранён с чертой — иначе форма не сохраняется, —
      // а площадка сверяет его посимвольно. Отдаём ровно записанный вид.
      check('адрес возврата с косой чертой на конце', CALLBACK_PATH.endsWith('/'), CALLBACK_PATH);
      check('и обмен кода отдаёт площадке тот же адрес',
        sentRedirect.endsWith(CALLBACK_PATH), sentRedirect);
      // Профиль спрашивается через `/me`: id из выдачи токена площадка
      // у себя не всегда находит, а «тот, чей токен» — находит всегда.
      check('и проходит три шага: код, долгий токен, профиль через /me',
        steps.some((u) => u.endsWith('/oauth/access_token'))
        && steps.some((u) => u.endsWith('/access_token') && !u.includes('oauth'))
        && steps.some((u) => u.endsWith('/me')), steps.join(' ;; '));

      const stored = await db.prepare('select user_id, username from threads_account where singleton = 1')
        .first<{ user_id: string; username: string }>();
      check('доступ записан тем аккаунтом, который назвала площадка',
        stored?.user_id === '999' && stored.username === 'liberterra_kg', JSON.stringify(stored));

      globalThis.fetch = before;
      await setThreadsAutopost(false);

      // --- Пост, добавленный руками -----------------------------------
      //
      // Обход поиска, пока право на чужие посты не одобрено. Проверяется
      // то, ради чего он сделан: пост ложится в очередь с готовым
      // ответом, а отказ площадки не теряет вписанный человеком текст.
      check('ссылка разбирается на автора и код',
        readPostLink('https://www.threads.com/@someone/post/AbC123').code === 'AbC123'
        && readPostLink('https://www.threads.com/@someone/post/AbC123').author === 'someone');
      check('числовая ссылка даёт готовый id',
        readPostLink('https://www.threads.com/@someone/post/778899').id === '778899');
      check('голое число — тоже id', readPostLink('778899').id === '778899');
      // Намерение — по тому слову, что в тексте раньше.
      {
        const office = classifyPost({
          body: 'Ищу офис для нашей команды. Хотелось бы найти уютное место, где можно '
            + 'спокойно работать, проводить встречи и снимать контент. Может, здесь есть '
            + 'владельцы офисов или коворкингов?',
          author: 'baya.main',
        }, 'liberterra_kg');
        check('«ищу офис» — это объявление, и это поиск помещения',
          office.relevant && office.deal === 'rent_want' && office.kind === 'commercial',
          JSON.stringify(office));

        const sale = classifyPost({
          body: 'Продаю 2-комнатную квартиру в Бишкеке, 55000$. Ищу серьёзного покупателя.',
          author: 'seller',
        }, 'liberterra_kg');
        check('«продаю… ищу покупателя» остаётся продажей',
          sale.relevant && sale.deal === 'sale', JSON.stringify(sale));

        const buy = classifyPost({
          body: 'Ищу купить дом в Бишкеке, рассмотрю варианты', author: 'buyer',
        }, 'liberterra_kg');
        check('«ищу купить» — покупка, а не поиск аренды',
          buy.deal === 'buy', JSON.stringify(buy));

        const job = classifyPost({
          body: 'Ищу работу, рассмотрю предложения', author: 'someone',
        }, 'liberterra_kg');
        check('«ищу работу» объявлением о недвижимости не становится', !job.relevant);
      }

      check('короткая ссылка «Поделиться» сама по себе поста не называет',
        readPostLink('https://www.threads.com/share/E0fzSl').id === null
        && readPostLink('https://www.threads.com/share/E0fzSl').code === null);
      check('из бессмысленной строки ничего не берётся',
        readPostLink('просто текст').id === null && readPostLink('просто текст').code === null);

      globalThis.fetch = (async () => new Response(JSON.stringify({
        id: '555', text: 'Продаю 2-комнатную квартиру в Бишкеке, 55000$',
        username: 'seller_kg', permalink: 'https://www.threads.com/@seller_kg/post/zz', timestamp: '2026-12-03T10:00:00+0000',
      }), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;

      const byHand = await addPostByHand({ ref: 'https://www.threads.com/@seller_kg/post/555' });
      check('пост по ссылке ложится в очередь', byHand.state === 'added' && byHand.note === null, JSON.stringify(byHand));

      const handRow = await db.prepare('select state, reply_text, author from threads_posts where id = ?')
        .bind('555').first<{ state: string; reply_text: string; author: string }>();
      check('и с готовым текстом ответа от нужного автора',
        handRow?.state === 'queued' && Boolean(handRow.reply_text) && handRow.author === 'seller_kg',
        JSON.stringify(handRow));

      check('повторная ссылка ничего не переписывает',
        (await addPostByHand({ ref: '555' })).state === 'known');

      // Короткая ссылка разворачивается переходом: площадка отвечает
      // настоящим адресом поста, и дальше всё как с обычной ссылкой.
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.includes('/share/')) {
          return new Response('<html></html>', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          });
        }
        return new Response(JSON.stringify({
          id: '661', text: 'Сдаю офис в центре Бишкека, 40 кв.м',
          username: 'office_kg', permalink: 'https://www.threads.com/@office_kg/post/qq',
          timestamp: '2026-12-03T09:00:00+0000',
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }) as typeof fetch;

      let shareFailed = '';
      try {
        await addPostByHand({ ref: 'https://www.threads.com/share/E0fzSl' });
      } catch (e) {
        shareFailed = e instanceof Error ? e.message : String(e);
      }
      check('короткая ссылка, которая никуда не ведёт, даёт понятный отказ',
        shareFailed.includes('скопируйте адрес'), shareFailed);


      // Пропущенный пост разбирается заново: разбор меняется, и вчерашнее
      // «не объявление» не должно оставаться мёртвой строкой навсегда.
      {
        globalThis.fetch = (async () => new Response(JSON.stringify({
          error: { message: 'Object with ID does not exist' },
        }), { status: 400, headers: { 'content-type': 'application/json' } })) as typeof fetch;

        const link = 'https://www.threads.com/@teamlead/post/DgfZb4aCCaw';
        const first = await addPostByHand({ ref: link, body: 'Просто мысли о жизни' });
        check('пост не об объявлении в очередь не идёт', first.state === 'skipped', JSON.stringify(first));

        const second = await addPostByHand({ ref: link, body: 'Ищу офис для команды в Бишкеке' });
        check('и разбирается заново, когда текст уточнили',
          second.state === 'added', JSON.stringify(second));

        const row = await db.prepare(
          'select state, deal, kind, by_hand, reply_text from threads_posts where id = ?',
        )
          .bind('DgfZb4aCCaw')
          .first<{ state: string; deal: string; kind: string; by_hand: number; reply_text: string }>();
        check('и ложится в очередь как поиск помещения, с готовым ответом',
          row?.state === 'queued' && row.deal === 'rent_want' && row.kind === 'commercial'
          && Boolean(row.reply_text), JSON.stringify(row));
        // Площадка такой пост своим id не называла, значит отвечать под
        // ним придётся руками — и отправка не должна его брать.
        check('и помечен как «ответ руками»', row?.by_hand === 1, JSON.stringify(row?.by_hand));
        check('отправка такой пост в прогон не берёт',
          !(await queuedPosts(50)).some((p) => p.id === 'DgfZb4aCCaw'));
        check('а в кабинете он виден', (await threadsQueue(50)).some((p) => p.id === 'DgfZb4aCCaw'));

        const byHandRefusal = await publishOne('DgfZb4aCCaw');
        check('нажатие «Ответить» объясняет, почему ответ ставится руками',
          typeof byHandRefusal === 'string' && byHandRefusal.includes('ссылкой')
          && byHandRefusal.includes('отправьте ответ сами'), String(byHandRefusal));

        await markRepliedByHand('DgfZb4aCCaw');
        const byHandDone = await db.prepare('select state, reason, replied_at from threads_posts where id = ?')
          .bind('DgfZb4aCCaw').first<{ state: string; reason: string; replied_at: string }>();
        check('отметка «я ответил» закрывает пост',
          byHandDone?.state === 'replied' && Boolean(byHandDone.replied_at)
          && byHandDone.reason === 'отвечено руками', JSON.stringify(byHandDone));
        check('и ответ в очереди — про помещение, а не про жильё',
          Boolean(row?.reply_text) && !/жил[ьё]|квартир/i.test(row!.reply_text)
          && /помещен|площад|метраж|офис/i.test(row!.reply_text), String(row?.reply_text));
      }

      // Площадка отказала в чужом посте: текст, вписанный руками, спасает дело.
      globalThis.fetch = (async () => new Response(JSON.stringify({
        error: { message: 'Object with ID does not exist' },
      }), { status: 400, headers: { 'content-type': 'application/json' } })) as typeof fetch;

      const typed = await addPostByHand({
        ref: 'https://www.threads.com/@other/post/777',
        body: 'Батир арендага берилет, Бишкек, 2 бөлмө',
      });
      check('отказ площадки не мешает, когда текст вписан',
        typed.state === 'added' && Boolean(typed.note), JSON.stringify(typed));

      const kyRow = await db.prepare('select lang, reply_text from threads_posts where id = ?')
        .bind('777').first<{ lang: string; reply_text: string }>();
      check('и ответ на вписанный кыргызский текст — по-кыргызски',
        kyRow?.lang === 'ky' && Boolean(kyRow.reply_text), JSON.stringify(kyRow));

      let refused = '';
      try {
        await addPostByHand({ ref: 'https://www.threads.com/@other/post/888' });
      } catch (e) {
        refused = e instanceof Error ? e.message : String(e);
      }
      check('без текста и без ответа площадки — отказ, а не пустая строка в очереди',
        refused.includes('Object with ID'), refused);

      // --- Неясный исход отправки -------------------------------------
      //
      // Площадка приняла заготовку ответа и замолчала. Ответ мог
      // появиться под постом, а мог и нет: повтор поставил бы второй,
      // поэтому из этого состояния дороги в очередь нет, пока человек не
      // посмотрит пост глазами.
      await saveFoundPost({
        id: 'th-unclear', body: 'Продаю 3-комнатную квартиру в Бишкеке, 70000$',
        author: 'seller_x', permalink: null, publishedAt: null,
      }, 'liberterra_kg');

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input instanceof Request ? input.url : input);
        const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), {
          status, headers: { 'content-type': 'application/json' },
        });
        // Заготовка создаётся, а подтверждение не приходит.
        if (url.includes('/threads_publish')) return json({}, 200);
        if (url.endsWith('/threads')) return json({ id: 'draft-1' });
        return json({ id: '999', username: 'liberterra_kg' });
      }) as typeof fetch;

      const murky = await publishOne('th-unclear');
      check('неясный исход не считается отправкой', typeof murky === 'string', JSON.stringify(murky));

      // Отказ «неверный reply_to_id» объясняется, а не пересказывается:
      // человек видел живую ссылку на пост и без объяснения решит, что
      // сломались мы.
      {
        await saveFoundPost({
          id: '4044062857556928176', body: 'Ищу офис для команды в Бишкеке, 60 кв м',
          author: 'baya', permalink: 'https://threads.com/@baya/post/DgfZb4aCCaw',
          publishedAt: null,
        }, 'liberterra_kg');

        globalThis.fetch = (async (input: RequestInfo | URL) => {
          const url = String(input instanceof Request ? input.url : input);
          const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), {
            status, headers: { 'content-type': 'application/json' },
          });
          if (url.endsWith('/threads')) {
            return json({ error: { message: 'Param reply_to_id is not a valid threads_media ID' } }, 400);
          }
          return json({ id: '999', username: 'liberterra_kg' });
        }) as typeof fetch;

        const refusal = await publishOne('4044062857556928176');
        check('отказ по id объясняет, откуда взялся id',
          typeof refusal === 'string'
          && refusal.includes('4044062857556928176')
          && refusal.includes('короткого кода ссылки'), JSON.stringify(refusal));
      }

      const murkyRow = await db.prepare('select state from threads_posts where id = ?')
        .bind('th-unclear').first<{ state: string }>();
      check('и ложится в своё состояние, а не в failed',
        murkyRow?.state === 'unclear', JSON.stringify(murkyRow));

      let backRefused = '';
      try {
        await requeuePost('th-unclear');
      } catch (e) {
        backRefused = e instanceof Error ? e.message : String(e);
      }
      check('вернуть такой пост в очередь нельзя', backRefused.length > 0, backRefused);

      await resolveUnclear('th-unclear', false);
      check('а после «ответа нет» — можно, и он снова в очереди',
        (await db.prepare('select state from threads_posts where id = ?')
          .bind('th-unclear').first<{ state: string }>())?.state === 'queued');

      await markUnclear('th-unclear', 'снова неясно');
      await resolveUnclear('th-unclear', true);
      check('а после «ответ стоит» — считается отправленным',
        (await db.prepare('select state from threads_posts where id = ?')
          .bind('th-unclear').first<{ state: string }>())?.state === 'replied');

      // --- Чужой аккаунт останавливает отправку ------------------------
      //
      // Токен живёт в базе и может оказаться выданным другому аккаунту.
      // Ответ уходит неотменяемо и от чьего-то имени, поэтому перед
      // отправкой спрашиваем площадку, кому принадлежит токен.
      await saveFoundPost({
        id: 'th-other', body: 'Сдаю квартиру в Бишкеке, 30000 сом',
        author: 'landlord_x', permalink: null, publishedAt: null,
      }, 'liberterra_kg');

      globalThis.fetch = (async () => new Response(
        JSON.stringify({ id: '999', username: 'кто-то-другой' }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )) as typeof fetch;

      const stopped = await publishOne('th-other');
      check('отправка от чужого имени не состоится',
        typeof stopped === 'string' && stopped.includes('кто-то-другой'), JSON.stringify(stopped));
      check('и пост остаётся в очереди нетронутым',
        (await db.prepare('select state from threads_posts where id = ?')
          .bind('th-other').first<{ state: string }>())?.state === 'queued');

      // --- Токен в заголовке, а не в адресе ---------------------------
      let seenUrl = '';
      let seenAuth = '';
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        seenUrl = String(input instanceof Request ? input.url : input);
        const h = new Headers(init?.headers);
        seenAuth = h.get('authorization') ?? '';
        return new Response(JSON.stringify({ data: [] }), {
          status: 200, headers: { 'content-type': 'application/json' },
        });
      }) as typeof fetch;

      await searchThreads('секрет-токен', 'квартира');
      check('токен уходит заголовком', seenAuth === 'Bearer секрет-токен', seenAuth);
      check('и его нет в адресе запроса', !seenUrl.includes('секрет-токен'), seenUrl);

      // --- Один пост по разным ссылкам --------------------------------
      check('threads.net и threads.com дают один ключ',
        samePostKey('https://www.threads.net/@kto/post/AbC/') === samePostKey('https://threads.com/@kto/post/abc'),
        samePostKey('https://www.threads.net/@kto/post/AbC/'));
      check('метки перехода в ключ не попадают',
        samePostKey('https://threads.com/@kto/post/abc?utm_source=x') === 'https://threads.com/@kto/post/abc');
      check('не ссылка — пустой ключ', samePostKey('просто текст') === '');

      globalThis.fetch = before;
    }


    // -----------------------------------------------------------------
    // Параметры потребности: площадь, тип недвижимости, назначение
    //
    // Эти три поля заводятся ради отбора: по свободному тексту
    // отфильтровать нельзя, и автоподбору было нечем сравнивать
    // потребность с объектом. Значит проверяем именно то, от чего отбор
    // зависит: что значения доходят до базы целыми, что чужое значение
    // не записывается (по нему подбор молча не нашёл бы ничего) и что
    // перевёрнутые границы не проходят.
    // -----------------------------------------------------------------
    {
      await loginAs(db, anna);

      const client = await createContact({
        name: 'Параметров Клиент', phone: '0555 93 94 95',
      });

      const need = await createRequirement({
        contact_id: client.id, deal_type: 'sale',
        kinds: ['house', 'townhouse'],
        area_min: 120, area_max: 180,
        purpose: 'live',
      });

      check('типы недвижимости возвращаются массивом, а не строкой JSON',
        Array.isArray(need.kinds) && need.kinds.length === 2
          && need.kinds.includes('house') && need.kinds.includes('townhouse'),
        JSON.stringify(need.kinds));

      check('площадь и назначение сохраняются',
        need.area_min === 120 && need.area_max === 180 && need.purpose === 'live',
        `${need.area_min}–${need.area_max} ${need.purpose}`);

      // Карточка — отдельный запрос со своим списком колонок: он уже
      // однажды отставал от таблицы, и поля пропадали именно на экране.
      const card = await requirementCard(need.id);
      check('карточка отдаёт те же параметры, что и запись',
        card?.area_min === 120 && card?.purpose === 'live'
          && (card?.kinds ?? []).includes('townhouse'),
        JSON.stringify({ a: card?.area_min, p: card?.purpose, k: card?.kinds }));

      // Чужой код — не отказ, а пусто: он приходит опечаткой или старой
      // ссылкой, и терять из-за него потребность незачем. Но и записать
      // его нельзя: подбор по нему не нашёл бы ничего и промолчал.
      const junk = await createRequirement({
        contact_id: client.id, deal_type: 'sale',
        kinds: ['office', 'flat', 'flat'],
        purpose: 'что-нибудь',
      });
      check('тип вне словаря объектов отбрасывается, а остальные остаются',
        junk.kinds.length === 1 && junk.kinds[0] === 'flat',
        JSON.stringify(junk.kinds));
      check('назначение вне словаря даёт пусто, а не выдуманное значение',
        junk.purpose === null, String(junk.purpose));

      // Границы наоборот. Отказом, а не молчаливой перестановкой: это
      // агент, он увидит ошибку и поправит, а переставить его числа
      // местами значило бы решить за него.
      let areaRefused = '';
      try {
        await createRequirement({
          contact_id: client.id, deal_type: 'sale',
          area_min: 200, area_max: 100,
        });
      } catch (e) {
        areaRefused = e instanceof Error ? e.message : String(e);
      }
      check('площадь «от 200 до 100» не создаётся',
        areaRefused.includes('площади'), areaRefused || 'прошло без отказа');

      // Правка ОДНОЙ границы обязана считаться с той, что уже в базе:
      // иначе «от 300» поверх «до 180» прошло бы молча.
      let patchRefused = '';
      try {
        await updateRequirement(need.id, { area_min: 300 });
      } catch (e) {
        patchRefused = e instanceof Error ? e.message : String(e);
      }
      check('и правка одной границы сверяется с другой, уже записанной',
        patchRefused.includes('площади'), patchRefused || 'прошло без отказа');

      const kept = await requirementCard(need.id);
      check('после отказа прежняя площадь осталась нетронутой',
        kept?.area_min === 120 && kept?.area_max === 180,
        `${kept?.area_min}–${kept?.area_max}`);

      // Снять тип совсем — это пустой массив, и он должен записаться:
      // «подойдёт любой» — такой же осмысленный ответ, как список.
      const cleared = await updateRequirement(need.id, { kinds: [] });
      check('пустой список типов записывается, а не игнорируется',
        cleared.kinds.length === 0, JSON.stringify(cleared.kinds));

      // Валюта бюджета. По умолчанию доллар — так назначено большинство
      // цен на этом рынке, — но сом должен записываться как сом.
      check('по умолчанию бюджет в долларах',
        need.budget_currency === 'USD', need.budget_currency);
      const inSom = await updateRequirement(need.id, { budget_currency: 'KGS' });
      check('сом записывается',
        inSom.budget_currency === 'KGS', inSom.budget_currency);
      // Третья валюта в базу не попадает: сравнивать её всё равно нечем,
      // и молча принять её значило бы хранить непроверяемый бюджет.
      const otherCur = await updateRequirement(need.id, { budget_currency: 'EUR' });
      check('неизвестная валюта сводится к доллару, а не ложится в базу',
        otherCur.budget_currency === 'USD', otherCur.budget_currency);
    }

    // -----------------------------------------------------------------
    // Заявка с сайта → потребность: тип и поиск
    // -----------------------------------------------------------------
    {
      await loginAs(db, anna);

      const requestId = await submitRequest({
        phone: '0555 93 94 96', name: 'Переносов Клиент',
        deal: 'buy', housing_type: 'house', rooms: 4,
        budget_minor: 90_000_00, budget_currency: 'USD',
        wishes: 'ТЁПЛЫЙ гараж и Чүй рядом',
      });
      await takeRequest(requestId);
      await convertRequest(requestId);

      const row = await db.prepare(
        'select requirement_id from requests where id = ?',
      ).bind(requestId).first<{ requirement_id: string }>();
      const moved = row?.requirement_id
        ? await requirementCard(row.requirement_id) : null;

      check('перенос заявки заполняет тип недвижимости',
        (moved?.kinds ?? []).length === 1 && moved?.kinds[0] === 'house',
        JSON.stringify(moved?.kinds));

      // Поисковая колонка заполнялась только через форму кабинета, и
      // потребность, пришедшая с сайта, не находилась по своим же
      // пожеланиям — а это самый частый способ её завести.
      check('и поисковую колонку: потребность с сайта находится по пожеланиям',
        (await requirementList({ q: 'тёплый' })).rows
          .some((r) => r.id === row?.requirement_id),
        `искали «тёплый», id ${row?.requirement_id}`);

      check('кыргызская буква в пожеланиях тоже сведена',
        (await requirementList({ q: 'чуй' })).rows
          .some((r) => r.id === row?.requirement_id));

      // Валюта заявки доезжает до потребности. Раньше сомовый бюджет
      // становился долларовым, и потребность на 90 000 сом выглядела
      // запросом на 90 000 долларов — тихая ошибка в сто раз.
      const somRequestId = await submitRequest({
        phone: '0555 93 94 97', name: 'Сомов Клиент',
        deal: 'buy', housing_type: 'flat', rooms: 2,
        budget_minor: 8_700_000_00, budget_currency: 'KGS',
        wishes: 'бюджет в сомах',
      });
      await takeRequest(somRequestId);
      await convertRequest(somRequestId);
      const somRow = await db.prepare(
        'select requirement_id from requests where id = ?',
      ).bind(somRequestId).first<{ requirement_id: string }>();
      const somNeed = somRow?.requirement_id
        ? await requirementCard(somRow.requirement_id) : null;
      check('сомовая заявка становится сомовой потребностью',
        somNeed?.budget_currency === 'KGS' && somNeed?.budget_max === 8_700_000,
        `${somNeed?.budget_max} ${somNeed?.budget_currency}`);
    }

    // -----------------------------------------------------------------
    // Воронка предложения: этап объекта и мандат как единый источник
    // -----------------------------------------------------------------
    {
      const flat = await createObject({
        kind: 'flat', deal_type: 'rent', address: 'Воронка Предложения 1',
        price_minor: 50_000_00, owner_name: 'Собственник Воронки',
        owner_phone: '0700 90 80 70',
      });
      check('объект заводится на первом этапе',
        (await supplyList('rent')).find((o) => o.id === flat.id)?.stage === 'new');

      // Отбор на доске предложения: цена в своей валюте, площадь, вид, ведущий.
      const has = async (f: Parameters<typeof supplyList>[3]) =>
        (await supplyList('rent', 200, null, f)).some((o) => o.id === flat.id);
      const meNow = (await db.prepare(`select created_by_agent_id a from objects where id = ?`)
        .bind(flat.id).first<{ a: string }>())?.a ?? '';
      check('отбор по цене находит объект в своей валюте',
        await has({ priceFrom: 40_000, priceTo: 60_000, cur: 'USD' }));
      check('и не находит вне диапазона', !(await has({ priceFrom: 60_001, cur: 'USD' })));
      check('доллары с сомами не сравниваются', !(await has({ priceFrom: 1, cur: 'KGS' })));
      check('отбор по виду', await has({ kinds: ['flat'] }) && !(await has({ kinds: ['house'] })));
      check('отбор по ведущему', await has({ agentId: meNow }) && !(await has({ agentId: 'никто' })));

      await setObjectIntakeStage(flat.id, 'calling');
      await setObjectIntakeStage(flat.id, 'inspection');
      check('этап до договора двигается',
        (await supplyList('rent')).find((o) => o.id === flat.id)?.stage === 'inspection');

      await throws('чужой этап отклонён',
        () => setObjectIntakeStage(flat.id, 'bogus' as never), Invalid);
      await throws('потеря без причины отклонена',
        () => setObjectIntakeStage(flat.id, 'lost'), Invalid);

      // Мандат старше этапа объекта: с ним колонку определяет договор.
      await createMandate({ object_id: flat.id, kind: 'non_exclusive' });
      check('без подтверждения договора — «без договора»',
        (await supplyList('rent')).find((o) => o.id === flat.id)?.stage === 'no_contract');

      await throws('при активном мандате этап руками не ставится',
        () => setObjectIntakeStage(flat.id, 'calling'), Conflict);

      // Подтверждение идёт тем же путём, что и щелчок по полосе этапов,
      // а не правкой колонки мимо слоя доступа.
      await setObjectContractConfirmed(flat.id, true);
      check('подтверждённый договор поднимает этап',
        (await supplyList('rent')).find((o) => o.id === flat.id)?.stage === 'contract');

      const counts = await supplyStageCounts('rent');
      check('счёт по этапам считает тот же разбор',
        (counts.contract ?? 0) >= 1, JSON.stringify(counts));

      check('объект продажи в аренду не попадает',
        !(await supplyList('sale')).some((o) => o.id === flat.id));
    }

    // -----------------------------------------------------------------
    // Перенос собственников из Битрикса: разбор и запись
    // -----------------------------------------------------------------
    {
      const deals = [
        { id: '1', title: '86 кв.м Логвиненко/Фрунзе', contactId: 'c1' },
        { id: '2', title: '3х ком кв Киевская/Советская', contactId: 'c1' },
        { id: '3', title: '160 кв.м Чуй/Турусбекова', contactId: 'c2' },
        { id: '4', title: 'Офис № 10 ololoErkindik', contactId: 'c3' },
        { id: '5', title: 'Север (4 этаж) БЦ Victory', contactId: 'c3' },
        { id: '6', title: '50 кв.м Асанбай', contactId: 'c4' },
        { id: '7', title: 'Объект без контакта', contactId: null },
        { id: '8', title: '70 кв.м Матросова', contactId: 'c5' },
      ];
      const contacts = new Map([
        ['c1', { id: 'c1', name: 'Майрам эже', phone: '0700 81 17 60' }],
        ['c2', { id: 'c2', name: 'Без имени', phone: '+996555712210' }],
        ['c3', { id: 'c3', name: 'Сергей', phone: '705212442' }],
        ['c4', { id: 'c4', name: 'Автоконтакт 0500402350', phone: '' }],
        ['c5', { id: 'c5', name: '996779979493', phone: '0779979493' }],
      ]);
      const parsed = parseOwners(deals, contacts);
      const byPhone = (p: string) => parsed.owners.find((o) => o.phone === p);

      check('собственник склеивается по телефону, объекты копятся',
        byPhone('700811760')?.titles.length === 2,
        JSON.stringify(parsed.owners.map((o) => [o.phone, o.titles.length])));
      check('разные записи телефона дают один ключ',
        byPhone('555712210') !== undefined);
      check('безымянный с номером получает имя из номера',
        byPhone('555712210')?.name === 'Собственник 0555 712 210',
        byPhone('555712210')?.name);
      check('номер вместо имени тоже считается безымянным',
        byPhone('779979493')?.name.startsWith('Собственник') === true,
        byPhone('779979493')?.name);
      check('площади компании в справочник не идут',
        byPhone('705212442') === undefined && parsed.skippedInternal === 1);
      check('автоконтакт без телефона опознать нечем',
        parsed.skippedUnidentified === 1);
      check('сделка без контакта считается отдельно',
        parsed.skippedNoContact === 1);
      check('заметка перечисляет объекты',
        ownerNote(['А', 'Б']).includes('• А') && ownerNote([]).includes('не указаны'));

      const admin = await adminAgentId();
      check('администратор для переноса найден', typeof admin === 'string' && admin.length > 0);
      if (!admin) throw Error('нет администратора: дальше переносить некому');

      const before = await db.prepare('select count(*) as n from contacts')
        .first<{ n: number }>();
      const first = await importOwners(parsed.owners, admin, 'тест переноса');
      check('перенос создал всех разобранных',
        first.created === parsed.owners.length, JSON.stringify(first));

      const after = await db.prepare('select count(*) as n from contacts')
        .first<{ n: number }>();
      check('контактов стало больше ровно на столько же',
        (after?.n ?? 0) - (before?.n ?? 0) === first.created);

      const saved = await db.prepare(
        `select c.name, c.note, c.roles, p.phone_normalized
           from contacts c left join contact_phones p on p.contact_id = c.id
          where c.source = 'тест переноса' and p.phone_normalized = '700811760'`,
      ).first<{ name: string; note: string; roles: string; phone_normalized: string }>();
      check('у записи проставлены роль, телефон и заметка',
        saved?.name === 'Майрам эже' && saved?.roles === '["owner"]'
        && (saved?.note ?? '').includes('Логвиненко'),
        JSON.stringify(saved));

      // Главное свойство: повтор не плодит дублей и не падает на
      // уникальном индексе телефона.
      const second = await importOwners(parsed.owners, admin, 'тест переноса');
      check('повторный перенос ничего не создаёт',
        second.created === 0 && second.alreadyKnown === first.created,
        JSON.stringify(second));
    }

    // -----------------------------------------------------------------
    // Одно агентство: собственников видят все его агенты
    // -----------------------------------------------------------------
    // Объект ведёт один агент, собственника когда-то записал другой — и
    // ведущий видел «скрыт» у объекта, который сам продаёт. Собственник
    // открыт агентам того же агентства; клиент остаётся личным.
    {
      const colA = await seedAgent(db, 'agency-colleague-a');
      const colB = await seedAgent(db, 'agency-colleague-b');
      const outsider = await seedAgent(db, 'agency-outsider');
      const orgAdmin = await seedAgent(db, 'agency-admin', 'admin');

      await loginAs(db, colA);
      const agencyFlat = await createObject({
        kind: 'flat', deal_type: 'rent', address: 'Агентство, объект коллеги А',
        price_minor: 500_00, owner_name: 'Хозяин Агентства', owner_phone: '0700 41 41 41',
      });
      const clientOfA = await createContact({
        name: 'Клиент Коллеги', phone: '0700 42 42 42', roles: ['tenant'],
      });
      const ownerOfA = (await objectCard(agencyFlat.id))?.owner_contact_id ?? '';

      const hiddenFor = async (who: string) => {
        await loginAs(db, who);
        const card = await objectCard(agencyFlat.id);
        return card?.owner_name === null && card?.owner_phone === null
          && (await contactPhones(ownerOfA)).length === 0;
      };

      check('пока агентства нет, собственник коллеги скрыт', await hiddenFor(colB));

      // Заявить агентство мало: его заявляет сам агент, и без подтверждения
      // админа любой вписал бы чужое название и прочёл всю базу.
      await loginAs(db, colA);
      await setMyOrganization('Одно агентство');
      await loginAs(db, colB);
      await setMyOrganization('Одно агентство');
      check('оба заявили агентство, но не подтверждены — скрыт', await hiddenFor(colB));

      await loginAs(db, orgAdmin);
      await confirmAgentOrganization(colA, true);
      check('подтверждён только тот, кто ведёт контакт, — скрыт', await hiddenFor(colB));

      await loginAs(db, orgAdmin);
      await confirmAgentOrganization(colA, false);
      await confirmAgentOrganization(colB, true);
      check('подтверждён только смотрящий — скрыт', await hiddenFor(colB));

      await loginAs(db, orgAdmin);
      await confirmAgentOrganization(colA, true);

      await loginAs(db, colB);
      const shared = await objectCard(agencyFlat.id);
      check('агент того же агентства видит собственника и номер',
        shared?.owner_name === 'Хозяин Агентства' && shared?.owner_phone != null,
        JSON.stringify({ n: shared?.owner_name, p: shared?.owner_phone }));
      check('и в людях объекта',
        (await objectPeople(agencyFlat.id)).some((m) => m.name === 'Хозяин Агентства' && m.phone !== null));
      check('и телефоны на карточке контакта',
        (await contactPhones(ownerOfA)).length === 1 && (await contactCard(ownerOfA)) !== null);
      const lookup = await findContactByPhone('0700 41 41 41');
      check('и находит его по номеру, а не заводит второй раз',
        lookup.visible === true && lookup.contact_id === ownerOfA);

      // ТОЧНЫЙ АДРЕС — по тому же правилу, что собственник. По дому
      // собственник находится за вечер, и объект уходит мимо агентства.
      await loginAs(db, colA);
      await updateObject(agencyFlat.id, {
        landmark: 'Карла Маркса / Джантошева', zone: 'Джал',
      });

      await loginAs(db, colB);
      check('адрес открыт агенту того же агентства',
        (await objectCard(agencyFlat.id))?.address === 'Агентство, объект коллеги А');

      await loginAs(db, outsider);
      const seenByOutsider = await objectCard(agencyFlat.id);
      check('чужому агенту вместо адреса показан ориентир',
        seenByOutsider?.address === 'Карла Маркса / Джантошева',
        String(seenByOutsider?.address));

      await loginAs(db, colA);
      await updateObject(agencyFlat.id, { landmark: null });
      await loginAs(db, outsider);
      check('без ориентира чужому показан район, а не адрес',
        (await objectCard(agencyFlat.id))?.address === 'Джал');

      await loginAs(db, orgAdmin);
      check('админ видит точный адрес',
        (await objectCard(agencyFlat.id))?.address === 'Агентство, объект коллеги А');

      // ПЕРЕПИСКИ И СОГЛАСИЯ — то же правило агентства, что у адреса и
      // телефона собственника, и своя отдача с проверкой на каждом
      // обращении: ссылку на снимок перешлют так же легко, как любую.
      await loginAs(db, colA);
      const chat = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9, 9])]);

      // Вложения живут на ЗАПИСИ ЛЕНТЫ и видны ровно тем, кому видна она.
      const sharedNote = await createActivity({
        kind: 'note', entity_type: 'object', entity_id: agencyFlat.id,
        body: 'собственник согласился на эксклюзив',
      });
      check('запись ленты по умолчанию общая', sharedNote.is_shared === 1);

      const proof = await putProof('activity', sharedNote.id, chat, 'скрин переписки');
      check('вложение загружается к записи', proof.mime === 'image/jpeg');

      await loginAs(db, colB);
      const feedForColleague = await activityFeed('object', agencyFlat.id);
      check('коллега по агентству видит общую запись',
        feedForColleague.some((a) => a.id === sharedNote.id));
      check('и её вложение вместе с ней',
        (feedForColleague.find((a) => a.id === sharedNote.id)?.files ?? []).length === 1);
      check('и может открыть сам снимок', (await readProof(proof.id)) !== null);

      await loginAs(db, outsider);
      check('агенту ЧУЖОГО агентства записи не видно вовсе',
        !(await activityFeed('object', agencyFlat.id)).some((a) => a.id === sharedNote.id));
      await throws('и вложение ему не отдаётся',
        () => readProof(proof.id), Forbidden);

      // Личная запись: её не видит и свой коллега.
      await loginAs(db, colA);
      const privateNote = await createActivity({
        kind: 'note', entity_type: 'object', entity_id: agencyFlat.id,
        body: 'личная пометка', is_shared: false,
      });
      const privateFile = await putProof('activity', privateNote.id, chat);

      await loginAs(db, colB);
      check('личная запись коллеге не видна',
        !(await activityFeed('object', agencyFlat.id)).some((a) => a.id === privateNote.id));
      await throws('и её вложение тоже',
        () => readProof(privateFile.id), Forbidden);

      await loginAs(db, colA);
      await throws('не снимок не принимается',
        () => putProof('activity', sharedNote.id,
          new Blob([new TextEncoder().encode('просто текст')])), Invalid);

      await loginAs(db, colB);
      await throws('чужое вложение удалить нельзя',
        () => deleteProof(proof.id), Forbidden);

      await loginAs(db, colA);
      await deleteProof(proof.id);
      check('свой снимок автор удаляет, и он уходит из хранилища',
        (await readProof(proof.id)) === null);

      // Дальше блок продолжается от лица коллеги: вернём его, иначе
      // следующие проверки пройдут с правами админа и ничего не проверят.
      await loginAs(db, colB);
      const listed = (await contactList('хозяин агентства')).rows.find((c) => c.id === ownerOfA);
      check('в списке контактов он есть и помечен как чужой',
        listed !== undefined && listed.mine === false, JSON.stringify(listed ?? null));

      // Открыто чтение, а не правка.
      await throws('править собственника коллеги нельзя',
        () => updateContact(ownerOfA, { name: 'Переименован' }), Forbidden);

      // Клиент — личный: за него агенты одного агентства конкурируют.
      check('клиент коллеги остаётся закрытым',
        (await findContactByPhone('0700 42 42 42')).visible === false
        && (await contactCard(clientOfA.id)) === null
        && (await contactPhones(clientOfA.id)).length === 0);

      // Собственника коллеги можно привязать к своему объекту — раньше
      // здесь был отказ «номер уже записан у коллеги».
      const flatOfB = await createObject({
        kind: 'flat', deal_type: 'sale', address: 'Агентство, объект коллеги Б',
        price_minor: 90_000_00,
      });
      const linkedAgency = await addObjectContact(flatOfB.id, {
        name: 'как угодно', phone: '0700 41 41 41', role: 'owner',
      });
      check('собственник коллеги привязывается к своему объекту без второй записи',
        !linkedAgency.created && linkedAgency.contact_id === ownerOfA);

      check('агент со стороны по-прежнему не видит', await hiddenFor(outsider));

      // Частные агенты — это отсутствие агентства, а не одно общее.
      const loner = await seedAgent(db, 'agency-loner');
      check('двое без агентства друг друга не видят', await hiddenFor(loner));

      await loginAs(db, colB);
      await clearMyOrganization();
      check('ушёл из агентства — собственники коллег снова закрыты', await hiddenFor(colB));
    }

    // ПЕРЕНОС ЗВОНКОВ ИЗ БИТРИКСА.
    //
    // Разбор чужого журнала — то место, где ошибка не падает, а тихо
    // искажает: перепутанное направление или потерянный часовой пояс
    // выглядят правдоподобно и не проверяются ничем.
    {
      const row = {
        ID: '130642', PORTAL_USER_ID: '18', PHONE_NUMBER: '+996701711025',
        PORTAL_NUMBER: '+996705804402', CALL_TYPE: '1', CALL_DURATION: '82',
        CALL_START_DATE: '2026-12-08T11:22:13+03:00',
        CALL_RECORD_URL: 'https://example.invalid/a.mp3', CALL_FAILED_CODE: '200',
      };

      const call = bitrixToCall(row, 'Исмаилов Нурлан');
      check('звонок Битрикса разобран', call !== null);
      check('ключ переноса отличим от живого источника',
        call?.externalId === 'bx:130642');
      check('у Битрикса 1 — это исходящий', call?.direction === 'out');
      check('входящий с перенаправлением — тоже входящий',
        bitrixToCall({ ...row, CALL_TYPE: '3' })?.direction === 'in');
      check('неизвестное направление не выдаётся за входящий',
        bitrixToCall({ ...row, CALL_TYPE: '9' })?.direction === 'unknown');
      check('время приведено к UTC, а не записано со смещением',
        call?.startedAt === '2026-12-08T08:22:13.000Z', call?.startedAt);
      check('разговор длиной 82 секунды считается отвеченным',
        call?.answered === true && call?.duration === 82);
      check('нулевая длительность — не отвечен',
        bitrixToCall({ ...row, CALL_DURATION: '0' })?.answered === false);
      check('звонок без номера не запись, а мусор',
        bitrixToCall({ ...row, PHONE_NUMBER: '' }) === null);
      check('имя сотрудника попадает в «чей звонок»',
        call?.userAccount === 'Исмаилов Нурлан');
      check('без имени остаётся хотя бы номер сотрудника портала',
        bitrixToCall(row)?.userAccount === 'Битрикс 18');
    }

    // ВРЕМЯ ПО БИШКЕКУ, А НЕ ПО ГРИНВИЧУ.
    //
    // Страницы собирает воркер, у которого пояс UTC, и без явного
    // указания всё в кабинете уезжало на шесть часов назад. Ошибка
    // тихая: число на экране выглядит настоящим. Проверка держит пояс
    // на месте — звонок, начавшийся в 06:54 UTC, показывается как 12:54.
    {
      check(
        'время показывается по Бишкеку, а не по UTC',
        when('2026-12-01T06:54:26.000Z').includes('12:54'),
        when('2026-12-01T06:54:26.000Z'),
      );
      check(
        'пустое время не превращается в «1 января 1970»',
        when(null) === '' && whenDate('') === '',
      );
    }

    // ПЕРЕНЕСЁННЫЙ КОММЕНТАРИЙ НЕ ЛОЖИТСЯ ДВАЖДЫ.
    //
    // Перенос ленты Битрикса идёт окном и будет повторяться: по частям,
    // после сбоя, после уточнения сцепки. Защита — уникальный
    // external_id и `on conflict … do nothing`.
    //
    // Проверка написана после поломки на боевом: указатель по
    // external_id частичный (`where external_id is not null`), а SQLite
    // требует, чтобы цель `on conflict` повторяла и условие указателя.
    // Без него первый же прогон отвечал «ON CONFLICT clause does not
    // match any PRIMARY KEY or UNIQUE constraint» — и не записывал
    // ничего. Набор этого не ловил: запрос собирался только на боевом.
    {
      const boss = await seedAgent(db, 'перенос-админ', 'admin');
      await loginAs(db, boss);

      const contactId = crypto.randomUUID();
      await db.prepare(
        `insert into contacts (id, name, owner_agent_id, created_at, updated_at)
         values (?, 'Клиент переноса', ?, ?, ?)`,
      ).bind(contactId, boss, iso(), iso()).run();

      const reqId = crypto.randomUUID();
      await db.prepare(
        `insert into requirements (id, contact_id, deal_type, agent_id, created_at, updated_at)
         values (?, ?, 'rent', ?, ?, ?)`,
      ).bind(reqId, contactId, boss, iso(), iso()).run();

      const row = {
        externalId: 'bx:comment:777',
        entityType: 'requirement' as const,
        entityId: reqId,
        agentId: boss,
        body: 'Созвон в пятницу',
        createdAt: '2026-05-01T10:00:00Z',
      };

      const first = await saveComments([row]);
      const second = await saveComments([{ ...row, body: 'Созвон перенесён на понедельник' }]);
      const stored = await db.prepare(
        'select count(*) as n from activities where external_id = ?',
      ).bind(row.externalId).first<{ n: number }>();

      check('перенесённый комментарий записан', first === 1, String(first));
      check('повторный прогон не добавляет вторую запись', second === 0, String(second));
      check('в ленте он ровно один', stored?.n === 1, String(stored?.n));

      const seen = await db.prepare(
        'select kind, entity_type, is_shared, body from activities where external_id = ?',
      ).bind(row.externalId).first<{ kind: string; entity_type: string; is_shared: number; body: string }>();
      check('лёг заметкой на заявку и виден агентству',
        seen?.kind === 'note' && seen?.entity_type === 'requirement' && seen?.is_shared === 1,
        JSON.stringify(seen));

      // БОЛЬШЕ СОТНИ ЗНАЧЕНИЙ В ОДНОМ ЗАПРОСЕ D1 НЕ БЕРЁТ.
      //
      // Проверка написана после поломки на боевом: сверка по воронке
      // предложения спрашивает телефоны тысячами, запрос спрашивал их
      // по двести разом и отвечал «too many SQL variables». Ошибка
      // видна только на объёме — набор на трёх строках её не заметил
      // бы, поэтому здесь ровно столько номеров, сколько нужно, чтобы
      // предел перешагнуть.
      {
        const many: string[] = [];
        for (let i = 0; i < 120; i++) {
          const phone = `70012${String(i).padStart(4, '0')}`;
          many.push(phone);
          await db.prepare(
            `insert into contact_phones (id, contact_id, phone, phone_normalized, created_at)
             values (?, ?, ?, ?, ?)`,
          ).bind(crypto.randomUUID(), contactId, `+996${phone}`, phone, iso()).run();
        }
        const found = await contactsByPhone(many);
        check('сто двадцать номеров спрашиваются без падения',
          found.size === 120, String(found.size));
        check('и находят своего собственника',
          found.get(many[119])?.[0] === contactId, JSON.stringify(found.get(many[119])));
      }

      // Повторный прогон переписывает перенесённое: хозяин такой записи
      // в Битриксе, и уточнённый разбор должен до заявки доезжать.
      check('повторный прогон обновляет текст',
        seen?.body === 'Созвон перенесён на понедельник', String(seen?.body));
    }

    // --- Записка для своих -------------------------------------------------
    //
    // Знание агентства об объекте: код домофона, у кого ключ, о чём
    // договорились на словах. Видна по тому же правилу, что точный адрес,
    // и проверять надо прежде всего то, КОМУ ОНА НЕ ВИДНА: ошибка здесь
    // не ломает экран, она тихо отдаёт чужому агентству рабочую тайну.
    {
      await loginAs(db, anna);
      const obj = 'note-obj-1';
      await db.prepare(
        `insert into objects
           (id, kind, deal_type, address, city, zone, rooms, price_minor, currency,
            photos, search_text, publication_state, actual_at, created_by_agent_id,
            created_at, updated_at)
         values (?, 'flat', 'rent', 'Тыныстанова 99', 'Бишкек', 'Центр', 3, 192720_00,
                 'KGS', '[]', 'тыныстанова 99', 'draft', ?, ?, ?, ?)`,
      ).bind(obj, iso(), anna, iso(), iso()).run();
      await setObjectNote(obj, 'Код домофона 1234, ключ у соседа справа');

      check('свой объект — записка видна',
        (await objectCard(obj))?.private_note === 'Код домофона 1234, ключ у соседа справа');

      // Коллега по ПОДТВЕРЖДЁННОМУ агентству: видит.
      const mate = await seedAgent(db, 'note-mate');
      await db.prepare(
        `update agents set organization_id = (select organization_id from agents where id = ?),
                           org_confirmed = 1 where id = ?`,
      ).bind(anna, mate).run();
      await loginAs(db, mate);
      check('коллега по агентству записку видит',
        (await objectCard(obj))?.private_note !== null);

      // Тот же коллега, но агентство ещё не подтверждено админом. Это и
      // есть дыра, ради которой правило требует подтверждения: иначе любой
      // вписал бы «Liberterra» и прочитал записки всей базы.
      await db.prepare('update agents set org_confirmed = 0 where id = ?').bind(mate).run();
      await loginAs(db, mate);
      check('неподтверждённому агентству записка не видна',
        (await objectCard(obj))?.private_note === null);

      // Агент чужого агентства.
      const rival = await seedAgent(db, 'note-rival');
      await loginAs(db, rival);
      const seen = await objectCard(obj);
      check('чужому агентству записка не видна', seen?.private_note === null);
      // И адрес ему тоже не точный — это одно право, и расходиться они
      // не должны.
      check('чужому агентству и адрес не точный',
        seen?.address !== 'Тыныстанова 99' && !seen?.address_exact,
        String(seen?.address));

      // Писать может только тот, кто отвечает за объект.
      let refused = false;
      try { await setObjectNote(obj, 'подменил'); } catch { refused = true; }
      check('чужой агент записку не перепишет', refused);
      await loginAs(db, anna);
      check('и она осталась прежней',
        (await objectCard(obj))?.private_note === 'Код домофона 1234, ключ у соседа справа');

      // Пустая строка стирает записку, а не хранит пробел.
      await setObjectNote(obj, '   ');
      check('пустая записка стирается в NULL',
        (await objectCard(obj))?.private_note === null);
    }

    // --- Сводка под фильтром и полоса дел ---------------------------------
    //
    // Обе считают по своему запросу, и обе на странице обёрнуты в catch:
    // упади запрос — сводка просто исчезнет, а полоса не появится, молча.
    // Поэтому их прогоняют здесь: иначе сломанный SQL выглядел бы как
    // «нечего показывать».
    {
      await loginAs(db, anna);

      const tallyAll = await objectTally({ view: 'all' });
      const listAll = await objectList({ view: 'all', perPage: 500 });
      // ГЛАВНОЕ правило сводки: она считает ТО ЖЕ, что показывает список.
      check('сводка считает столько же, сколько список',
        tallyAll.total === listAll.total,
        `сводка ${tallyAll.total}, список ${listAll.total}`);
      check('аренда и продажа в сумме дают всё отобранное',
        tallyAll.rent.count + tallyAll.sale.count === tallyAll.total,
        `${tallyAll.rent.count} + ${tallyAll.sale.count} ≠ ${tallyAll.total}`);

      // Фильтр сужает обе половины одинаково.
      const tallySale = await objectTally({ view: 'all', deal: 'sale' });
      const listSale = await objectList({ view: 'all', deal: 'sale', perPage: 500 });
      check('под фильтром сводка тоже сходится со списком',
        tallySale.total === listSale.total,
        `сводка ${tallySale.total}, список ${listSale.total}`);
      check('в продаже нет аренды', tallySale.rent.count === 0);
      check('сумма продажи не нулевая, когда продажа есть',
        tallySale.total === 0 || tallySale.sale.som > 0, String(tallySale.sale.som));

      // Пробелы не могут быть больше отобранного: случайный join,
      // размноживший строки, виден именно здесь.
      check('своих не больше, чем всего',
        tallyAll.mine <= tallyAll.total, `${tallyAll.mine} из ${tallyAll.total}`);
      check('без фото не больше, чем всего',
        tallyAll.noPhoto <= tallyAll.total,
        `${tallyAll.noPhoto} из ${tallyAll.total}`);
      check('без договора не больше, чем всего',
        tallyAll.noContract <= tallyAll.total,
        `${tallyAll.noContract} из ${tallyAll.total}`);

      // Полоса дел. Берёт только записи СО СРОКОМ: заметка без срока —
      // не дело, и в счётчике полосы она превратила бы правду в число.
      const strip = await taskStrip();
      check('полоса показывает не больше, чем насчитала',
        strip.rows.length <= strip.total,
        `${strip.rows.length} из ${strip.total}`);
      check('просроченных не больше, чем всего',
        strip.overdue <= strip.total, `${strip.overdue} из ${strip.total}`);
      check('в полосе нет записей без срока',
        strip.rows.every((a) => a.due_at != null),
        JSON.stringify(strip.rows.map((a) => a.due_at)));
      check('в полосе нет закрытых дел',
        strip.rows.every((a) => !a.done));
      // Порядок: ближайшее первым. Иначе полоса показывает три случайных
      // дела из восьми, и смотреть в неё незачем.
      check('полоса идёт по сроку, ближайшее первым',
        strip.rows.every((a, i) => i === 0
          || String(strip.rows[i - 1].due_at) <= String(a.due_at)),
        JSON.stringify(strip.rows.map((a) => a.due_at)));
    }


    /* ──────────── Перенос исходов из Битрикса ────────────
     *
     * Самое дорогое, что здесь может сломаться, — ПОВТОРНЫЙ ПРОГОН.
     * Перенос идёт окном в двадцать с лишним нажатий по пяти тысячам
     * сделок, его прерывают и запускают заново, и если защита слабая,
     * база получает историю агентства в двух экземплярах. Отличить
     * потом дубликат от правды будет нечем.
     *
     * Поэтому прогон здесь делается ДВАЖДЫ и сверяется, что второй раз
     * не добавил ничего.
     */
    {
      const boss = await seedAgent(db, 'bitrix-boss', 'admin');
      await loginAs(db, boss);

      const won = landingOf('won', 'УСПЕШНАЯ СДЕЛКА')!;
      const lost = landingOf('lost', 'НЕ ВЫШЛИ НА СВЯЗЬ')!;
      const refused = landingOf('refused', 'ОТКАЗ ОТ СОТРУДНИЧЕСТВА')!;

      const deal = (dealId: string, phone: string | null, landing: typeof won) => ({
        dealId, dealType: 'rent' as const, contactName: `Клиент ${dealId}`,
        phone, agentId: boss, text: `Сделка ${dealId}\n\nИз Битрикс24: воронка «Снять в аренду»`,
        originAt: '2024-04-19', createdAt: '2024-04-19T10:00:00Z', landing,
      });

      const before = await outcomeTally();
      const first = await createFromDeals([
        deal('bx-1', '+996700111222', won),
        // Тот же номер: один человек держит несколько сделок, и контакт
        // ему полагается ОДИН. Без памяти внутри прогона он завёлся бы
        // столько раз, сколько у него сделок.
        deal('bx-2', '+996700111222', lost),
        deal('bx-3', '+996700333444', refused),
        // Ни телефона, ни имени — цеплять заявку не к кому.
        { ...deal('bx-4', null, lost), contactName: '   ' },
      ]);

      check('перенос завёл заявки по закрытым сделкам',
        first.requirements === 3, JSON.stringify(first));
      check('один человек с двумя сделками получил один контакт',
        first.contacts === 2, JSON.stringify(first));
      check('сделка без имени и телефона пропущена, а не заведена наугад',
        first.nameless === 1, JSON.stringify(first));

      const mid = await outcomeTally();
      check('заявок стало ровно на три больше',
        mid.total === before.total + 3, `${before.total} → ${mid.total}`);
      check('выигранная легла закрытой',
        mid.won === before.won + 1, `${before.won} → ${mid.won}`);
      check('провальная легла провальной',
        mid.lost === before.lost + 1, `${before.lost} → ${mid.lost}`);
      // Отказ считается отдельно от провала: по нему собирается список на
      // повторный обзвон, и растворись он в провале — собирать было бы
      // нечего.
      check('отказ считается отдельно от провала',
        mid.refused === before.refused + 1, `${before.refused} → ${mid.refused}`);
      check('у каждой заведённой заявки стоит номер сделки',
        mid.linked === before.linked + 3, `${before.linked} → ${mid.linked}`);

      /* Второй прогон тем же набором: не должен добавить НИЧЕГО. */
      const again = await createFromDeals([
        deal('bx-1', '+996700111222', won),
        deal('bx-2', '+996700111222', lost),
        deal('bx-3', '+996700333444', refused),
      ]);
      const after = await outcomeTally();
      check('повторный прогон ничего не завёл',
        after.total === mid.total, `${mid.total} → ${after.total}`);
      check('повторный прогон отчитался, что номера уже привязаны',
        again.already === 3, JSON.stringify(again));
      check('повторный прогон не завёл контактов заново',
        again.contacts === 0, JSON.stringify(again));

      /* Исход переносится поверх прежнего: хозяин у него в Битриксе. */
      const linked = await linkedDeals();
      const moved = linked.get('bx-2');
      check('сделка находится по своему номеру', !!moved);
      const changed = await applyOutcomes([{ requirementId: moved!, landing: won }]);
      check('переезд сделки со стадии на стадию меняет заявку', changed === 1);
      const won2 = await outcomeTally();
      check('заявка перешла из провальных в закрытые',
        won2.won === after.won + 1 && won2.lost === after.lost - 1,
        JSON.stringify(won2));
      // Второй раз тот же исход — подтверждение, а не правка. Иначе
      // отчёт прогона врал бы: «обновлено 500» на каждом нажатии.
      check('повторная запись того же исхода ничего не меняет',
        (await applyOutcomes([{ requirementId: moved!, landing: won }])) === 0);

      /* Привязка не перетирает уже проставленный номер. */
      const tiedAgain = await linkDeals([{ dealId: 'bx-999', requirementId: moved! }]);
      check('привязка не отбирает заявку у её сделки', tiedAgain === 0);
      check('номер сделки остался прежним',
        (await linkedDeals()).get('bx-2') === moved,
        JSON.stringify([...(await linkedDeals()).keys()].filter((k) => k.startsWith('bx-'))));
    }

    /* ──────────── Ценовые аномалии рынка ──────────── */
    {
      let n = 0;
      const flat = (usd: number, over: Partial<AnomalyRow> = {}): AnomalyRow => {
        n++;
        return {
          source: 'house.kg', id: `an-${n}`, url: `https://www.house.kg/details/an-${n}`,
          deal_type: 'rent', address: `Аномальная ${n}`, rooms: 2, area: 60, floor: 3,
          floors_total: 9, place_code: 177, condition_code: 3,
          price_usd_minor: usd * 100, price_kgs_minor: null,
          seller_kind: 'agency', seller_name: 'Чужое агентство',
          first_seen_at: '2026-12-01T00:00:00.000Z', ...over,
        };
      };
      // Медиана 600, медианное отклонение 20, сигма 29,652.
      const usual = [560, 580, 580, 600, 600, 600, 620, 620, 640];
      const labels = (rows: AnomalyRow[], rate = 87.45) =>
        new Map(findAnomalies(rows, rate).anomalies.map((a) => [a.row.id, a]));

      const cheap = flat(450);
      const bait = flat(300);
      const found = labels([...usual.map((u) => flat(u)), cheap, bait]);
      check('медиана сегмента и отклонение посчитаны',
        found.get(cheap.id)?.medianUsd === 600 && found.get(cheap.id)?.segmentN === 11
        && found.get(cheap.id)?.dev === -0.25, JSON.stringify(found.get(cheap.id)));
      check('−25% — ниже рынка, −50% — подозрительно, обычные без метки',
        found.get(cheap.id)?.label === 'below_market'
        && found.get(bait.id)?.label === 'suspicious' && found.size === 2,
        JSON.stringify([...found.values()].map((a) => [a.row.id, a.label])));

      const edge = flat(360);
      check('ровно −40% — уже подозрительно',
        labels([...usual.map((u) => flat(u)), edge]).get(edge.id)?.label === 'suspicious');

      const wide = [300, 400, 500, 600, 600, 700, 800, 900];
      const common = flat(480);
      check('−20% при широком разбросе — обычная цена (z)',
        !labels([...wide.map((u) => flat(u)), flat(600), common]).has(common.id));

      const seven = [600, 600, 600, 600, 600, 600].map((u) => flat(u));
      check('в сегменте семь объявлений — меток нет',
        labels([...seven, flat(300)]).size === 0);
      const mixed = flat(300, { condition_code: 9 });
      const fallback = labels([...seven, flat(600), mixed]).get(mixed.id);
      check('мало с тем же ремонтом — сравниваем без него',
        fallback?.conditionIgnored === true && fallback.segmentKey === 'rent|2|177|*',
        JSON.stringify(fallback));

      const som = flat(1, { price_usd_minor: null, price_kgs_minor: 450 * 87.45 * 100 });
      check('сомовая цена приведена по курсу',
        Math.round(labels([...usual.map((u) => flat(u)), som]).get(som.id)?.priceUsd ?? 0) === 450);

      const sale = (usd: number, area: number | null) => flat(usd, { deal_type: 'sale', area });
      const homes = usual.map((u) => sale(u * 100, 60));
      const small = sale(30_000, 30);
      const bargain = sale(90_000, 120);
      const sales = labels([...homes, small, bargain, sale(10_000, null)]);
      check('продажа сравнивается по цене метра: маленькая квартира не находка',
        !sales.has(small.id) && sales.size === 1
        && sales.get(bargain.id)?.dev === -0.25 && sales.get(bargain.id)?.medianUsd === 1000,
        JSON.stringify([...sales.values()]));
      const raw = (usd: number, code = 9) =>
        flat(usd, { deal_type: 'sale', condition_code: code });
      const bare = [raw(40_000), raw(40_000, 8)];
      const mixedSale = findAnomalies([...homes, ...bare], 87.45);
      check('продажа без ремонта с готовыми не сравнивается',
        mixedSale.covered === homes.length && mixedSale.anomalies.length === 0,
        JSON.stringify(mixedSale));
      const bareCheap = raw(28_000);
      const bareOnly = labels([...Array.from({ length: 8 }, () => raw(40_000)), bareCheap]);
      check('а между собой — сравнивается',
        bareOnly.get(bareCheap.id)?.label === 'below_market'
        && bareOnly.get(bareCheap.id)?.segmentKey === 'sale|2|177|9');
      // Готовых семь: пара без ремонта не должна добрать сегмент до восьми.
      check('без ремонта не добирают чужой сегмент',
        findAnomalies([...homes.slice(0, 7), ...bare], 87.45).covered === 0);

      const one = findAnomalies([...usual.map((u) => flat(u)), flat(450), flat(300)], 87.45);
      const ownerOne = one.anomalies.find((a) => a.label === 'below_market')!;
      const baitOne = one.anomalies.find((a) => a.label === 'suspicious')!;
      // Длина растёт мелким шагом: граница сообщения проходит и по заголовку.
      const cuts = Array.from({ length: 120 }, (_, i) => anomalyCard(
        Array.from({ length: 20 }, (_, n) => (n ? ownerOne
          : { ...ownerOne, row: { ...ownerOne.row, address: 'а'.repeat(i * 20) } })),
        [baitOne], { som: 87.45, asOf: '2026-12-31' }));
      check('заголовок не отрывается от списка, сообщения помещаются',
        cuts.some((c) => c.length > 1) && cuts.every((c) => c.every((p) =>
          p.text.length <= 4096 && !/больше\)$/.test(p.text))));

      const tiny = flat(450, { area: 20 });
      check('аренда — по цене квартиры, площадь не спасает',
        labels([...usual.map((u) => flat(u)), tiny]).get(tiny.id)?.label === 'below_market');

      const same = { address: 'Чүй  120', area: 60, floor: 5 };
      const agencyCopy = flat(600, same);
      const ownerCopy = flat(610, {
        ...same, address: 'чуй 120', seller_kind: 'owner', seller_name: null,
        first_seen_at: '2026-12-20T00:00:00.000Z',
      });
      const kept = withoutDoubles([
        agencyCopy, ownerCopy, flat(600, same), flat(90000, { ...same, deal_type: 'sale' }),
        flat(600, { ...same, floor: null }), flat(600, { ...same, floor: null }),
      ]);
      check('дубли склеены, остался собственник; продажа и строки без этажа целы',
        kept.length === 4 && kept[0].id === ownerCopy.id && !kept.includes(agencyCopy),
        JSON.stringify(kept.map((r) => r.id)));
      check('«Бишкек» вместо адреса дублем не считается',
        withoutDoubles([1, 2].map(() => flat(600, { ...same, address: 'Бишкек' }))).length === 2);
      check('дубли не добирают сегмент до восьми',
        labels([...seven, flat(600, same), flat(600, same), flat(600, { ...same, area: 61 })]
          .slice(1)).size === 0
        && findAnomalies([...seven.slice(0, 5), ...[1, 2, 3, 4].map(() => flat(600, same))],
          87.45).covered === 0);

      // Прогон целиком: база настоящая, площадка и Telegram подставлены.
      const put = async (r: AnomalyRow, seen = iso()) => {
        await db.prepare(
          `insert into market_listings
             (id, source, source_id, url, deal_type, kind, city, address, rooms, area, floor,
              place_code, condition_code, price_usd_minor, rent_period, seller_kind,
              seller_name, first_seen_at, last_seen_at)
           values (?, 'house.kg', ?, ?, 'rent', 'flat', 'Бишкек', ?, ?, ?, ?, ?, ?, ?,
                   'month', ?, ?, ?, ?)`,
        ).bind(r.id, r.id, r.url, r.address, r.rooms, r.area, r.floor, r.place_code,
          r.condition_code, r.price_usd_minor, r.seller_kind, r.seller_name,
          r.first_seen_at, seen).run();
        return r;
      };
      const owner = { seller_kind: 'owner' as const, seller_name: null };
      for (const u of [...usual, ...usual]) await put(flat(u));
      const lead = await put(flat(450, owner));
      const sold = await put(flat(440, owner));
      const silent = await put(flat(445, owner));
      const lure = await put(flat(290));
      const ours = await put(flat(280, { seller_name: 'Liberterra' }));
      const old = await put(flat(455, owner), new Date(Date.now() - 8 * 86_400_000).toISOString());

      const sent: Array<[string, string]> = [];
      let refuse: string | null = null;
      const deps = {
        pauseMs: 0,
        status: async (url: string) =>
          url === sold.url ? 'gone' as const : url === silent.url ? 'unknown' as const : 'live' as const,
        send: async (chat: string, text: string) => {
          if (!refuse) sent.push([chat, text]);
          return refuse;
        },
      };
      const notified = async (id: string) => (await db.prepare(
        'select notified_at from market_anomalies where listing_id = ?',
      ).bind(id).first<{ notified_at: string | null }>())?.notified_at;
      const has = (text: string, r: AnomalyRow) => text.includes(`${r.url}\n`)
        || text.endsWith(r.url);

      const dryWas = process.env.ANOMALIES_DRY_RUN;
      const chatWas = process.env.TELEGRAM_TEAM_CHAT;
      delete process.env.ANOMALIES_DRY_RUN;
      process.env.TELEGRAM_TEAM_CHAT = '-100777';

      const dry = await watchAnomalies(deps);
      const text = dry.card.join('\n');
      check('без настройки режим пробный: карточка есть, отправки нет',
        dry.dryRun && dry.card.length > 0 && sent.length === 0
        && (await notified(lead.id)) === null, JSON.stringify(dry));
      check('в карточке живой собственник и приманка, в таком порядке',
        has(text, lead) && has(text, lure) && text.indexOf(lead.url) < text.indexOf(lure.url), text);
      check('снятого, молчащего, своего и давно не виденного в карточке нет',
        ![sold, silent, ours, old].some((r) => has(text, r)), text);
      const gone = await db.prepare('select id from market_listings where id in (?, ?) and gone_at is not null')
        .bind(sold.id, silent.id).all<{ id: string }>();
      check('снятое помечено исчезнувшим, молчание — нет',
        gone.results.length === 1 && gone.results[0].id === sold.id, JSON.stringify(gone.results));

      process.env.ANOMALIES_DRY_RUN = '0';
      delete process.env.TELEGRAM_TEAM_CHAT;
      const homeless = await watchAnomalies(deps);
      check('без закрытой группы карточка никуда не уходит',
        sent.length === 0 && homeless.error !== null && (await notified(lead.id)) === null);

      process.env.TELEGRAM_TEAM_CHAT = '-100777';
      refuse = 'Telegram ответил 400';
      const failed = await watchAnomalies(deps);
      check('недоставленное не считается отправленным',
        failed.error === refuse && failed.sent === 0 && (await notified(lead.id)) === null);

      refuse = null;
      await watchAnomalies(deps);
      check('карточка ушла в группу команды и отмечена',
        sent.length === 1 && sent[0][0] === '-100777' && has(sent[0][1], lead)
        && !!(await notified(lead.id)) && !!(await notified(lure.id))
        && (await notified(silent.id)) === null);
      await watchAnomalies(deps);
      check('отправленное второй раз не приходит',
        !sent.slice(1).some(([, t]) => has(t, lead) || has(t, lure)), String(sent.length));

      if (dryWas === undefined) delete process.env.ANOMALIES_DRY_RUN;
      else process.env.ANOMALIES_DRY_RUN = dryWas;
      if (chatWas === undefined) delete process.env.TELEGRAM_TEAM_CHAT;
      else process.env.TELEGRAM_TEAM_CHAT = chatWas;
      await db.prepare("delete from market_listings where id like 'an-%'").run();
      await db.prepare('delete from market_anomalies').run();
    }

    /* ──────────── Предложения собственников ────────────
     *
     * Обратная сторона: не клиент ищет, а собственник предлагает.
     * Проверяется то же, что у заявок, плюс главное здешнее: отбор по
     * исходу «отказ от сотрудничества». Ради него всё и затевалось —
     * это список тех, кому агентство ещё позвонит, и до переноса его не
     * существовало нигде.
     */
    {
      const boss = await seedAgent(db, 'offers-boss', 'admin');
      await loginAs(db, boss);

      const offer = (dealId: string, phone: string | null, outcome: string, title: string) => ({
        dealId, dealType: 'rent' as const, title,
        phone, contactName: `Собственник ${dealId}`, agentId: boss,
        outcome: outcome as 'won' | 'lost' | 'self_found' | 'refused' | 'open',
        closedReason: outcome === 'refused' ? 'ОТКАЗ ОТ СОТРУДНИЧЕСТВА' : null,
        originAt: '2024-06-01', createdAt: '2024-06-01T09:00:00Z',
      });

      const first = await saveOffers([
        offer('ow-1', '+996555000111', 'won', '2 комн Джал 23'),
        // Тот же номер: у одного собственника несколько объектов, и
        // контакт ему полагается ОДИН.
        offer('ow-2', '+996555000111', 'refused', '160 кв.м Чуй/Турусбекова'),
        offer('ow-3', '+996555000222', 'refused', 'дом Военно-Антоновка'),
        offer('ow-4', '+996555000333', 'open', 'офис БЦ Виктори'),
        { ...offer('ow-5', null, 'lost', 'без хозяина'), contactName: '  ' },
      ]);

      check('предложения заведены', first.made === 4, JSON.stringify(first));
      check('собственник с двумя объектами — один контакт',
        first.contacts === 3, JSON.stringify(first));
      check('предложение без имени и телефона пропущено',
        first.nameless === 1, JSON.stringify(first));

      const tally = await offerTally();
      check('исходы считаются по отдельности',
        tally.won === 1 && tally.refused === 2 && tally.open === 1,
        JSON.stringify(tally));

      // ВОТ ЭТО И ЕСТЬ СМЫСЛ ТАБЛИЦЫ: отказ отбирается сам по себе, а не
      // тонет в общем провале, как пришлось сделать у заявок.
      const recall = await offerList({ outcome: 'refused' });
      check('список на повторный обзвон собирается отбором по исходу',
        recall.total === 2
        && recall.rows.every((r) => r.outcome === 'refused'),
        JSON.stringify(recall.rows.map((r) => r.title)));

      // Второй вопрос экрана: «не работали ли по этому адресу раньше».
      const byAddress = await offerList({ q: 'Турусбекова' });
      check('предложение находится по адресу в заголовке',
        byAddress.total === 1 && byAddress.rows[0].title.includes('Турусбекова'),
        JSON.stringify(byAddress.rows.map((r) => r.title)));

      const card = await offersOfContact(recall.rows[0].contact_id);
      check('карточка собственника показывает его предложения', card.length >= 1);

      /* Повторный прогон: исход ОБНОВЛЯЕТСЯ, предложения не двоятся. */
      const again = await saveOffers([
        offer('ow-2', '+996555000111', 'won', '160 кв.м Чуй/Турусбекова'),
      ]);
      check('повторный прогон не заводит предложение заново',
        again.made === 0 && again.updated === 1, JSON.stringify(again));
      const after = await offerTally();
      check('переубедили собственника — исход поменялся',
        after.refused === tally.refused - 1 && after.won === tally.won + 1,
        JSON.stringify(after));
      check('всего предложений не прибавилось',
        after.total === tally.total, `${tally.total} → ${after.total}`);
    }

    } catch (e) {
      // Падение посреди набора — это тоже результат, и он должен быть виден
      // списком, а не стеной текста вместо отчёта.
      check('прогон дошёл до конца', false, e instanceof Error ? e.message : String(e));
    }

    const failed = results.filter((r) => !r.ok);
    return Response.json(
      { total: results.length, failed: failed.length, results },
      { status: failed.length ? 500 : 200 },
    );
  },
};
