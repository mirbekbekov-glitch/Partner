import type { Metadata } from "next";
import Image from "next/image";
import { headers } from "next/headers";
import { LangSwitcher } from "./LangSwitcher";
import { isLang, t, DEFAULT_LANG } from "@/lib/i18n";
import logo from "../public/liberterra.png";
import logoDark from "../public/liberterra-dark.png";
import "./globals.css";
import { ThemeToggle } from "./ThemeToggle";

export const metadata: Metadata = {
  title: {
    default: "Каталог недвижимости Бишкека",
    template: "%s — каталог недвижимости Бишкека",
  },
  description:
    "Квартиры, дома, участки и коммерческая недвижимость Бишкека. Каждое объявление имеет действующий договор с собственником и дату подтверждения актуальности.",
  openGraph: {
    type: "website",
    locale: "ru_KG",
    siteName: "Liberterra",
  },
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Язык и путь кладёт middleware: серверный layout адреса не знает.
  const h = await headers();
  const raw = h.get("x-lang");
  const lang = isLang(raw) ? raw : null;
  const path = h.get("x-path") ?? "";
  // Подписи общей шапки и подвала: вне языковых страниц берём язык по умолчанию.
  const d = t(lang ?? DEFAULT_LANG);

  return (
    <html lang={lang ?? "ru"}>
      <body>
        <header className="site-head">
          <div className="wrap">
            <a href={lang ? `/${lang}` : "/"} className="brand">
              {/* Настоящий знак марки, а не нарисованный по памяти: ступенчатая
                  «L» в фирменном квадрате. Два файла, а не один с фильтром:
                  на тёмном фоне знак не инвертируется, у него своя версия. */}
              <Image src={logo} alt="Liberterra" className="on-light" priority
                     height={28} style={{ width: "auto" }} />
              <Image src={logoDark} alt="Liberterra" className="on-dark" priority
                     height={28} style={{ width: "auto" }} />
            </a>
            <a className="head-link" href={lang ? `/${lang}/request` : "/request"}>{d.reqNav}</a>
            <div className="head-right">
              {lang ? <LangSwitcher lang={lang} path={path} label={d.langNav} /> : null}
              <ThemeToggle label={d.themeSwitch} />
              {/* Надпись нейтральная нарочно: та же шапка стоит и над кабинетом,
                  а «Вход для агентов» вошедшему агенту — неправда. */}
              <a className="pill" href="/cabinet">{d.cabinetNav}</a>
            </div>
          </div>
        </header>
        <main>{children}</main>
        <footer className="site-foot">
          <div className="wrap">
            <div>
              <p className="foot-brand">LIBERTERRA</p>
              <p>
                {d.footPromise}
              </p>
            </div>
            <div>
              <p className="foot-label">{d.footAgents}</p>
              <p><a href="/cabinet">{d.footEnter}</a></p>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
