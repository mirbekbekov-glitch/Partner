/**
 * Языки публичной части: кыргызский, русский, английский, китайский.
 *
 * Язык живёт В ПУТИ (/ky, /ru, /en, /zh), а не в cookie. Ссылкой на
 * объявление делятся — и она должна открыться на том языке, на котором её
 * отправили; поисковик тоже должен видеть четыре версии, а не одну.
 *
 * Переводятся только подписи интерфейса. Адрес объекта и описание пишет
 * агент своими словами, и машинного перевода тут не будет: цена ошибки в
 * описании недвижимости выше, чем польза от приблизительного текста.
 */
import { plural } from './plural';
import { commercialCode } from './mhouse';

export const LANGS = ['ky', 'ru', 'en', 'zh'] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = 'ru';

/**
 * Cookie с выбранным языком. Корень уважает его прежде заголовка
 * браузера: человек, один раз переключившийся на русский, при заходе на
 * «/» больше не попадает на язык браузера. Пишет его middleware по
 * участку пути, читает корневой редирект.
 */
export const LANG_COOKIE = 'lang';

export const LANG_NAMES: Record<Lang, string> = {
  ky: 'Кыргызча',
  ru: 'Русский',
  en: 'English',
  zh: '中文',
};

export const isLang = (v: unknown): v is Lang =>
  typeof v === 'string' && (LANGS as readonly string[]).includes(v);

/** Код для атрибута lang и для Intl: кыргызский — ky-KG. */
export const LOCALE: Record<Lang, string> = {
  ky: 'ky-KG', ru: 'ru-RU', en: 'en-US', zh: 'zh-CN',
};

type Dict = {
  // Шапка и подвал
  forAgents: string; forAgentsShort: string; themeSwitch: string; agency: string; city: string; phones: string; sections: string;
  agencyLine: (place: string) => string; cabinetLine: string;
  /** Телеграм-группа: заголовок колонки подвала, зачем подписываться,
      и приглашение на экране принятой заявки. */
  tgGroup: string; tgGroupLine: string; tgGroupJoin: string;
  /** Зов в группу на экране принятой заявки. Отдельно от tgGroupLine:
      там над строкой стоит заголовок «Телеграм-группа», и «туда» есть на
      что указать, а здесь строка одна — и группу она должна назвать
      сама. */
  tgGroupInvite: string;
  /** Страна — подставляется вместо города, когда городов несколько. */
  country: string;
  // Герой
  heroTitle: string; heroEm: string;
  // Поиск
  deal: string; anyDeal: string;
  tabBuy: string; tabRent: string;
  moreFilters: string; priceFrom: string;
  sale: string; rent: string; kind: string; anyKind: string;
  rooms: string; anyRooms: string; priceTo: string;
  search: string; searchCount: (n: number) => string; reset: string;
  // Выдача
  forSale: string; forRent: string;
  sortFresh: string; sortCheap: string; sortBig: string;
  nothingFound: string; nothingYet: string; catalogDown: string;
  // Пустая выдача: не тупик, а развилка.
  emptyAsk: string; emptyAskGo: string; emptyTab: string;
  moneySwitch: string; priceFromAd: string; rateNote: (date: string) => string;
  /** Готовый текст для WhatsApp: адрес, цена и ссылка на объявление. */
  waText: (address: string, price: string, url: string) => string;
  otherDeal: (n: number) => string; otherDealGo: string;
  pageOf: (cur: number, total: number) => string;
  back: string; forward: string;
  // Карточка
  perMonth: string; confirmedBy: string;
  /** Подпись цены за метр и имя помещения, у которого не заполнен адрес. */
  perMeter: string; commercialPlace: string;
  today: string; yesterday: string; daysAgo: (n: number) => string;
  objectsCount: (n: number) => string;
  // Страница объекта
  toAll: string; about: string; published: string; roomsLabel: string;
  areaLabel: string; floorLabel: string; floorOf: string; zoneLabel: string; cityLabel: string;
  zoneSearch: string; zoneNone: string; regionLabel: string; otherPlaces: string;
  callAgent: string; writeWhatsapp: string; writeTelegram: string;
  /** Подпись плавающей кнопки и заголовок списка номеров под ней. */
  waBubble: string; waPick: string;
  tourTitle: string; tourFlag: string; retouched: string;
  confirmedPrice: string; notFound: string; notFoundLede: string; notFoundLedeObject: string; seeWhatIsThere: string;
  // Блок агента на странице объекта. Открыты ровно три поля: имя, стаж и
  // подтверждённый номер в реестре. Телефон агента здесь намеренно
  // отсутствует — звонки идут в отдел продаж, а не минуя его.
  agentLeads: string; agentYears: (n: number) => string;
  agentRegistry: (no: string) => string; agentRegistryNote: string;
  // Публичная страница агента
  agentsNav: string; agentsTitle: string; agentsLede: string;
  agentsEmpty: string; agentObjects: (n: number) => string;
  agentNotFound: string; toAgents: string; agentOf: string;
  agentOpen: string; agentNoObjects: string;
  // Соброкеридж: видно только вошедшему агенту
  partnerShare: (rate: string) => string; partnerFee: (sum: string) => string; partnerUnset: string; partnerNone: string;
  descMore: string; descLess: string;
  partnerOnlyAgents: string;
  // Заявка
  viewObject: string; leadNote: string; yourName: string; phone: string;
  phoneNote: string; whenConvenient: string; sendRequest: string; sending: string;
  sent: string; sentNote: (address: string) => string; callNow: string; salesDept: string;
  errPhone: string; errName: string; errMany: string; errGone: string; errGeneric: string;
  // Избранное и «поделиться»
  favAdd: string; favRemove: string; favNav: string; favTitle: string;
  favEmpty: string; favEmptyHow: string; favSend: string; favSendNote: string;
  favSent: string; favSentNote: string; favClear: string; favLoading: string;
  share: string; shareCopied: string;
  // Коммерческое предложение
  kpTitle: string; kpFrom: (agent: string) => string; kpLead: string;
  kpLiked: string; kpRejected: string; kpGone: string; kpCall: string;
  // Каталог: полоса доверия, чипсы видов, перехват заявки
  trustTotal: string; trustConfirmed: string; trustAgents: string; trustFresh: string;
  chipAll: string; viewList: string; viewMap: string;
  capturePhone: string; captureGo: string; captureSent: string; captureFail: string;
  captureLead: string;
  // Предложение цены собственнику
  cenaTitle: string; cenaFrom: (agent: string) => string; cenaLead: string;
  cenaNow: string; cenaNew: string; cenaWhy: string;
  cenaYes: string; cenaNo: string; cenaWait: string;
  cenaApproved: string; cenaDeclined: string; cenaGone: string; cenaFail: string;
  // Мелкие подписи и подсказки в полях
  roomsShort: string; sqm: string; floorShort: string; priceHint: string;
  namePlaceholder: string; phonePlaceholder: string;
  messageLabel: string; messagePlaceholder: string; honeypotLabel: string;
  // siteTitle — без названия агентства: его добавляет шаблон title в
  // app/layout.tsx ('%s — Liberterra'). Если вписать бренд сюда, во вкладке
  // и в выдаче он удвоится.
  siteTitle: string; siteDescription: string; drawingAlt: string;
  /* Просмотр снимков на весь экран. */
  shotsAll: (n: number) => string; shotOpen: (i: number) => string;
  shotPrev: string; shotNext: string; shotClose: string; shotsLabel: string;
  // Полоса «оставьте заявку» на главной
  pitchEyebrow: string; pitchTitle: string; pitchLede: string; pitchButton: string;
  pitchStep1: string; pitchStep1Note: string;
  pitchStep2: string; pitchStep2Note: string;
  pitchStep3: string; pitchStep3Note: string;
  // Заявка «что я ищу»
  reqNav: string; reqTitle: string; reqLede: string;
  reqDeal: string; reqBuy: string; reqRent: string;
  reqType: string; reqRooms: string; reqCity: string;
  /** Пожелание по этажу: человек ищет жильё, а не называет адрес. */
  reqFloor: string; floorAny: string; floorNotFirst: string;
  floorNotLast: string; floorNotFirstLast: string;
  reqDistrict: string; reqDistrictAny: string;
  /** Свой район, которого нет в справочнике: подпись показывает, что
      именно уйдёт в заявку, — иначе человек не знает, принято ли. */
  reqDistrictOwn: (typed: string) => string;
  reqBudget: string; reqWishes: string; reqWishesHint: string;
  reqConsent: string; reqConsentHint: string; reqWhatsapp: string;
  reqSend: string; reqSending: string; reqSent: string; reqSentNote: string;
  reqErrPhone: string; reqErrInput: string; reqErrMany: string; reqErrGeneric: string;
  /** Бюджет ниже рынка: порог и на скольки объявлениях он стоит. */
  /** Заголовок отказа. Называет ИСХОД и сумму: прежний блок объяснял
      рынок, но не говорил, что заявка не ушла, — человек жал «отправить»
      и не понимал, случилось ли что-нибудь. */
  reqLowBudgetHead: (floor: string) => string;
  reqLowBudget: (floor: string, basedOn: number) => string;
  reqUseFloor: string;
  /** Группы и виды помещений в заявке. */
  spaceGroups: Record<string, string>;
  spaceTypes: Record<string, string>;
  /** Срок аренды. */
  reqTerm: string; reqTermHint: string; reqTermFrom: string; reqTermTo: string;
  reqTermDays: string; termPresets: Record<string, string>;
  reqWhy1: string; reqWhy2: string; reqWhy3: string;
  // Заявка собственника: «сдам или продам». Та же форма, другая сторона.
  reqSideLegend: string; reqSideFind: string; reqSideOwn: string;
  reqOwnTitle: string; reqOwnLede: string;
  reqOwnDeal: string; reqSell: string; reqLet: string;
  reqAddress: string; reqAddressHint: string; reqPrice: string;
  reqOwnWishes: string; reqOwnWishesHint: string;
  reqOwnWhy1: string; reqOwnWhy2: string; reqOwnWhy3: string;
  reqOwnSentNote: string;
  // Первый экран: что человек может сделать и чем мы это подтверждаем
  heroCall: string; heroAsk: string; heroOwn: string; heroNote: string;
  // Типы недвижимости
  kinds: Record<string, string>;
  /** Третий режим наверху и его подписи. */
  tabDaily: string; forDaily: string; perDay: string;
  /** Подселение — отдельный поход человека, а не оттенок аренды:
      комнату в чужой квартире ищут иначе, чем квартиру целиком. */
  tabShared: string; forShared: string;
  alsoShort: string; alsoShortHint: string;
  /* Карта витрины. */
  mapNav: string; mapTitle: string; mapLead: string; mapMove: string;
  mapEmpty: string; mapLoading: string; mapMoney: string;
  areaFrom: string; areaTo: string;
  searchLabel: string; searchHint: string;
  mapPartial: (shown: number, total: number) => string;
  mapFix: string;
  /* Сокращения чисел на булавке. */
  mln: string; thd: string; somShort: string;
};


