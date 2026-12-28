-- Вход для проверяющих Meta.
--
-- Meta проверяет право threads_keyword_search сама, своими тестовыми
-- аккаунтами, и отклоняет всю заявку, если проверяющий не смог войти. В
-- кабинет агентов он войти не может: вход там по ссылке на почту агента.
-- Поэтому у проверяющих свой вход по паролю и своя отдельная страница,
-- где видно только поиск Threads.
--
-- Сессии проверяющих отдельно от сессий агентов НАМЕРЕННО: общая таблица
-- значила бы общий агент в agents, а через агента открывается CRM целиком.
create table if not exists review_sessions (
  token_hash text primary key,
  created_at text not null,
  expires_at text not null
);

-- Аккаунт Threads, который подключил проверяющий. Отдельно от
-- threads_account тоже намеренно: подключи проверяющий свой тестовый
-- аккаунт туда, он заменил бы боевой, и расписание стало бы искать и
-- отвечать от его имени.
create table if not exists threads_review_account (
  singleton integer primary key check (singleton = 1),
  user_id text not null,
  username text,
  access_token text not null,
  expires_at text not null,
  updated_at text not null
);
