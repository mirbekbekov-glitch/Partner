/**
 * Тексты политики конфиденциальности и страницы удаления данных.
 *
 * Зачем они вообще появились: Meta не принимает заявку на право
 * threads_keyword_search без двух адресов — политики конфиденциальности и
 * инструкции по удалению данных. Оба адреса показываются людям в окне
 * входа Threads, поэтому писать в них можно только правду о том, что сайт
 * делает на самом деле. Если сайт начнёт собирать что-то новое (аналитику,
 * рекламный пиксель, новую форму), этот файл надо поправить тем же днём.
 *
 * Тексты в одном месте, а не в двух страницах: русский и английский
 * варианты обязаны говорить одно и то же, и расхождение здесь видно сразу.
 * Английский нужен проверяющим Meta, они читают его.
 */

/**
 * Почта для вопросов о данных.
 *
 * ПУСТО НАМЕРЕННО, пока владелец не назовёт адрес: страница без адреса
 * бесполезна, а придуманный адрес хуже, чем никакого. Проверка
 * tests/check-legal.mjs падает, пока здесь пусто, и вместе с ней падает
 * выкладка — так страница не уйдёт на сайт без почты.
 */
export const PRIVACY_EMAIL = '';

/** Оператор данных — так он назван в договорах. */
export const OPERATOR_RU = 'ОсОО «Либертерра», Бишкек, Кыргызская Республика';
export const OPERATOR_EN = 'Liberterra LLC (ОсОО «Либертерра»), Bishkek, Kyrgyz Republic';

/** Дата, с которой действует текст. Меняется при каждой правке смысла. */
export const EFFECTIVE = { ru: '15 декабря 2026 г.', en: 'December 15, 2026' };

export type Section = { h: string; p: string[] };

export const PRIVACY_RU: Section[] = [
  {
    h: 'Кто мы',
    p: [
      `Сайт liberterra.kg и кабинет агентов ведёт ${OPERATOR_RU}. Мы помогаем снять, сдать, купить и продать недвижимость в Бишкеке.`,
    ],
  },
  {
    h: 'Какие данные мы собираем',
    p: [
      'Заявки и обращения с сайта: имя, телефон, текст сообщения и параметры нужного жилья (сделка, район, бюджет, число комнат). Если вы отметили согласие, заявку без контактов можно показать агентам.',
      'Звонки в агентство: номер звонящего, время и длительность разговора и запись разговора, если запись включена у оператора телефонии.',
      'Агенты и сотрудники: имя, почта, телефон, Telegram, время входов и действия в кабинете.',
      'Технические данные: файлы cookie для входа в кабинет, избранного, языка и темы оформления. Просмотры объявлений мы считаем числом за день, без привязки к человеку. Сторонней аналитики и рекламных трекеров на сайте нет.',
      'Threads. Наш бизнес-аккаунт подключается к Threads через официальный вход Meta. Мы получаем токен доступа и имя этого аккаунта. С правом на поиск по ключевым словам мы ищем публичные посты о недвижимости и сохраняем: номер и ссылку поста, ник автора, текст поста (вместе с контактами, если автор сам их опубликовал), время публикации, наш разбор поста (вид сделки и тип жилья) и состояние нашего ответа. Закрытые данные, личные сообщения и списки подписчиков мы не получаем.',
    ],
  },
  {
    h: 'Зачем',
    p: [
      'Чтобы отвечать на заявки, подбирать жильё, вести сделки и учёт звонков.',
      'Посты из Threads нужны, чтобы наш аккаунт находил людей, которые публично ищут или предлагают жильё, и отвечал им под постом от имени агентства. По умолчанию ответ отправляет сотрудник вручную. Данные из Threads не продаются, не передаются рекламным сетям и не используются для рекламы.',
    ],
  },
  {
    h: 'Кому данные передаются',
    p: [
      'Только тем, без кого сайт не работает: Cloudflare (хостинг, база данных, отправка писем со ссылкой для входа), оператор телефонии «МоиЗвонки» (звонки), Telegram (вход агентов), Битрикс24 (учёт сделок агентства), Meta (ответы, которые мы публикуем в Threads). Данные не продаются.',
    ],
  },
  {
    h: 'Сколько храним',
    p: [
      'Заявки, сделки и звонки — пока они нужны для работы агентства и учёта. Посты из Threads — пока они нужны, чтобы ответить и не ответить одному человеку дважды. Токен Threads — до отключения аккаунта или конца срока токена. По вашему запросу удаляем раньше.',
    ],
  },
  {
    h: 'Ваши права',
    p: [
      'Вы можете узнать, какие данные о вас у нас есть, исправить их или попросить удалить. Напишите нам, и мы ответим в течение 30 дней. Как удалить данные, подробно описано на странице liberterra.kg/data-deletion.',
    ],
  },
];