const ru: Dict = {
  kpTitle: 'Подборка для вас', kpFrom: (a) => `Подобрал ${a}`,
  kpLead: 'Отметьте, что подходит, а что нет — агент увидит и перезвонит.',
  kpLiked: 'Нравится', kpRejected: 'Не подходит',
  kpGone: 'Подборка не найдена. Возможно, ссылка устарела — попросите агента прислать новую.',
  kpCall: 'Позвонить',
  trustTotal: 'объектов в базе', trustConfirmed: 'подтверждены за неделю',
  trustAgents: 'агентов ведут базу', trustFresh: 'появились за неделю',
  chipAll: 'Все', viewList: 'Списком', viewMap: 'На карте',
  capturePhone: '+996 ___ ______', captureGo: 'Найдите мне',
  captureSent: 'Заявка принята — агент свяжется с вами.',
  captureFail: 'Не получилось отправить. Проверьте номер.',
  captureLead: 'Оставьте номер — искать будут агенты, по этим же условиям.',
  cenaTitle: 'Предложение по цене',
  cenaFrom: (a) => `Предлагает ${a}`,
  cenaLead: 'Решение за вами. Пока вы не ответили, цена не меняется.',
  cenaNow: 'Сейчас', cenaNew: 'Предлагаем', cenaWhy: 'Почему',
  cenaYes: 'Согласен', cenaNo: 'Не согласен',
  cenaWait: 'Ответ сохраняем…',
  cenaApproved: 'Спасибо. Новая цена уже в работе — агент свяжется с вами.',
  cenaDeclined: 'Спасибо, цена осталась прежней. Агент свяжется с вами.',
  cenaGone: 'Предложение не найдено. Возможно, ссылка устарела — спросите агента.',
  cenaFail: 'Не получилось сохранить ответ. Попробуйте ещё раз.',
  favLoading: 'Загружаем…',
  favAdd: 'В избранное', favRemove: 'Убрать из избранного', favNav: 'Избранное',
  favTitle: 'Избранное',
  favEmpty: 'Здесь пока пусто.',
  favEmptyHow: 'Нажимайте ♡ на объявлениях — они соберутся сюда, и подборку можно будет отправить агенту одной кнопкой.',
  favSend: 'Отправить агенту', favSendNote: 'Агент посмотрит подборку, перезвонит и организует показы.',
  favSent: 'Подборка отправлена.',
  favSentNote: 'Агент посмотрит, что вы отобрали, и перезвонит по оставленному номеру.',
  favClear: 'Очистить',
  share: 'Поделиться', shareCopied: 'Ссылка скопирована',
  forAgents: 'Вход для агентов', agency: 'Liberterra', phones: 'Телефоны',
  sections: 'Разделы', agencyLine: (place) => `Платформа для профессионалов, ${place}`,
  country: 'Кыргызстан',
  cabinetLine: 'Кабинет и CRM — по входу для агентов.',
  tgGroup: 'Телеграм-группа',
  tgGroupLine: 'Новые заявки и объявления приходят туда сразу.',
  tgGroupJoin: 'Подписаться на группу',
  tgGroupInvite: 'Заявки и объявления по Бишкеку мы выкладываем в телеграм-группу — там их видно первыми.',
  heroTitle: 'Найдите своё пространство для комфортной', heroEm: 'работы и жилья',
  deal: 'Сделка', anyDeal: 'Любая', sale: 'Продажа', rent: 'Аренда',
  kind: 'Тип', anyKind: 'Любой', rooms: 'Комнат', anyRooms: 'Любое',
  priceTo: 'Цена до', search: 'Показать', searchCount: (n) => `Найти ${n}`,
  reset: 'сбросить',
  forSale: 'В продаже', forRent: 'В аренде',
  sortFresh: 'Сначала свежие', sortCheap: 'Дешевле', sortBig: 'Больше площади',
  nothingFound: 'Под эти условия ничего не подошло. Попробуйте расширить поиск — например, убрать ограничение по цене.',
  nothingYet: 'Пока нет опубликованных объектов.',
  emptyAsk: 'Подходящего в каталоге нет — но это не значит, что его нет вовсе. Агенты знают объекты, которые ещё не опубликованы: хозяин просил не выкладывать, объект готовится, цена обсуждается.',
  emptyAskGo: 'Описать, что ищете',
  emptyTab: 'В этой вкладке пока ничего нет.',
  moneySwitch: 'Валюта',
  priceFromAd: 'в объявлении', perMeter: 'Цена за м²', commercialPlace: 'коммерческое помещение',
  rateNote: (date) => `Пересчёт по курсу Нацбанка на ${date}`,
  waText: (address, price, url) =>
    `Добрый день! Пишу с сайта Liberterra по объекту: ${address}, ${price}.\n`
    + `${url}\n\nПодскажите, пожалуйста, актуально ли предложение?`,
  otherDeal: (n) => `А в другой вкладке сейчас ${n}`,
  otherDealGo: 'Посмотреть',
  catalogDown: 'каталог временно недоступен',
  pageOf: (c, n) => `страница ${c} из ${n}`, back: '← назад', forward: 'вперёд →',
  perMonth: ' / мес.', confirmedBy: 'Агент подтвердил',
  today: 'сегодня', yesterday: 'вчера',
  daysAgo: (n) => `${n} ${plural(n, 'день', 'дня', 'дней')} назад`,
  objectsCount: (n) => `${n} ${plural(n, 'объект', 'объекта', 'объектов')}`,
  toAll: '← Ко всем объектам', about: 'Об объекте', published: 'Опубликован',
  roomsLabel: 'Комнат', areaLabel: 'Площадь', floorLabel: 'Этаж', floorOf: 'из',
  zoneLabel: 'Район', cityLabel: 'Город',
  zoneSearch: 'Поиск…', zoneNone: 'Такого района нет в списке',
  regionLabel: 'Регион', otherPlaces: 'Другие места',
  callAgent: 'Позвонить', writeWhatsapp: 'WhatsApp', writeTelegram: 'Telegram',
  waBubble: 'Написать в WhatsApp', waPick: 'Кому написать',
  tourTitle: 'Виртуальный тур', tourFlag: 'тур',
  retouched: 'С части снимков убраны личные вещи жильцов. Сама квартира не изменена.',
  confirmedPrice: 'Агент подтвердил цену и доступность',
  agentLeads: 'Объект ведёт',
  // «год», «года», «лет»: иначе строка читается как машинный перевод.
  agentYears: (n) =>
    `в недвижимости ${n} ${
      n % 10 === 1 && n % 100 !== 11
        ? 'год'
        : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)
          ? 'года'
          : 'лет'}`,
  agentRegistry: (no) => `В реестре риэлторов: ${no}`,
  agentRegistryNote: 'Номер сверен администратором',
  agentsNav: 'Агенты', agentsTitle: 'Кто ведёт объекты',
  agentsLede: 'Каждый объект в каталоге ведёт человек с договором. Вот они.',
  agentsEmpty: 'Пока ни у кого нет опубликованных объектов.',
  agentObjects: (n) =>
    `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'объект'
      : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'объекта'
      : 'объектов'} в каталоге`,
  agentNotFound: 'Такого агента на сайте нет',
  toAgents: '← Все агенты', agentOf: 'Объекты агента',
  partnerShare: (rate) => `партнёру ${rate}%`,
  partnerFee: (sum) => `партнёру ${sum}`, partnerUnset: 'партнёру: не указано',
  partnerNone: 'комиссией не делится',
  descMore: 'Показать полностью', descLess: 'Свернуть',
  partnerOnlyAgents: 'Соброкеридж. Видно только агентам, вошедшим в кабинет',
  agentOpen: 'Смотреть объекты →', agentNoObjects: 'Опубликованных объектов пока нет. Позвоните агенту — он расскажет, что есть в работе.',
  notFound: 'Страница не найдена',
  notFoundLede: 'Такой страницы не существует или она была удалена.',
  notFoundLedeObject: 'Возможно, объект сняли с публикации или продали.',
  seeWhatIsThere: 'Посмотреть, что есть сейчас →',
  viewObject: 'Посмотреть объект',
  leadNote: 'Заявка уходит агенту, который ведёт этот объект. Телефон видит только он.',
  yourName: 'Как вас зовут', phone: 'Телефон',
  phoneNote: 'По нему с вами свяжется агент. Больше никому он не виден.',
  whenConvenient: 'Когда удобно посмотреть', sendRequest: 'Оставить заявку',
  sending: 'Отправляем…', sent: 'Заявка отправлена.',
  sentNote: (a) => `Агент, который ведёт «${a}», свяжется с вами по оставленному номеру.`,
  callNow: 'Позвонить сейчас', salesDept: 'Агенты Liberterra',
  errPhone: 'Проверьте номер телефона: по нему с вами свяжутся.',
  errName: 'Проверьте имя и текст сообщения.',
  errMany: 'Заявок с этого номера сейчас слишком много. Попробуйте через час.',
  errGone: 'Этот объект больше не в продаже.',
  errGeneric: 'Не удалось отправить заявку. Попробуйте ещё раз.',
  roomsShort: 'комн.', sqm: 'м²', floorShort: 'этаж', priceHint: '120 000',
  namePlaceholder: 'Азамат', phonePlaceholder: '+996 700 00 00 00',
  messageLabel: 'Вопрос или удобное время (необязательно)',
  messagePlaceholder: 'Можно посмотреть в субботу днём?', honeypotLabel: 'Сайт',
  siteTitle: 'Недвижимость в Бишкеке: аренда и продажа',
  siteDescription: 'Liberterra: квартиры, дома и коммерческая недвижимость в Бишкеке.',
  drawingAlt: 'Рисунок вместо фотографии',
  shotsAll: (n) => `Все фото: ${n}`,
  shotOpen: (i) => `Открыть фото ${i}`,
  shotPrev: 'Предыдущее фото', shotNext: 'Следующее фото', shotClose: 'Закрыть', shotsLabel: 'Фотографии объекта',
  forAgentsShort: 'Вход',
  city: 'Бишкек',
  tabBuy: 'Купить', tabRent: 'Снять',
  moreFilters: 'Дополнительные фильтры', priceFrom: 'Цена от',
  reqNav: 'Оставить заявку',
  reqTitle: 'Что вы ищете?',
  reqLede: 'Не нашли подходящее в каталоге — опишите, что нужно. Заявку разберёт агент и предложит то, чего в открытом доступе ещё нет.',
  reqDeal: 'Что вы ищете', reqBuy: 'Купить', reqRent: 'Снять',
  reqType: 'Тип жилья', reqRooms: 'Комнат', reqCity: 'Город',
  reqFloor: 'Этаж', floorAny: 'Не важно', floorNotFirst: 'Не первый',
  floorNotLast: 'Не последний', floorNotFirstLast: 'Не первый и не последний',
  reqDistrict: 'Район',
  reqDistrictAny: 'Любой район',
  reqDistrictOwn: (typed) => `Указать свой: «${typed}»`,
  reqBudget: 'Бюджет до',
  reqWishes: 'Что важно', reqWishesHint: 'Первый этаж не предлагать, нужен лифт и парковка',
  reqWhatsapp: 'Есть WhatsApp на этом номере',
  reqConsent: 'Разрешаю показать мой телефон агенту, который возьмёт заявку',
  reqConsentHint: 'Без этого агент увидит только параметры поиска и не сможет вам позвонить.',
  reqSend: 'Отправить заявку', reqSending: 'Отправляем…',
  reqSent: 'Заявка принята.',
  reqSentNote: 'Агент свяжется с вами в течение часа. Если найдём раньше — позвоним раньше.',
  reqErrPhone: 'Проверьте номер телефона: по нему с вами свяжутся.',
  reqErrInput: 'Проверьте заполненные поля.',
  reqLowBudgetHead: (floor) => `Заявка не отправлена: нужно от ${floor}`,
  reqLowBudget: (floor, basedOn) =>
    `По такой цене на рынке нет ни одного варианта: самое дешёвое — ${floor}`
    + ` (по ${basedOn} объявлениям). Укажите хотя бы эту сумму —`
    + ` так агент начнёт искать, а не объяснять, почему не находит.`,
  reqUseFloor: 'Подставить эту сумму',
  spaceGroups: { housing: 'Жильё', commercial: 'Коммерция', workplace: 'Рабочее место' },
  spaceTypes: {
    flat: 'Квартира', room: 'Комната, подселение', house: 'Дом',
    townhouse: 'Таунхаус', land: 'Участок', garage: 'Гараж, паркинг',
    office: 'Офис', cabinet: 'Кабинет', building: 'Здание целиком',
    retail: 'Торговое помещение', warehouse: 'Склад', production: 'Производство',
    desk: 'Рабочее место в коворкинге',
  },
  reqTerm: 'Срок аренды', reqTermHint: 'Посуточно, на месяц или на год — это разные объекты и разные цены',
  reqTermFrom: 'от', reqTermTo: 'до', reqTermDays: 'дней',
  termPresets: {
    daily: 'Посуточно', months3: 'До 3 месяцев',
    months6: '3–6 месяцев', year: 'От года',
  },
  reqErrMany: 'С этого номера сегодня уже несколько заявок. Позвоните нам напрямую.',
  reqErrGeneric: 'Не удалось отправить заявку. Попробуйте ещё раз.',
  reqWhy1: 'Отвечаем в течение часа',
  reqWhy2: 'Покажем то, чего нет в открытом каталоге',
  reqWhy3: 'Телефон увидит один агент, а не весь рынок',
  reqSideLegend: 'Что вам нужно',
  reqSideFind: 'Снять или купить', reqSideOwn: 'Сдать или продать',
  reqOwnTitle: 'Сдать или продать',
  reqOwnLede: 'Оставьте объект — агент перезвонит, уточнит детали и заведёт объявление сам. Фотографировать и заполнять карточку вам не придётся.',
  reqOwnDeal: 'Что вы хотите сделать', reqSell: 'Продать', reqLet: 'Сдать',
  reqAddress: 'Адрес', reqAddressHint: 'Чүй 120, кв. 5', reqPrice: 'Цена',
  reqOwnWishes: 'Что стоит знать',
  reqOwnWishesHint: 'Свежий ремонт, мебель остаётся, свободна с января',
  reqOwnWhy1: 'Перезвоним в течение часа',
  reqOwnWhy2: 'Объявление и фотографии сделает агент',
  reqOwnWhy3: 'Телефон увидит один агент, а не весь рынок',
  reqOwnSentNote: 'Агент перезвонит в течение часа, уточнит детали и договорится о съёмке.',
  heroCall: 'Не нашли нужное или сами хотите сдать?',
  heroAsk: 'Снять или купить', heroOwn: 'Сдать или продать',
  heroNote: 'Бесплатно — нужно только оставить заявку. Варианты подберут проверенные агенты.',
  pitchEyebrow: 'Не нашли подходящее?',
  pitchTitle: 'Опишите, что ищете — искать будут агенты',
  pitchLede: 'В каталоге только то, что уже подтверждено и свободно. Остальное агенты знают, но не публикуют: хозяин просил не выкладывать, объект ещё готовится, цена обсуждается. Заявка открывает вам этот слой.',
  pitchButton: 'Оставить заявку',
  pitchStep1: 'Вы описываете, что нужно', pitchStep1Note: 'Две минуты, обязателен только телефон',
  pitchStep2: 'Заявку видят агенты', pitchStep2Note: 'Отвечаем в течение часа — это норматив, а не обещание',
  pitchStep3: 'Вам приносят варианты', pitchStep3Note: 'Появится позже — позвоним, заявка остаётся в работе',
  themeSwitch: 'Светлая или тёмная тема',
  tabDaily: 'Посуточно', tabShared: 'Подселение',
  forShared: 'Комнаты с подселением',
  mapNav: 'Карта',
  mapTitle: 'Каталог на карте',
  mapLead: 'Объекты Liberterra на карте Бишкека: цена прямо на булавке.',
  mapMove: 'Искать при перемещении карты',
  mapEmpty: 'В этой части карты ничего нет. Отодвиньте или снимите фильтры.',
  mapLoading: 'Ищем…',
  mapMoney: 'Цены в',
  areaFrom: 'Площадь от, м²', areaTo: 'Площадь до, м²',
  searchLabel: 'Поиск', searchHint: 'улица, район, ЖК',
  mapPartial: (shown, total) => `Показаны ${shown} из ${total} — приблизьте карту или сузьте поиск.`,
  mapFix: 'Ошибка на карте? Сообщите в OpenStreetMap',
  mln: ' млн', thd: ' тыс.', somShort: ' с',
  alsoShort: 'Показать и краткосрочную сдачу',
  alsoShortHint: 'Квартиры, хостелы и рабочие места, которые сдают меньше чем на месяц.',
  forDaily: 'Посуточно',
  perDay: '/сутки',
  kinds: { flat: 'квартира', room: 'комната, подселение', house: 'дом', townhouse: 'таунхаус',
           land: 'участок', commercial: 'коммерческая', garage: 'гараж',
           office: 'офис', cabinet: 'кабинет', desk: 'рабочее место',
           building: 'здание', retail: 'магазин',
           warehouse: 'склад', production: 'цех', container: 'торговый контейнер',
           agriculture: 'сельхозугодье', catering: 'общепит', hotel: 'отель',
           auto: 'автосервис', beauty: 'салон красоты', medical: 'медцентр' },
};

