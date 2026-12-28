-- Оценки квартир, посчитанные на публичной странице.
-- Подсчёт перебирает десятки тысяч объявлений, а страница открыта всем:
-- одинаковый вопрос берётся отсюда, и отсюда же видно, сколько считали за
-- последний час. Личного здесь нет — только параметры квартиры.
create table if not exists public_estimates (
  key         text primary key,
  answer_json text not null,
  computed_at text not null
);
create index if not exists public_estimates_at on public_estimates (computed_at);
