"use server";

import { asReportRole } from "../../lib/db";

/**
 * Приём заявки с сайта.
 *
 * Права понижены до `anon` — тех же, с какими читается каталог. Открыта
 * ровно одна функция `app.submit_site_inquiry`, и все проверки живут в ней:
 * телефон, защита от повторов за сутки, ограничение частоты. Здесь их нет
 * намеренно — повторённая проверка разошлась бы с базой при первой правке,
 * и разошлась бы молча.
 */
/**
 * Ошибка возвращается КОДОМ, а не текстом.
 *
 * Серверное действие не знает языка страницы, с которой его вызвали, и не
 * должно знать: текст ошибки — это копия, и её место в словаре рядом с
 * остальными подписями. Иначе английская форма отвечала бы по-русски.
 */
export type RequestError = "phone" | "many" | "generic";
export type RequestResult = { ok: boolean; error: RequestError | null };

export async function submitRequest(
  _prev: RequestResult | null,
  form: FormData,
): Promise<RequestResult> {
  // Приманка для ботов: поле скрыто от человека, но живо в разметке.
  // Заполнено — отвечаем как при успехе, чтобы бот не знал, что его
  // отличили, и ничего не записываем.
  if (String(form.get("website") ?? "").trim() !== "") {
    return { ok: true, error: null };
  }

  const str = (k: string) => {
    const v = String(form.get(k) ?? "").trim();
    return v === "" ? null : v;
  };
  const num = (k: string) => {
    const v = Number.parseInt(String(form.get(k) ?? ""), 10);
    return Number.isFinite(v) && v > 0 ? v : null;
  };

  try {
    await asReportRole(async (client) => {
      await client.query(
        `select app.submit_site_inquiry($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          String(form.get("phone") ?? ""),
          str("name"),
          str("deal"),
          str("housing_type"),
          num("rooms"),
          str("zone"),
          num("budget"),
          str("budget_currency") ?? "USD",
          str("wishes"),
          form.get("consent") === "on",
        ],
      );
    });
    return { ok: true, error: null };
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    if (raw.includes("BAD_PHONE")) return { ok: false, error: "phone" };
    if (raw.includes("TOO_MANY")) return { ok: false, error: "many" };
    return { ok: false, error: "generic" };
  }
}