const ky: Dict = {
  kpTitle: 'Сиз үчүн тандоо', kpFrom: (a) => `Тандаган: ${a}`,
  kpLead: 'Кайсынысы ылайык, кайсынысы жок экенин белгилеңиз — агент көрүп, чалат.',
  kpLiked: 'Жагат', kpRejected: 'Ылайык эмес',
  kpGone: 'Тандоо табылган жок. Шилтеме эскирген болушу мүмкүн — агенттен жаңысын сураңыз.',
  kpCall: 'Чалуу',
  trustTotal: 'объект базада', trustConfirmed: 'жума ичинде ырасталган',
  trustAgents: 'агент базаны жүргүзөт', trustFresh: 'жума ичинде кошулду',
  chipAll: 'Баары', viewList: 'Тизме', viewMap: 'Картада',
  capturePhone: '+996 ___ ______', captureGo: 'Таап бериңиз',
  captureSent: 'Арыз кабыл алынды — агент байланышат.',
  captureFail: 'Жөнөтүү болбоду. Номерди текшериңиз.',
  captureLead: 'Номериңизди калтырыңыз — ушул шарттар боюнча агенттер издешет.',
  cenaTitle: 'Баа боюнча сунуш',
  cenaFrom: (a) => `Сунуштаган: ${a}`,
  cenaLead: 'Чечим сиздики. Сиз жооп бермейинче баа өзгөрбөйт.',
  cenaNow: 'Азыр', cenaNew: 'Сунуш', cenaWhy: 'Эмне үчүн',
  cenaYes: 'Макулмун', cenaNo: 'Макул эмесмин',
  cenaWait: 'Жооп сакталууда…',
  cenaApproved: 'Рахмат. Жаңы баа колдонулду — агент сиз менен байланышат.',
  cenaDeclined: 'Рахмат, баа мурдагыдай калды. Агент сиз менен байланышат.',
  cenaGone: 'Сунуш табылган жок. Шилтеме эскирген болушу мүмкүн — агенттен сураңыз.',
  cenaFail: 'Жоопту сактоо болбоду. Дагы бир жолу аракет кылыңыз.',
  favLoading: 'Жүктөлүүдө…',
  favAdd: 'Тандалгандарга', favRemove: 'Тандалгандардан алып салуу', favNav: 'Тандалгандар',
  favTitle: 'Тандалгандар',
  favEmpty: 'Бул жерде азырынча бош.',
  favEmptyHow: 'Жарыяларда ♡ басыңыз — алар ушул жерге чогулат жана тандоону агентке бир баскыч менен жөнөтсө болот.',
  favSend: 'Агентке жөнөтүү', favSendNote: 'Агент тандоону карап, чалып, көрсөтүүлөрдү уюштурат.',
  favSent: 'Тандоо жөнөтүлдү.',
  favSentNote: 'Агент сиз тандагандарды карап, калтырылган номерге чалат.',
  favClear: 'Тазалоо',
  share: 'Бөлүшүү', shareCopied: 'Шилтеме көчүрүлдү',
  forAgents: 'Агенттер үчүн кирүү', agency: 'Liberterra', phones: 'Телефондор',
  sections: 'Бөлүмдөр', agencyLine: (place) => `Кесипкөйлөр үчүн платформа, ${place}`,
  country: 'Кыргызстан',
  cabinetLine: 'Кабинет жана CRM — агенттер үчүн кирүү аркылуу.',
  tgGroup: 'Телеграм-группа',
  tgGroupLine: 'Жаңы арыздар менен жарнамалар ошол жерге дароо келет.',
  tgGroupJoin: 'Группага жазылуу',
  tgGroupInvite: 'Бишкек боюнча арыздар менен жарнамаларды телеграм-группага жайгыштырабыз — аларды ал жерден биринчи көрүүгө болот.',
  heroTitle: 'Ыңгайлуу жашоо жана жумуш үчүн', heroEm: 'өз мейкиндигиңизди табыңыз',
  deal: 'Бүтүм', anyDeal: 'Баары', sale: 'Сатуу', rent: 'Ижара',
  kind: 'Түрү', anyKind: 'Баары', rooms: 'Бөлмө', anyRooms: 'Баары',
  priceTo: 'Баасы чейин', search: 'Көрсөтүү', searchCount: (n) => `${n} табуу`,
  reset: 'тазалоо',
  forSale: 'Сатууда', forRent: 'Ижарада',
  sortFresh: 'Жаңылары биринчи', sortCheap: 'Арзаныраак', sortBig: 'Аянты чоңураак',
  nothingFound: 'Бул шарттарга эч нерсе туура келген жок. Издөөнү кеңейтип көрүңүз — мисалы, баа чегин алып салыңыз.',
  nothingYet: 'Азырынча жарыяланган объекттер жок.',
  emptyAsk: 'Каталогдо ылайыктуусу жок — бирок таптакыр жок дегендик эмес. Агенттер жарыяланбаган объекттерди билишет.',
  emptyAskGo: 'Эмне издеп жатканыңызды жазыңыз',
  emptyTab: 'Бул бетте азырынча эч нерсе жок.',
  moneySwitch: 'Валюта',
  priceFromAd: 'жарнамада', perMeter: '1 м² баасы', commercialPlace: 'коммерциялык жай',
  rateNote: (date) => `Улуттук банктын ${date} курсу боюнча эсептелди`,
  waText: (address, price, url) =>
    `Кутмандуу küнüңüз! Liberterra сайтынан объект боюнча жазып жатам: ${address}, ${price}.\n`
    + `${url}\n\nСунуш актуалдуубу?`,
  otherDeal: (n) => `Башка баракта азыр ${n}`,
  otherDealGo: 'Көрүү',
  catalogDown: 'каталог убактылуу жеткиликсиз',
  pageOf: (c, n) => `${n} барактын ${c}-си`, back: '← артка', forward: 'алга →',
  perMonth: ' / айына', confirmedBy: 'Агент ырастады',
  today: 'бүгүн', yesterday: 'кечээ',
  daysAgo: (n) => `${n} күн мурун`,
  objectsCount: (n) => `${n} объект`,
  toAll: '← Бардык объекттерге', about: 'Объект жөнүндө', published: 'Жарыяланган',
  roomsLabel: 'Бөлмө', areaLabel: 'Аянты', floorLabel: 'Кабат', floorOf: '/',
  zoneLabel: 'Район', cityLabel: 'Шаар',
  zoneSearch: 'Издөө…', zoneNone: 'Мындай район тизмеде жок',
  regionLabel: 'Аймак', otherPlaces: 'Башка жерлер',
  callAgent: 'Чалуу', writeWhatsapp: 'WhatsApp', writeTelegram: 'Telegram',
  waBubble: 'WhatsApp\'ка жазуу', waPick: 'Кимге жазасыз',
  tourTitle: 'Виртуалдык тур', tourFlag: 'тур',
  retouched: 'Айрым сүрөттөрдөн жашоочулардын буюмдары алынып салынган. Батирдин өзү өзгөртүлгөн эмес.',
  confirmedPrice: 'Агент бааны жана жеткиликтүүлүктү ырастады',
  agentLeads: 'Объектти алып баруучу',
  agentYears: (n) => `кыймылсыз мүлктө ${n} жыл`,
  agentRegistry: (no) => `Риэлторлор реестринде: ${no}`,
  agentRegistryNote: 'Номер администратор тарабынан текшерилген',
  agentsNav: 'Агенттер', agentsTitle: 'Объекттерди ким алып барат',
  agentsLede: 'Каталогдогу ар бир объектти келишими бар адам алып барат.',
  agentsEmpty: 'Азырынча эч кимде жарыяланган объект жок.',
  agentObjects: (n) => `каталогдо ${n} объект`,
  agentNotFound: 'Мындай агент сайтта жок',
  toAgents: '← Бардык агенттер', agentOf: 'Агенттин объекттери',
  partnerShare: (rate) => `өнөктөшкө ${rate}%`,
  partnerFee: (sum) => `өнөктөшкө ${sum}`, partnerUnset: 'өнөктөшкө: көрсөтүлгөн эмес',
  partnerNone: 'комиссия бөлүшүлбөйт',
  descMore: 'Толук көрсөтүү', descLess: 'Жыйуу',
  partnerOnlyAgents: 'Соброкеридж. Кабинетке кирген агенттерге гана көрүнөт',
  agentOpen: 'Объекттерди көрүү →', agentNoObjects: 'Азырынча жарыяланган объект жок. Агентке чалыңыз — иштеги варианттарды айтып берет.',
  notFound: 'Барак табылган жок',
  notFoundLede: 'Мындай барак жок же жок кылынган.',
  notFoundLedeObject: 'Объект жарыядан алынган же сатылган болушу мүмкүн.',
  seeWhatIsThere: 'Азыр эмне бар экенин көрүү →',
  viewObject: 'Объектти көрүү',
  leadNote: 'Арыз ушул объектти жүргүзгөн агентке барат. Телефонду ал гана көрөт.',
  yourName: 'Атыңыз', phone: 'Телефон',
  phoneNote: 'Ушул номер аркылуу агент байланышат. Башка эч ким көрбөйт.',
  whenConvenient: 'Качан көрүүгө ыңгайлуу', sendRequest: 'Арыз калтыруу',
  sending: 'Жөнөтүлүүдө…', sent: 'Арыз жөнөтүлдү.',
  sentNote: (a) => `«${a}» объектин жүргүзгөн агент калтырылган номерге чалат.`,
  callNow: 'Азыр чалуу', salesDept: 'Liberterra агенттери',
  errPhone: 'Телефон номерин текшериңиз: ушул номер аркылуу байланышабыз.',
  errName: 'Атыңызды жана билдирүүнү текшериңиз.',
  errMany: 'Бул номерден арыздар өтө көп. Бир сааттан кийин аракет кылыңыз.',
  errGone: 'Бул объект эми сатылбайт.',
  errGeneric: 'Арызды жөнөтүү мүмкүн болгон жок. Кайра аракет кылыңыз.',
  roomsShort: 'бөлмө', sqm: 'м²', floorShort: 'кабат', priceHint: '120 000',
  namePlaceholder: 'Азамат', phonePlaceholder: '+996 700 00 00 00',
  messageLabel: 'Сурооңуз же ыңгайлуу убакыт (милдеттүү эмес)',
  messagePlaceholder: 'Ишембиде күндүз көрсө болобу?', honeypotLabel: 'Сайт',
  siteTitle: 'Бишкектеги кыймылсыз мүлк: ижара жана сатуу',
  siteDescription: 'Liberterra: Бишкектеги батирлер, үйлөр жана коммерциялык мүлк.',
  drawingAlt: 'Сүрөттүн ордуна тартылган сүрөт',
  shotsAll: (n) => `Бардык сүрөттөр: ${n}`,
  shotOpen: (i) => `${i}-сүрөттү ачуу`,
  shotPrev: 'Мурунку сүрөт', shotNext: 'Кийинки сүрөт', shotClose: 'Жабуу', shotsLabel: 'Объекттин сүрөттөрү',
  forAgentsShort: 'Кирүү',
  city: 'Бишкек',
  tabBuy: 'Сатып алуу', tabRent: 'Ижарага алуу',
  moreFilters: 'Кошумча чыпкалар', priceFrom: 'Баасы',
  reqNav: 'Арыз калтыруу',
  reqTitle: 'Эмне издеп жатасыз?',
  reqLede: 'Каталогдон туура келгенин таппадыңызбы — эмне керектигин жазыңыз. Арызды агент карап, ачык жарыяланбаганын сунуштайт.',
  reqDeal: 'Эмне издеп жатасыз', reqBuy: 'Сатып алуу', reqRent: 'Ижарага алуу',
  reqType: 'Турак жайдын түрү', reqRooms: 'Бөлмө', reqCity: 'Шаар',
  reqFloor: 'Кабат', floorAny: 'Маанилүү эмес', floorNotFirst: 'Биринчи эмес',
  floorNotLast: 'Акыркы эмес', floorNotFirstLast: 'Биринчи да, акыркы да эмес',
  reqDistrict: 'Район',
  reqDistrictAny: 'Бардык райондор',
  reqDistrictOwn: (typed) => `Өзүңүздүкүн көрсөтүү: «${typed}»`,
  reqBudget: 'Бюджет',
  reqWishes: 'Эмне маанилүү', reqWishesHint: 'Биринчи кабат керек эмес, лифт жана унаа токтотуучу жай керек',
  reqWhatsapp: 'Бул номерде WhatsApp бар',
  reqConsent: 'Арызды алган агентке телефонумду көрсөтүүгө уруксат берем',
  reqConsentHint: 'Болбосо агент издөө шарттарын гана көрөт жана чала албайт.',
  reqSend: 'Арыз жөнөтүү', reqSending: 'Жөнөтүлүүдө…',
  reqSent: 'Арыз кабыл алынды.',
  reqSentNote: 'Агент бир сааттын ичинде байланышат. Эртерээк тапсак — эртерээк чалабыз.',
  reqErrPhone: 'Телефон номерин текшериңиз: ушул номер аркылуу байланышабыз.',
  reqErrInput: 'Толтурулган талааларды текшериңиз.',
  reqLowBudgetHead: (floor) => `Арыз жөнөтүлгөн жок: ${floor} керек`,
  reqLowBudget: (floor, basedOn) =>
    `Мындай баада базарда бир дагы вариант жок: эң арзаны — ${floor}`
    + ` (${basedOn} жарнама боюнча).`,
  reqUseFloor: 'Ушул сумманы коюу',
  spaceGroups: { housing: 'Турак жай', commercial: 'Коммерция', workplace: 'Жумуш орду' },
  spaceTypes: {
    flat: 'Батир', room: 'Бөлмө, подселение', house: 'Үй',
    townhouse: 'Таунхаус', land: 'Участок', garage: 'Гараж, паркинг',
    office: 'Офис', cabinet: 'Кабинет', building: 'Имарат толугу менен',
    retail: 'Соода жайы', warehouse: 'Склад', production: 'Өндүрүш',
    desk: 'Коворкингдеги жумуш орду',
  },
  reqTerm: 'Ижара мөөнөтү', reqTermHint: 'Күндөп, айга же жылга — бул ар башка объекттер',
  reqTermFrom: 'баштап', reqTermTo: 'чейин', reqTermDays: 'күн',
  termPresets: {
    daily: 'Күндөп', months3: '3 айга чейин',
    months6: '3–6 ай', year: 'Жылдан',
  },
  reqErrMany: 'Бул номерден бүгүн бир нече арыз келди. Бизге түз чалыңыз.',
  reqErrGeneric: 'Арызды жөнөтүү мүмкүн болгон жок. Кайра аракет кылыңыз.',
  reqWhy1: 'Бир сааттын ичинде жооп беребиз',
  reqWhy2: 'Ачык каталогдо жоктурун көрсөтөбүз',
  reqWhy3: 'Телефонуңузду бир агент гана көрөт',
  reqSideLegend: 'Сизге эмне керек',
  reqSideFind: 'Ижарага алуу же сатып алуу', reqSideOwn: 'Ижарага берүү же сатуу',
  reqOwnTitle: 'Ижарага берүү же сатуу',
  reqOwnLede: 'Объектиңизди калтырыңыз — агент чалып, деталдарды тактап, жарнаманы өзү түзөт. Сүрөткө тартуунун жана толтуруунун кереги жок.',
  reqOwnDeal: 'Эмне кылгыңыз келет', reqSell: 'Сатуу', reqLet: 'Ижарага берүү',
  reqAddress: 'Дарек', reqAddressHint: 'Чүй 120, 5-бат.', reqPrice: 'Баасы',
  reqOwnWishes: 'Эмнени билүү керек',
  reqOwnWishesHint: 'Жаңы ремонт, эмерек калат, январдан бош',
  reqOwnWhy1: 'Бир сааттын ичинде чалабыз',
  reqOwnWhy2: 'Жарнаманы жана сүрөттөрдү агент жасайт',
  reqOwnWhy3: 'Телефонуңузду бир агент гана көрөт',
  reqOwnSentNote: 'Агент бир сааттын ичинде чалып, деталдарды тактайт жана сүрөткө тартууга макулдашат.',
  heroCall: 'Керектүүсүн таппадыңызбы же өзүңүз ижарага бергиңиз келеби?',
  heroAsk: 'Ижарага алуу же сатып алуу', heroOwn: 'Ижарага берүү же сатуу',
  heroNote: 'Акысыз — арыз калтырсаңыз эле болду. Варианттарды текшерилген агенттер тандайт.',
  pitchEyebrow: 'Ылайыктуусун таппадыңызбы?',
  pitchTitle: 'Эмне издеп жатканыңызды жазыңыз — агенттер издеп беришет',
  pitchLede: 'Каталогдо ырасталган жана бош объекттер гана бар. Калганын агенттер билет, бирок жарыялабайт: ээси сураган, объект даярдалып жатат, баа талкууланууда. Арыз ошол катмарды ачат.',
  pitchButton: 'Арыз калтыруу',
  pitchStep1: 'Эмне керектигин жазасыз', pitchStep1Note: 'Эки мүнөт, телефон гана милдеттүү',
  pitchStep2: 'Арызды агенттер көрөт', pitchStep2Note: 'Бир сааттын ичинде жооп беребиз — бул норматив',
  pitchStep3: 'Сизге варианттар келет', pitchStep3Note: 'Кийин пайда болсо — чалабыз, арыз иште калат',
  themeSwitch: 'Жарык же караңгы тема',
  tabDaily: 'Суткасына', tabShared: 'Подселение',
  forShared: 'Подселение менен бөлмөлөр',
  mapNav: 'Карта',
  mapTitle: 'Картадагы каталог',
  mapLead: 'Liberterra объекттери Бишкектин картасында: баасы түздөн-түз белгиде.',
  mapMove: 'Картаны жылдырганда издөө',
  mapEmpty: 'Картанын бул бөлүгүндө эч нерсе жок. Жылдырыңыз же чыпкаларды алып салыңыз.',
  mapLoading: 'Издеп жатабыз…',
  mapMoney: 'Баалар',
  areaFrom: 'Аянты, м²-ден', areaTo: 'Аянты, м²-ге чейин',
  searchLabel: 'Издөө', searchHint: 'көчө, район, ТҮК',
  mapPartial: (shown, total) => `${total} ичинен ${shown} көрсөтүлдү — картаны жакындатыңыз.`,
  mapFix: 'Картада ката барбы? OpenStreetMap’ке билдириңиз',
  mln: ' млн', thd: ' миң', somShort: ' с',
  alsoShort: 'Кыска мөөнөттүү ижараны да көрсөтүү',
  alsoShortHint: 'Бир айдан аз мөөнөткө берилген батирлер, хостелдер жана иш орундар.',
  forDaily: 'Суткасына',
  perDay: '/сутка',
  kinds: { flat: 'батир', room: 'бөлмө, подселение', house: 'үй', townhouse: 'таунхаус',
           land: 'жер тилкеси', commercial: 'коммерциялык', garage: 'гараж',
           office: 'офис', cabinet: 'кабинет', desk: 'иш орун',
           building: 'имарат', retail: 'дүкөн',
           warehouse: 'кампа', production: 'цех', container: 'соода контейнери',
           agriculture: 'айыл чарба жери', catering: 'ашхана', hotel: 'мейманкана',
           auto: 'автосервис', beauty: 'сулуулук салону', medical: 'медайкел' },
};

