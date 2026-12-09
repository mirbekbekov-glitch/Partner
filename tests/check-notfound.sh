#!/usr/bin/env bash
# notFound() обязан отдавать 404, а не 200.
#
# 9 декабря 2026 выяснилось: страница объявления с
# `export const dynamic = 'force-dynamic'` отдавала несуществующий объект
# с кодом 200 OK и заголовком «Страница не найдена». Сайт говорил роботу
# «всё хорошо» там, где объявления нет: снятое с публикации осталось бы в
# выдаче, а любой монитор считал бы мёртвую ссылку живой.
#
# Проверено на боевом в тот же день: notFound() из слоя БЕЗ force-dynamic
# отдаёт 404, из страницы С ним — 200. Причина во взаимодействии
# force-dynamic с потоковой отдачей: код ответа уходит раньше, чем
# notFound() успевает его поменять.
#
# Страницам, которым нужна сборка на каждый запрос, хватает своих
# динамических обращений — searchParams, заголовков — или вызова
# connection(). Он делает то же самое и код ответа не ломает.
#
# Та же беда приходит со второй стороны — через loading.tsx. App Router
# раздаёт его всему поддереву сегмента, а не одной странице: оболочка со
# скелетоном и кодом 200 уходит клиенту раньше, чем страница успевает
# сказать notFound(). Именно так и случилось: loading.tsx каталога накрыл
# заодно объявления и агентов. Скелетон, нужный одной странице, живёт
# обычным компонентом внутри её Suspense.
#
# Проверка дешёвая и грубая: ищет признаки в файлах, не рассуждая о Next.
# Так и задумано — она ловит возврат к граблям.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

bad=0
while IFS= read -r f; do
  grep -q "notFound()" "$f" || continue
  grep -qE "dynamic\s*=\s*'force-dynamic'" "$f" || continue
  echo "  ЗАПРЕЩЕНО    ${f#"$ROOT"/} зовёт notFound() и объявлен force-dynamic — ответ будет 200, а не 404"
  bad=$((bad+1))
done < <(find "$ROOT/app" -name '*.tsx' \
  | grep -v '/app/cabinet/' | grep -v '/app/api/' | grep -v '/app/auth/' | sort)

# loading.tsx над страницей, которая зовёт notFound()
while IFS= read -r f; do
  grep -q "notFound()" "$f" || continue
  dir="$(dirname "$f")"
  while [ "$dir" != "$ROOT" ]; do
    if [ -f "$dir/loading.tsx" ]; then
      echo "  ЗАПРЕЩЕНО    ${f#"$ROOT"/} зовёт notFound(), а выше лежит ${dir#"$ROOT"/}/loading.tsx — оболочка уйдёт с кодом 200"
      bad=$((bad+1))
      break
    fi
    dir="$(dirname "$dir")"
  done
done < <(find "$ROOT/app" -name 'page.tsx' \
  | grep -v '/app/cabinet/' | grep -v '/app/api/' | grep -v '/app/auth/' | sort)

if [ "$bad" -gt 0 ]; then
  echo
  echo "  страниц, где «не найдено» притворится успехом: $bad"
  exit 1
fi

echo "  notFound() отдаёт 404"
