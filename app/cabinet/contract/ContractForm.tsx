'use client';

import { useActionState } from 'react';
import { checkContractAction, type CheckState } from './actions';

/**
 * Проверка договора: вставить текст, получить чеклист.
 *
 * Почему текст вставляется руками, а не файлом: разбор PDF и docx — это
 * отдельная работа, и делать её раньше, чем проверка окажется полезной,
 * значит откладывать полезное ради удобного.
 *
 * ОТВЕТА «ДОГОВОР В ПОРЯДКЕ» ЗДЕСЬ НЕТ, и это не осторожность. Такой
 * вывод означал бы, что проверка видела всё, а она видит ровно свой
 * список — конечный и напечатанный рядом. Поэтому итог всегда звучит
 * как «этот список нашёл вот что», и никак иначе.
 */
export function ContractForm({ rentRules, saleRules }: {
  rentRules: number; saleRules: number;
}) {
  const [state, action, pending] = useActionState<CheckState | null, FormData>(
    checkContractAction, null,
  );

  const report = state?.report ?? null;

  return (
    <>
      <form action={action} className="stack">
        <div className="field">
          <label className="key" htmlFor="deal">Какой договор</label>
          <select id="deal" name="deal" defaultValue="rent">
            <option value="rent">аренды — проверяется {rentRules} пунктов</option>
            <option value="sale">купли-продажи — проверяется {saleRules} пунктов</option>
          </select>
        </div>

        <div className="field">
          <label className="key" htmlFor="text">Текст договора</label>
          <textarea
            id="text"
            name="text"
            rows={12}
            placeholder="Вставьте текст договора целиком"
          />
          {/* Сказано здесь, а не сноской внизу: человек вставляет чужие
              паспортные данные и должен знать, что с ними будет, ДО того
              как нажмёт кнопку. */}
          <p className="key">
            Текст никуда не сохраняется: он считается и исчезает. Ни в базу,
            ни в журнал действий, ни в историю обращений он не попадает.
          </p>
        </div>

        <button type="submit" disabled={pending}>
          {pending ? 'Проверяю…' : 'Проверить'}
        </button>
      </form>

      {state?.error ? <p className="warn inline-error">{state.error}</p> : null}

      {report ? <Result report={report} /> : null}
    </>
  );
}

function Result({ report }: { report: NonNullable<CheckState['report']> }) {
  const missing = report.items.filter((i) => !i.found);
  const found = report.items.filter((i) => i.found);

  return (
    <div style={{ marginTop: 16 }}>
      <div className="card">
        <p>
          <strong>
            Разобрано {report.length.toLocaleString('ru-RU')} знаков.
          </strong>
        </p>
        <p>
          Не нашлось обязательных пунктов: <strong>{report.missingMust}</strong>,
          желательных: <strong>{report.missingShould}</strong>.
          {report.warnings.length > 0
            ? <> Формулировок, на которые стоит посмотреть:{' '}
              <strong>{report.warnings.length}</strong>.</>
            : null}
        </p>
        {/* Главная оговорка — здесь, у самого результата, а не в подвале. */}
        <p className="warn">
          Это не юридическая консультация и не вывод «договор в порядке».
          Проверка ищет свой список пунктов и формулировок — он конечен и
          напечатан ниже. Чего в списке нет, она не искала.
        </p>
      </div>

      {missing.length > 0 ? (
        <>
          <h2>Не нашлось</h2>
          <p className="tbl-note">
            Поиск по тексту мог не узнать пункт, написанный другими словами.
            Поэтому это «не нашлось», а не «отсутствует»: проверьте глазами.
          </p>
          {missing.map((i) => (
            <div className="card" key={i.id}>
              <p>
                <strong>{i.title}</strong>{' '}
                <span className={i.weight === 'must' ? 'warn' : 'tag'}>
                  {i.weight === 'must' ? 'обязательно' : 'желательно'}
                </span>
              </p>
              <p className="tbl-note">{i.why}</p>
            </div>
          ))}
        </>
      ) : null}

      {report.warnings.length > 0 ? (
        <>
          <h2>Посмотрите на эти формулировки</h2>
          <p className="tbl-note">
            Они не запрещены и не обязательно плохи — решать сторонам.
            Важно, чтобы клиент знал, на что соглашается.
          </p>
          {report.warnings.map((w) => (
            <div className="card" key={w.id}>
              <p><strong>{w.title}</strong></p>
              <p className="tbl-note">{w.why}</p>
              <p className="quote">{w.quote}</p>
            </div>
          ))}
        </>
      ) : null}

      <h2>Нашлось</h2>
      <p className="tbl-note">
        С куском текста у каждого пункта — чтобы можно было возразить
        проверке, а не поверить ей на слово.
      </p>
      {found.length === 0 ? (
        <p className="warn">Ни одного пункта из списка не нашлось. Это очень
          необычно — проверьте, что вставился текст договора.</p>
      ) : null}
      {found.map((i) => (
        <div className="card" key={i.id}>
          <p><strong>{i.title}</strong> <span className="ok">нашлось</span></p>
          <p className="quote">{i.quote}</p>
        </div>
      ))}
    </div>
  );
}