const en: Dict = {
  kpTitle: 'Picked for you', kpFrom: (a) => `Selected by ${a}`,
  kpLead: 'Mark what suits you and what does not — your agent will see it and call back.',
  kpLiked: 'Like it', kpRejected: 'Not for me',
  kpGone: 'This selection was not found. The link may be out of date — ask your agent for a new one.',
  kpCall: 'Call',
  trustTotal: 'listings in the base', trustConfirmed: 'confirmed this week',
  trustAgents: 'agents keep it current', trustFresh: 'added this week',
  chipAll: 'All', viewList: 'List', viewMap: 'Map',
  capturePhone: '+996 ___ ______', captureGo: 'Find it for me',
  captureSent: 'Request received — an agent will be in touch.',
  captureFail: 'Could not send. Please check the number.',
  captureLead: 'Leave a number — agents will search on exactly these terms.',
  cenaTitle: 'Price proposal',
  cenaFrom: (a) => `Proposed by ${a}`,
  cenaLead: 'The decision is yours. Nothing changes until you answer.',
  cenaNow: 'Now', cenaNew: 'Proposed', cenaWhy: 'Why',
  cenaYes: 'I agree', cenaNo: 'I disagree',
  cenaWait: 'Saving your answer…',
  cenaApproved: 'Thank you. The new price is in effect — your agent will be in touch.',
  cenaDeclined: 'Thank you, the price stays as it was. Your agent will be in touch.',
  cenaGone: 'Proposal not found. The link may be out of date — ask your agent.',
  cenaFail: 'Could not save your answer. Please try again.',
  favLoading: 'Loading…',
  favAdd: 'Save', favRemove: 'Remove from saved', favNav: 'Saved',
  favTitle: 'Saved listings',
  favEmpty: 'Nothing saved yet.',
  favEmptyHow: 'Tap ♡ on a listing — saved ones gather here, and you can send the whole set to an agent in one tap.',
  favSend: 'Send to an agent', favSendNote: 'An agent will look through your picks, call you back and arrange viewings.',
  favSent: 'Your picks have been sent.',
  favSentNote: 'An agent will look at what you picked and call the number you left.',
  favClear: 'Clear',
  share: 'Share', shareCopied: 'Link copied',
  forAgents: 'Agent login', agency: 'Liberterra', phones: 'Phones',
  sections: 'Sections', agencyLine: (place) => `A platform for professionals, ${place}`,
  country: 'Kyrgyzstan',
  cabinetLine: 'The agent cabinet and CRM are behind the agent login.',
  tgGroup: 'Telegram group',
  tgGroupLine: 'New requests and listings land there as they come in.',
  tgGroupJoin: 'Join the group',
  tgGroupInvite: 'We post Bishkek requests and listings to our Telegram group — that is where they appear first.',
  heroTitle: 'Find your space for comfortable', heroEm: 'living and work',
  deal: 'Deal', anyDeal: 'Any', sale: 'For sale', rent: 'For rent',
  kind: 'Type', anyKind: 'Any', rooms: 'Rooms', anyRooms: 'Any',
  priceTo: 'Price up to', search: 'Show', searchCount: (n) => `Show ${n}`,
  reset: 'clear',
  forSale: 'For sale', forRent: 'For rent',
  sortFresh: 'Recently confirmed', sortCheap: 'Lowest price', sortBig: 'Largest area',
  nothingFound: 'Nothing matched these filters. Try widening the search — for example, remove the price limit.',
  nothingYet: 'No published listings yet.',
  emptyAsk: 'Nothing in the catalogue matches — which does not mean nothing exists. Agents know listings that are not published yet.',
  emptyAskGo: 'Tell us what you need',
  emptyTab: 'Nothing in this tab yet.',
  moneySwitch: 'Currency',
  priceFromAd: 'as listed', perMeter: 'Price per m²', commercialPlace: 'commercial space',
  rateNote: (date) => `Converted at the National Bank rate of ${date}`,
  waText: (address, price, url) =>
    `Hello! I am writing from the Liberterra website about: ${address}, ${price}.\n`
    + `${url}\n\nIs this listing still available?`,
  otherDeal: (n) => `The other tab has ${n} right now`,
  otherDealGo: 'Open it',
  catalogDown: 'the catalogue is temporarily unavailable',
  pageOf: (c, n) => `page ${c} of ${n}`, back: '← back', forward: 'next →',
  perMonth: ' / month', confirmedBy: 'Agent confirmed',
  today: 'today', yesterday: 'yesterday',
  daysAgo: (n) => `${n} ${n === 1 ? 'day' : 'days'} ago`,
  objectsCount: (n) => `${n} ${n === 1 ? 'listing' : 'listings'}`,
  toAll: '← All listings', about: 'About this property', published: 'Published',
  roomsLabel: 'Rooms', areaLabel: 'Area', floorLabel: 'Floor', floorOf: 'of',
  zoneLabel: 'District', cityLabel: 'City',
  zoneSearch: 'Search…', zoneNone: 'No such district in the list',
  regionLabel: 'Region', otherPlaces: 'Other places',
  callAgent: 'Call', writeWhatsapp: 'WhatsApp', writeTelegram: 'Telegram',
  waBubble: 'Message us on WhatsApp', waPick: 'Who to message',
  tourTitle: 'Virtual tour', tourFlag: 'tour',
  retouched: 'Personal belongings were removed from some photos. The flat itself is unchanged.',
  confirmedPrice: 'Agent confirmed the price and availability',
  agentLeads: 'Listing agent',
  agentYears: (n) => `${n} ${n === 1 ? 'year' : 'years'} in real estate`,
  agentRegistry: (no) => `Realtor registry no.: ${no}`,
  agentRegistryNote: 'Verified by the administrator',
  agentsNav: 'Agents', agentsTitle: 'Who handles the listings',
  agentsLede: 'Every listing in the catalogue is handled by a person with a contract.',
  agentsEmpty: 'No one has published listings yet.',
  agentObjects: (n) => `${n} ${n === 1 ? 'listing' : 'listings'} in the catalogue`,
  agentNotFound: 'No such agent on this site',
  toAgents: '← All agents', agentOf: 'Listings of this agent',
  partnerShare: (rate) => `to the partner ${rate}%`,
  partnerFee: (sum) => `to the partner ${sum}`, partnerUnset: 'partner fee: not specified',
  partnerNone: 'commission not shared',
  descMore: 'Show full description', descLess: 'Show less',
  partnerOnlyAgents: 'Co-brokerage. Visible only to signed-in agents',
  agentOpen: 'See listings →', agentNoObjects: 'No published listings yet. Call the agent to hear what is in progress.',
  notFound: 'Page not found',
  notFoundLede: 'This page does not exist or has been removed.',
  notFoundLedeObject: 'The listing may have been withdrawn or sold.',
  seeWhatIsThere: 'See what is available now →',
  viewObject: 'Book a viewing',
  leadNote: 'Your request goes to the agent handling this property. Only they see your phone number.',
  yourName: 'Your name', phone: 'Phone',
  phoneNote: 'The agent will call you on this number. Nobody else sees it.',
  whenConvenient: 'When it suits you', sendRequest: 'Send request',
  sending: 'Sending…', sent: 'Request sent.',
  sentNote: (a) => `The agent handling ${a} will call you on the number you left.`,
  callNow: 'Call now', salesDept: 'Liberterra agents',
  errPhone: 'Check the phone number — the agent will call you on it.',
  errName: 'Check your name and message.',
  errMany: 'Too many requests from this number right now. Please try again in an hour.',
  errGone: 'This property is no longer available.',
  errGeneric: 'The request could not be sent. Please try again.',
  roomsShort: 'rooms', sqm: 'm²', floorShort: 'floor', priceHint: '120,000',
  namePlaceholder: 'Azamat', phonePlaceholder: '+996 700 00 00 00',
  messageLabel: 'Question or a convenient time (optional)',
  messagePlaceholder: 'Could I see it on Saturday afternoon?', honeypotLabel: 'Website',
  siteTitle: 'Real estate in Bishkek: for sale and for rent',
  siteDescription: 'Liberterra: flats, houses and commercial property in Bishkek.',
  drawingAlt: 'Drawing shown instead of a photo',
  shotsAll: (n) => `All photos: ${n}`,
  shotOpen: (i) => `Open photo ${i}`,
  shotPrev: 'Previous photo', shotNext: 'Next photo', shotClose: 'Close', shotsLabel: 'Property photos',
  forAgentsShort: 'Log in',
  city: 'Bishkek',
  tabBuy: 'Buy', tabRent: 'Rent',
  moreFilters: 'More filters', priceFrom: 'Price from',
  reqNav: 'Leave a request',
  reqTitle: 'What are you looking for?',
  reqLede: 'Nothing in the catalogue fits? Tell us what you need. An agent will take it up and show you what is not listed publicly yet.',
  reqDeal: 'What are you looking for', reqBuy: 'Buy', reqRent: 'Rent',
  reqType: 'Property type', reqRooms: 'Rooms', reqCity: 'City',
  reqFloor: 'Floor', floorAny: 'Any', floorNotFirst: 'Not the first',
  floorNotLast: 'Not the top', floorNotFirstLast: 'Neither first nor top',
  reqDistrict: 'District',
  reqDistrictAny: 'Any district',
  reqDistrictOwn: (typed) => `Use my own: “${typed}”`,
  reqBudget: 'Budget up to',
  reqWishes: 'What matters', reqWishesHint: 'Not the ground floor; a lift and parking are a must',
  reqWhatsapp: 'WhatsApp is available on this number',
  reqConsent: 'I allow my phone number to be shown to the agent who takes this request',
  reqConsentHint: 'Without it the agent sees only the search parameters and cannot call you.',
  reqSend: 'Send request', reqSending: 'Sending…',
  reqSent: 'Request received.',
  reqSentNote: 'An agent will contact you within the hour. If we find something sooner, we call sooner.',
  reqErrPhone: 'Check the phone number — the agent will call you on it.',
  reqErrInput: 'Please check the fields you filled in.',
  reqLowBudgetHead: (floor) => `Not submitted: ${floor} or more is needed`,
  reqLowBudget: (floor, basedOn) =>
    `There is nothing at that price on the market: the cheapest is ${floor}`
    + ` (based on ${basedOn} listings).`,
  reqUseFloor: 'Use this amount',
  spaceGroups: { housing: 'Housing', commercial: 'Commercial', workplace: 'Workplace' },
  spaceTypes: {
    flat: 'Flat', room: 'Room, shared', house: 'House',
    townhouse: 'Townhouse', land: 'Land', garage: 'Garage, parking',
    office: 'Office', cabinet: 'Private room in an office', building: 'Whole building',
    retail: 'Retail space', warehouse: 'Warehouse', production: 'Production',
    desk: 'Desk in a coworking space',
  },
  reqTerm: 'Rental term', reqTermHint: 'Nightly, monthly or yearly — different listings, different prices',
  reqTermFrom: 'from', reqTermTo: 'to', reqTermDays: 'days',
  termPresets: {
    daily: 'Nightly', months3: 'Up to 3 months',
    months6: '3–6 months', year: 'A year or more',
  },
  reqErrMany: 'Several requests from this number today already. Please call us directly.',
  reqErrGeneric: 'The request could not be sent. Please try again.',
  reqWhy1: 'We answer within the hour',
  reqWhy2: 'We show what is not publicly listed yet',
  reqWhy3: 'One agent sees your number, not the whole market',
  reqSideLegend: 'What brings you here',
  reqSideFind: 'Rent or buy', reqSideOwn: 'Let or sell',
  reqOwnTitle: 'Let or sell your property',
  reqOwnLede: 'Leave the property — an agent calls you back, checks the details and writes the listing. No photos or forms on your side.',
  reqOwnDeal: 'What do you want to do', reqSell: 'Sell', reqLet: 'Let',
  reqAddress: 'Address', reqAddressHint: 'Chuy 120, apt. 5', reqPrice: 'Price',
  reqOwnWishes: 'Worth knowing',
  reqOwnWishesHint: 'Recently renovated, furniture stays, free from January',
  reqOwnWhy1: 'We call back within an hour',
  reqOwnWhy2: 'The agent writes the listing and takes the photos',
  reqOwnWhy3: 'One agent sees your number, not the whole market',
  reqOwnSentNote: 'An agent will call within an hour to check the details and arrange the photos.',
  heroCall: 'Not finding it, or letting a place of your own?',
  heroAsk: 'Rent or buy', heroOwn: 'Let or sell',
  heroNote: 'Free — all it takes is a request. Verified agents do the searching.',
  pitchEyebrow: 'Nothing fits?',
  pitchTitle: 'Describe what you need — agents do the searching',
  pitchLede: 'The catalogue holds only what is confirmed and available. Agents know the rest but do not publish it: the owner asked them not to, the place is still being prepared, the price is under discussion. A request opens that layer to you.',
  pitchButton: 'Send a request',
  pitchStep1: 'You describe what you need', pitchStep1Note: 'Two minutes; only the phone number is required',
  pitchStep2: 'Agents see the request', pitchStep2Note: 'We answer within the hour — a standard, not a promise',
  pitchStep3: 'They bring you options', pitchStep3Note: 'If it appears later, we call: the request stays open',
  themeSwitch: 'Light or dark theme',
  tabDaily: 'Daily', tabShared: 'Shared',
  forShared: 'Rooms in shared flats',
  mapNav: 'Map',
  mapTitle: 'Catalogue on the map',
  mapLead: 'Liberterra listings on the map of Bishkek, price right on the pin.',
  mapMove: 'Search as I move the map',
  mapEmpty: 'Nothing in this part of the map. Pan out or clear the filters.',
  mapLoading: 'Searching…',
  mapMoney: 'Prices in',
  areaFrom: 'Area from, m²', areaTo: 'Area to, m²',
  searchLabel: 'Search', searchHint: 'street, district, complex',
  mapPartial: (shown, total) => `Showing ${shown} of ${total} — zoom in or narrow the search.`,
  mapFix: 'Something wrong on the map? Tell OpenStreetMap',
  mln: 'M', thd: 'K', somShort: ' som',
  alsoShort: 'Include short lets',
  alsoShortHint: 'Flats, hostels and desks let for less than a month.',
  forDaily: 'By the day',
  perDay: '/day',
  kinds: { flat: 'flat', room: 'room, shared', house: 'house', townhouse: 'townhouse',
           land: 'land', commercial: 'commercial', garage: 'garage',
           office: 'office', cabinet: 'private office', desk: 'coworking desk',
           building: 'whole building', retail: 'shop',
           warehouse: 'warehouse', production: 'workshop', container: 'retail container',
           agriculture: 'farmland', catering: 'restaurant space', hotel: 'hotel',
           auto: 'car service', beauty: 'beauty salon', medical: 'medical centre' },
};

