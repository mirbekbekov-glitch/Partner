'use client';

import { useActionState } from 'react';
import { addByHand } from './actions';

/**
 * Добавить пост в очередь руками.
 *
 * Пока право на поиск по ЧУЖИМ постам не одобрено, поиск находит только
 * наши собственные посты, и очередь остаётся пустой. Эта форма — обход:
 * пост находит человек, а дальше всё как обычно, разбор и текст ответа
 * составляются тем же кодом, что и для найденного поиском.
 *
 * Два поля, а не одно: ссылка нужна, чтобы знать, под чем отвечать, а
 * текст — чтобы было что разбирать. Чужой пост площадка по ссылке отдаёт
 * не всегда, и тогда текст приходится вписать.
 */
export function ByHand() {
  const [said, action, pending] = useActionState(addByHand, null);

  return (
    <form className="stack" action={action}>
      <div className="field">
        <label className="key" htmlFor="th-ref">Ссылка на пост или его id</label>
        <input
          id="th-ref"
          name="ref"
          required
          placeholder="https://www.threads.com/@someone/post/XXXXXXXXX"
        />
        <span className="key">
          Надёжнее всего открыть пост в Threads и скопировать адрес из
          строки браузера — он выглядит как threads.com/@автор/post/…
          Короткую ссылку из кнопки «Поделиться» тоже примем: развернём
          её сами, если площадка даст.
        </span>
      </div>

      <div className="field">
        <label className="key" htmlFor="th-body">Текст поста</label>
        <textarea id="th-body" name="body" rows={4} placeholder="Продаю 2-комнатную квартиру в Бишкеке…" />
        <span className="key">
          Можно оставить пустым: сначала мы спросим текст у площадки. Если
          она чужой пост не отдаст, разберём то, что впишете здесь — по
          тексту определяются язык и вид сделки, а от них зависит ответ.
        </span>
      </div>

      <div>
        <button type="submit" disabled={pending}>
          {pending ? 'Добавляем…' : 'Добавить в очередь'}
        </button>
      </div>

      {said ? <p className={said.ok ? 'key' : 'error'}>{said.text}</p> : null}
    </form>
  );
}
