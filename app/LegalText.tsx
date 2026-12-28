import { CatalogHeader } from './CatalogHeader';
import { DEFAULT_LANG } from '@/lib/i18n';
import { EFFECTIVE, PRIVACY_EMAIL, type Section } from '@/lib/legal';

/**
 * Общая разметка юридических страниц: русский текст, под ним английский.
 *
 * Одна страница на два языка, а не страница на каждый язык сайта: Meta
 * принимает один адрес политики, и проверяющий должен найти английский
 * текст по этому же адресу. Ссылка «English» наверху ведёт к нему.
 */
export function LegalText({ titleRu, titleEn, ru, en }: {
  titleRu: string;
  titleEn: string;
  ru: Section[];
  en: Section[];
}) {
  const mail = <a href={`mailto:${PRIVACY_EMAIL}`}>{PRIVACY_EMAIL}</a>;

  return (
    <>
      <CatalogHeader lang={DEFAULT_LANG} />
      <main className="wrap" style={{ paddingBlock: 48, maxWidth: '75ch' }}>
        <h1>{titleRu}</h1>
        <p className="sub">
          Действует с {EFFECTIVE.ru} · <a href="#en">English</a>
        </p>
        {ru.map((s) => (
          <section key={s.h}>
            <h2>{s.h}</h2>
            {s.p.map((p) => <p key={p}>{p}</p>)}
          </section>
        ))}
        <p>Почта для вопросов о данных: {mail}</p>

        <hr style={{ marginBlock: 48 }} />

        <h1 id="en" lang="en">{titleEn}</h1>
        <div lang="en">
          <p className="sub">Effective {EFFECTIVE.en}</p>
          {en.map((s) => (
            <section key={s.h}>
              <h2>{s.h}</h2>
              {s.p.map((p) => <p key={p}>{p}</p>)}
            </section>
          ))}
          <p>Contact for data questions: {mail}</p>
        </div>
      </main>
    </>
  );
}