const zh: Dict = {
  kpTitle: '为您挑选', kpFrom: (a) => `由 ${a} 挑选`,
  kpLead: '标出合适与不合适的房源，经纪人会看到并回电。',
  kpLiked: '喜欢', kpRejected: '不合适',
  kpGone: '未找到该收藏。链接可能已过期，请向经纪人索取新链接。',
  kpCall: '致电',
  trustTotal: '套房源在库', trustConfirmed: '本周已确认',
  trustAgents: '位经纪人维护', trustFresh: '本周新增',
  chipAll: '全部', viewList: '列表', viewMap: '地图',
  capturePhone: '+996 ___ ______', captureGo: '帮我找',
  captureSent: '已收到，经纪人会与您联系。',
  captureFail: '发送失败，请检查号码。',
  captureLead: '留下号码——经纪人会按同样的条件为您寻找。',
  cenaTitle: '价格建议',
  cenaFrom: (a) => `建议人：${a}`,
  cenaLead: '由您决定。在您答复之前，价格不会改变。',
  cenaNow: '当前', cenaNew: '建议', cenaWhy: '原因',
  cenaYes: '同意', cenaNo: '不同意',
  cenaWait: '正在保存您的答复…',
  cenaApproved: '谢谢。新价格已生效，经纪人会与您联系。',
  cenaDeclined: '谢谢，价格保持不变。经纪人会与您联系。',
  cenaGone: '未找到该建议。链接可能已过期，请联系经纪人。',
  cenaFail: '未能保存您的答复，请重试。',
  favLoading: '加载中…',
  favAdd: '收藏', favRemove: '取消收藏', favNav: '收藏',
  favTitle: '收藏的房源',
  favEmpty: '暂时还没有收藏。',
  favEmptyHow: '在房源上点击 ♡，收藏会集中在这里，可以一键发送给经纪人。',
  favSend: '发送给经纪人', favSendNote: '经纪人会查看您的收藏，回电并安排看房。',
  favSent: '已发送。',
  favSentNote: '经纪人会查看您挑选的房源，并拨打您留下的号码。',
  favClear: '清空',
  share: '分享', shareCopied: '链接已复制',
  forAgents: '经纪人登录', agency: 'Liberterra', phones: '电话',
  sections: '栏目', agencyLine: (place) => `${place}房产专业人士平台`,
  country: '吉尔吉斯斯坦',
  cabinetLine: '经纪人工作台与 CRM 需登录后使用。',
  tgGroup: 'Telegram 群组',
  tgGroupLine: '新的需求与房源会即时发布到群里。',
  tgGroupJoin: '加入群组',
  tgGroupInvite: '比什凯克的需求与房源都会发布到我们的 Telegram 群组，那里最先看到。',
  heroTitle: '找到适合您的', heroEm: '居住与工作空间',
  deal: '交易', anyDeal: '不限', sale: '出售', rent: '出租',
  kind: '类型', anyKind: '不限', rooms: '房间数', anyRooms: '不限',
  priceTo: '价格上限', search: '查找', searchCount: (n) => `查找 ${n} 套`,
  reset: '清除',
  forSale: '出售', forRent: '出租',
  sortFresh: '最近确认优先', sortCheap: '价格从低到高', sortBig: '面积从大到小',
  nothingFound: '没有符合条件的房源。可以放宽筛选，例如取消价格上限。',
  nothingYet: '暂无已发布的房源。',
  emptyAsk: '目录中暂无匹配的房源，但这不代表没有。经纪人掌握着尚未公开发布的房源。',
  emptyAskGo: '告诉我们您的需求',
  emptyTab: '此标签页暂时没有房源。',
  moneySwitch: '货币',
  priceFromAd: '广告中价格', perMeter: '每平方米价格', commercialPlace: '商业用房',
  rateNote: (date) => `按吉尔吉斯国家银行 ${date} 汇率换算`,
  waText: (address, price, url) =>
    `您好！我从 Liberterra 网站看到这套房源：${address}，${price}。\n`
    + `${url}\n\n请问该房源还在吗？`,
  otherDeal: (n) => `另一个标签页现有 ${n} 套`,
  otherDealGo: '查看',
  catalogDown: '目录暂时无法访问',
  pageOf: (c, n) => `第 ${c} 页 / 共 ${n} 页`, back: '← 上一页', forward: '下一页 →',
  perMonth: ' / 月', confirmedBy: '经纪人确认于',
  today: '今天', yesterday: '昨天',
  daysAgo: (n) => `${n} 天前`,
  objectsCount: (n) => `${n} 套房源`,
  toAll: '← 返回全部房源', about: '房源介绍', published: '发布时间',
  roomsLabel: '房间数', areaLabel: '面积', floorLabel: '楼层', floorOf: '/',
  zoneLabel: '区域', cityLabel: '城市',
  zoneSearch: '搜索…', zoneNone: '列表中没有该区域',
  regionLabel: '地区', otherPlaces: '其他地方',
  callAgent: '拨打电话', writeWhatsapp: 'WhatsApp', writeTelegram: 'Telegram',
  waBubble: '用 WhatsApp 联系我们', waPick: '联系谁',
  tourTitle: '全景看房', tourFlag: '全景',
  retouched: '部分照片已移除住户私人物品，房屋本身未作改动。',
  confirmedPrice: '经纪人已确认价格与可售状态',
  agentLeads: '负责经纪人',
  agentYears: (n) => `从事房地产 ${n} 年`,
  agentRegistry: (no) => `房地产经纪人登记号：${no}`,
  agentRegistryNote: '已由管理员核验',
  agentsNav: '经纪人', agentsTitle: '谁在负责这些房源',
  agentsLede: '目录中的每套房源都由持有委托合同的经纪人负责。',
  agentsEmpty: '目前还没有人发布房源。',
  agentObjects: (n) => `目录中有 ${n} 套房源`,
  agentNotFound: '本站没有这位经纪人',
  toAgents: '← 全部经纪人', agentOf: '该经纪人的房源',
  partnerShare: (rate) => `给合作方 ${rate}%`,
  partnerFee: (sum) => `给合作方 ${sum}`, partnerUnset: '合作佣金：未注明',
  partnerNone: '不分佣金',
  descMore: '显示全部', descLess: '收起',
  partnerOnlyAgents: '联合经纪。仅登录的经纪人可见',
  agentOpen: '查看房源 →', agentNoObjects: '暂无已发布的房源。请致电经纪人了解在售情况。',
  notFound: '页面未找到',
  notFoundLede: '此页面不存在或已被删除。',
  notFoundLedeObject: '该房源可能已下架或已售出。',
  seeWhatIsThere: '看看现在有哪些房源 →',
  viewObject: '预约看房',
  leadNote: '您的请求将发送给负责该房源的经纪人，只有他能看到您的电话。',
  yourName: '您的称呼', phone: '电话',
  phoneNote: '经纪人将拨打此号码与您联系，其他人看不到。',
  whenConvenient: '方便看房的时间', sendRequest: '提交请求',
  sending: '提交中…', sent: '请求已提交。',
  sentNote: (a) => `负责「${a}」的经纪人会拨打您留下的号码。`,
  callNow: '立即致电', salesDept: 'Liberterra 经纪人',
  errPhone: '请检查电话号码，经纪人将拨打此号码。',
  errName: '请检查姓名和留言。',
  errMany: '该号码的请求过多，请一小时后再试。',
  errGone: '该房源已不可用。',
  errGeneric: '请求发送失败，请重试。',
  roomsShort: '室', sqm: '平米', floorShort: '层', priceHint: '120 000',
  namePlaceholder: '您的称呼', phonePlaceholder: '+996 700 00 00 00',
  messageLabel: '问题或方便的时间（可选）',
  messagePlaceholder: '周六下午可以看房吗？', honeypotLabel: '网站',
  siteTitle: '比什凯克房产：出售与出租',
  siteDescription: 'Liberterra：比什凯克的公寓、住宅与商业地产。',
  drawingAlt: '以插图代替照片',
  shotsAll: (n) => `全部照片：${n}`,
  shotOpen: (i) => `打开第 ${i} 张照片`,
  shotPrev: '上一张', shotNext: '下一张', shotClose: '关闭', shotsLabel: '房源照片',
  forAgentsShort: '登录',
  city: '比什凯克',
  tabBuy: '购买', tabRent: '租赁',
  moreFilters: '更多筛选', priceFrom: '价格下限',
  reqNav: '提交需求',
  reqTitle: '您在找什么样的房子？',
  reqLede: '目录里没有合适的？写下您的需求。经纪人会跟进，并为您提供尚未公开发布的房源。',
  reqDeal: '您在找什么', reqBuy: '购买', reqRent: '租赁',
  reqType: '房屋类型', reqRooms: '房间数', reqCity: '城市',
  reqFloor: '楼层', floorAny: '不限', floorNotFirst: '非一楼',
  floorNotLast: '非顶层', floorNotFirstLast: '非一楼也非顶层',
  reqDistrict: '区域',
  reqDistrictAny: '不限区域',
  reqDistrictOwn: (typed) => `使用自填：「${typed}」`,
  reqBudget: '预算上限',
  reqWishes: '您的要求', reqWishesHint: '不要一楼，需要电梯和车位',
  reqWhatsapp: '此号码有 WhatsApp',
  reqConsent: '同意将我的电话提供给承接此需求的经纪人',
  reqConsentHint: '不同意时，经纪人只能看到搜索条件，无法与您联系。',
  reqSend: '提交需求', reqSending: '提交中…',
  reqSent: '需求已收到。',
  reqSentNote: '经纪人将在一小时内与您联系；若更早找到合适房源，会更早致电。',
  reqErrPhone: '请检查电话号码，经纪人将拨打此号码。',
  reqErrInput: '请检查已填写的内容。',
  reqLowBudgetHead: (floor) => `未提交：至少需要 ${floor}`,
  reqLowBudget: (floor, basedOn) =>
    `市场上没有这个价位的房源，最低为 ${floor}（依据 ${basedOn} 条房源）。`,
  reqUseFloor: '使用该金额',
  spaceGroups: { housing: '住宅', commercial: '商业', workplace: '办公位' },
  spaceTypes: {
    flat: '公寓', room: '合租房间', house: '独栋',
    townhouse: '联排别墅', land: '地块', garage: '车库、车位',
    office: '写字楼', cabinet: '独立办公间', building: '整栋楼',
    retail: '商铺', warehouse: '仓库', production: '生产场地',
    desk: '共享办公工位',
  },
  reqTerm: '租期', reqTermHint: '按日、按月或按年——房源和价格都不同',
  reqTermFrom: '从', reqTermTo: '到', reqTermDays: '天',
  termPresets: {
    daily: '按日', months3: '3 个月以内',
    months6: '3–6 个月', year: '一年以上',
  },
  reqErrMany: '该号码今天已提交多次。请直接致电我们。',
  reqErrGeneric: '提交失败，请重试。',
  reqWhy1: '一小时内回复',
  reqWhy2: '提供尚未公开的房源',
  reqWhy3: '只有一位经纪人能看到您的号码',
  reqSideLegend: '您需要什么',
  reqSideFind: '租房或买房', reqSideOwn: '出租或出售',
  reqOwnTitle: '出租或出售',
  reqOwnLede: '留下房源信息，经纪人会回电核实并代您发布，无需您拍照或填写表格。',
  reqOwnDeal: '您想做什么', reqSell: '出售', reqLet: '出租',
  reqAddress: '地址', reqAddressHint: '楚河大街120号 5室', reqPrice: '价格',
  reqOwnWishes: '需要说明的情况',
  reqOwnWishesHint: '新装修，家具留下，1月起可入住',
  reqOwnWhy1: '一小时内回电',
  reqOwnWhy2: '房源信息和照片由经纪人完成',
  reqOwnWhy3: '只有一位经纪人能看到您的号码',
  reqOwnSentNote: '经纪人将在一小时内回电，核实细节并约定拍照时间。',
  heroCall: '没找到合适的，或者您想出租出售？',
  heroAsk: '租房或买房', heroOwn: '出租或出售',
  heroNote: '免费——只需提交需求。由平台核验过的经纪人为您挑选。',
  pitchEyebrow: '没有合适的？',
  pitchTitle: '写下您的需求 — 由经纪人去找',
  pitchLede: '目录里只有已确认且可售的房源。其余的经纪人知道，但不公开：业主要求不发布、房子仍在准备、价格尚在商议。提交需求即可进入这一层。',
  pitchButton: '提交需求',
  pitchStep1: '您写下需求', pitchStep1Note: '两分钟，仅电话为必填',
  pitchStep2: '经纪人看到需求', pitchStep2Note: '一小时内回复 — 这是标准，不是口号',
  pitchStep3: '他们为您带来房源', pitchStep3Note: '日后出现也会致电：需求一直有效',
  themeSwitch: '浅色或深色主题',
  tabDaily: '日租', tabShared: '合租',
  forShared: '合租房间',
  mapNav: '地图',
  mapTitle: '地图找房',
  mapLead: 'Liberterra 房源在比什凯克地图上，价格直接标在图钉上。',
  mapMove: '移动地图时搜索',
  mapEmpty: '这一片没有房源。请移动地图或清除筛选。',
  mapLoading: '搜索中…',
  mapMoney: '价格单位',
  areaFrom: '面积从，m²', areaTo: '面积至，m²',
  searchLabel: '搜索', searchHint: '街道、区、小区',
  mapPartial: (shown, total) => `已显示 ${total} 套中的 ${shown} 套，请放大或缩小筛选范围。`,
  mapFix: '地图有误？请告知 OpenStreetMap',
  mln: '百万', thd: '千', somShort: '索姆',
  alsoShort: '同时显示短租',
  alsoShortHint: '按不足一个月出租的公寓、青旅和工位。',
  forDaily: '日租',
  perDay: '/天',
  kinds: { flat: '公寓', room: '单间/合租', house: '独栋', townhouse: '联排别墅',
           land: '地块', commercial: '商业用房', garage: '车库',
           office: '办公室', cabinet: '独立办公间', desk: '联合办公工位',
           building: '整栋楼', retail: '商铺',
           warehouse: '仓库', production: '厂房', container: '商业集装箱',
           agriculture: '农用地', catering: '餐饮用房', hotel: '酒店',
           auto: '汽车服务', beauty: '美容院', medical: '医疗中心' },
};