export const PRIVACY_EN: Section[] = [
  {
    h: 'Who we are',
    p: [
      `The liberterra.kg website and its agent dashboard are operated by ${OPERATOR_EN}. We help people rent, let, buy and sell real estate in Bishkek.`,
    ],
  },
  {
    h: 'What we collect',
    p: [
      'Requests sent through the website: name, phone number, message and the home you are looking for (deal type, district, budget, rooms). If you agree, your request without contact details may be shown to agents.',
      'Calls to the agency: caller number, time and duration, and a recording if recording is enabled by our telephony provider.',
      'Agents and staff: name, email, phone, Telegram, sign-in times and actions in the dashboard.',
      'Technical data: cookies for dashboard sign-in, favourites, language and theme. Listing views are counted per day and are not linked to a person. We use no third-party analytics or advertising trackers.',
      'Threads. Our business account connects to Threads through the official Meta login. We receive an access token and the name of that account. With the keyword search permission we search public posts about real estate and store: the post ID and link, the author\'s username, the post text (including contact details if the author published them), the time it was posted, our classification of the post (deal type and property type) and the status of our reply. We do not receive private data, direct messages or follower lists.',
    ],
  },
  {
    h: 'Why we use it',
    p: [
      'To answer requests, find homes, handle deals and keep a record of calls.',
      'Threads posts are used so that our account can find people who publicly look for or offer housing and reply to them under their post on behalf of the agency. By default a staff member sends each reply by hand. Threads data is never sold, never shared with ad networks and never used for advertising.',
    ],
  },
  {
    h: 'Who we share it with',
    p: [
      'Only the services the website needs to work: Cloudflare (hosting, database, sign-in emails), MoiZvonki telephony (calls), Telegram (agent sign-in), Bitrix24 (the agency\'s deal records) and Meta (the replies we publish on Threads). We do not sell data.',
    ],
  },
  {
    h: 'How long we keep it',
    p: [
      'Requests, deals and calls: as long as the agency needs them for its work and records. Threads posts: as long as we need them to reply and to avoid replying to the same person twice. The Threads token: until the account is disconnected or the token expires. We delete data earlier on request.',
    ],
  },
  {
    h: 'Your rights',
    p: [
      'You can ask what data we hold about you, correct it or ask us to delete it. Write to us and we will answer within 30 days. Deletion steps are on liberterra.kg/data-deletion.',
    ],
  },
];

export const DELETION_RU: Section[] = [
  {
    h: 'Если вы автор поста в Threads',
    p: [
      'Напишите нам ссылку на пост или ваш ник в Threads. Мы удалим все сохранённые ваши посты и отметки о них в течение 30 дней и ответим, когда удалим. Если наш аккаунт ответил вам под постом, по вашей просьбе мы удалим и этот ответ.',
    ],
  },
  {
    h: 'Если вы оставляли заявку или звонили',
    p: [
      'Напишите нам телефон, с которого оставляли заявку или звонили. Мы удалим заявку, контакт и записи звонков, кроме того, что закон обязывает хранить по заключённым договорам, и скажем, что именно осталось и почему.',
    ],
  },
  {
    h: 'Отключение приложения в Threads',
    p: [
      'Приложение Liberterra подключает к Threads только наш собственный бизнес-аккаунт. Если вы когда-либо давали ему доступ, его можно отозвать в настройках Threads в разделе приложений и сайтов. После отзыва мы удаляем токен доступа.',
    ],
  },
];

export const DELETION_EN: Section[] = [
  {
    h: 'If you wrote a Threads post',
    p: [
      'Send us the link to the post or your Threads username. We will delete every stored post of yours and our notes about it within 30 days and confirm when it is done. If our account replied under your post, we will also delete that reply at your request.',
    ],
  },
  {
    h: 'If you sent a request or called us',
    p: [
      'Send us the phone number you used. We will delete the request, the contact and call records, except what the law requires us to keep for signed contracts, and tell you what remains and why.',
    ],
  },
  {
    h: 'Removing the app in Threads',
    p: [
      'The Liberterra app connects only our own business account to Threads. If you ever gave it access, you can remove it in the Threads settings under apps and websites. Once access is removed we delete the access token.',
    ],
  },
];