const DICTS: Record<Lang, Dict> = { ky, ru, en, zh };

export const t = (lang: Lang): Dict => DICTS[lang] ?? DICTS[DEFAULT_LANG];

/** Тип недвижимости на выбранном языке. */
export const kindName = (lang: Lang, kind: string) => t(lang).kinds[kind] ?? kind;

/**
 * Что это за объект словами: кабинет — кабинетом, а не «коммерческой».
 *
 * kind огрублён — на нём держатся фильтр каталога, выгрузка в фид и
 * порог рынка, и дробить его нельзя. Но «коммерческая» на карточке не
 * отвечает на вопрос, что именно сдают. Поэтому показываем subkind.
 *
 * Запасной путь по commercial_type — для объектов, заведённых до
 * появления subkind: у них точный вид есть, но лежит в словаре площадки.
 * Переписывать их задним числом не стали: вывод из словаря площадки
 * угадывает «офис» там, где агент имел в виду кабинет, а подпись,
 * выдуманная за агента, хуже огрублённой.
 *
 * Жилья слой не касается, даже если поле заполнено: агент мог перевести
 * объект из коммерческой в жильё, а значение осталось в записи.
 * Квартира, подписанная складом, — худшее, что эта подпись может сделать.
 */
export const spaceName = (
  lang: Lang,
  o: { kind: string; subkind?: string | null; commercial_type?: string | null },
) => kindName(
  lang,
  o.subkind
    || (o.kind === 'commercial' && commercialCode(o.commercial_type)) || o.kind,
);

/** Срок последнего подтверждения словами. */
export function freshWordIn(lang: Lang, days: number): string {
  const d = t(lang);
  if (days === 0) return d.today;
  if (days === 1) return d.yesterday;
  return d.daysAgo(days);
}

/**
 * Что писать вместо города: сам город или страну.
 *
 * Пока все объекты в одном городе, привязка к нему работает на доверие:
 * местное агентство человек выбирает именно как местное. Появятся объекты
 * в других городах — «Бишкек» в подвале станет неправдой, и вместо него
 * встанет страна.
 *
 * Считается по каталогу, а не правится руками: иначе этот текст устареет
 * ровно в тот день, когда кто-то заведёт объект в Оше, и никто об этом не
 * вспомнит.
 *
 * Пустой каталог — город по умолчанию: сайт без объектов всё равно
 * бишкекский, и говорить «Кыргызстан» не о чем.
 */
export function placeName(cities: string[], d: Dict): string {
  if (cities.length > 1) return d.country;
  return cities[0] ?? d.city;
}
