/** Хорошоп API постачальника (рішення власника 15.12.2026): каталог через catalog/export замість «Excel (розширений)».
 *  Ті самі дані, що в Excel (звірено 15.12: 5624 пари, РРЦ 5624 / 5624, дроп 5623 / 5624): «Цена» = price, «Старая цена» = price_old,
 *  «Дроп ціна» = price_levels (тип ціни з назвою «Дроп ціна»), «Наличие» = presence, «Артикул для отображения на сайте» = article_for_display.
 *  Результат — той самий компактний список { a, d, p, dr, o, av, n, b }, що й compactFromExcel, тож зіставлення й «Ціни» не змінюються.
 *  Розклад перевірок — у київському часі (власник 15.12: активні години 8–11 і 19–23, удень наявність змінюється рідко). */
import { num, availOf } from "./horoshop.mjs";

export const HOROSHOP_API = Object.freeze({
  pageSize: 500, // межа Хорошопу: понад 500 за запит не віддає
  maxPages: 40,
  tokenTtlMs: 480_000, // токен живе 600 с — оновлюємо з запасом
  timeoutMs: 60_000,
  dropLevelTitle: "Дроп ціна",
  dropLevelIdFallback: 3,
  includedParams: ["article", "article_for_display", "title", "price", "price_old", "presence", "price_levels", "brand"],
});

/** Хвилини доби (Київ) запусків «Оновити з Хорошопу»: 7:30; кожні 30 хв 8:00–11:00; 13:00, 15:00, 17:00; кожні 30 хв 19:00–23:00. */
export const HOROSHOP_SLOTS = Object.freeze([
  450,
  ...Array.from({ length: 7 }, (_, i) => 480 + i * 30),
  780, 900, 1020,
  ...Array.from({ length: 9 }, (_, i) => 1140 + i * 30),
]);

const KYIV_HM = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Kyiv", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** Хвилина доби за київським часом. */
export function kyivMinuteOfDay(ts) {
  const [h, m] = KYIV_HM.format(new Date(ts)).split(":").map(Number);
  return h * 60 + m;
}
/** Наступний запуск строго після now (мс). */
export function nextHoroshopSlot(now, slots = HOROSHOP_SLOTS) {
  const mod = kyivMinuteOfDay(now);
  const next = slots.find((s) => s > mod);
  const delta = next != null ? next - mod : slots[0] + 1440 - mod;
  return now - (now % 60_000) + delta * 60_000;
}

const text = (v) => (v && typeof v === "object" ? String(v.ua ?? v.ru ?? "") : String(v ?? ""));
/** Ціна типу «Дроп ціна» з price_levels товару. */
export function dropOf(p, levelId) {
  const l = (Array.isArray(p?.price_levels) ? p.price_levels : []).find((x) => Number(x?.level_id) === Number(levelId));
  return l ? num(l.price) : null;
}
/** Товари catalog/export → компактний список (формат compactFromExcel). Рядки без артикула — пропускаються. */
export function compactFromApi(products, dropLevelId = HOROSHOP_API.dropLevelIdFallback) {
  const rows = [];
  for (const p of products || []) {
    const a = String(p?.article ?? "").trim();
    if (!a) continue;
    const pres = p?.presence && typeof p.presence === "object" && "value" in p.presence ? p.presence.value : p?.presence;
    rows.push({
      a, d: String(p?.article_for_display ?? "").trim(), p: num(p?.price), dr: dropOf(p, dropLevelId), o: num(p?.price_old), av: availOf(text(pres)),
      n: text(p?.title).trim(), b: text(p?.brand && typeof p.brand === "object" && "value" in p.brand ? p.brand.value : p?.brand).trim(),
    });
  }
  return { rows, count: rows.length };
}
/** Ідентифікатор типу ціни «Дроп ціна» зі списку price-levels/export; не знайдено — запасний (3, як 15.12). */
export function dropLevelId(levels) {
  const l = (Array.isArray(levels) ? levels : []).find((x) => String(x?.title ?? "").trim().toLowerCase() === HOROSHOP_API.dropLevelTitle.toLowerCase());
  return l ? Number(l.id) : HOROSHOP_API.dropLevelIdFallback;
}

/** Увесь каталог через API: auth → price-levels/export → catalog/export сторінками. Логін / пароль ніде не друкуються й не повертаються.
 *  → { ok:true, products, dropLevelId } | { ok:false, reason } */
export async function fetchHoroshopCatalog({ domain, login, password, fetchImpl = (...a) => fetch(...a), clock = () => Date.now() }) {
  const host = String(domain || "").replace(/^https?:\/\//, "").replace(/\/+$/, "").trim();
  if (!host || !login || !password) return { ok: false, reason: "не задано домен / логін / пароль Хорошоп API" };
  const post = async (fn, body) => {
    let r;
    try {
      r = await fetchImpl(`https://${host}/api/${fn}/`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
        ...(typeof AbortSignal?.timeout === "function" ? { signal: AbortSignal.timeout(HOROSHOP_API.timeoutMs) } : {}) });
    } catch (e) { return { http: 0, j: null, net: String(e?.name || "мережа") }; }
    let j = null; try { j = JSON.parse(await r.text()); } catch { /* не JSON */ }
    return { http: r.status, j };
  };
  const auth = async () => {
    const a = await post("auth", { login, password });
    const token = a.j?.response?.token;
    return token ? { token } : { reason: a.net ? `вхід: мережа (${a.net})` : `вхід: HTTP ${a.http}, ${String(a.j?.status || "без відповіді")} ${String(a.j?.response?.message || "").slice(0, 80)}`.trim() };
  };
  let t = await auth();
  if (!t.token) return { ok: false, reason: "Хорошоп API — " + t.reason };
  let tokenAt = clock();
  const pl = await post("price-levels/export", { token: t.token });
  const lvl = dropLevelId(pl.j?.response?.price_levels);
  const products = [];
  for (let page = 0; page < HOROSHOP_API.maxPages; page++) {
    if (clock() - tokenAt > HOROSHOP_API.tokenTtlMs) {
      t = await auth();
      if (!t.token) return { ok: false, reason: "Хорошоп API — повторний " + t.reason };
      tokenAt = clock();
    }
    const r = await post("catalog/export", { token: t.token, offset: page * HOROSHOP_API.pageSize, limit: HOROSHOP_API.pageSize, includedParams: HOROSHOP_API.includedParams });
    if (r.j?.status !== "OK") return { ok: false, reason: `Хорошоп API — вивантаження (сторінка ${page + 1}): ${r.net ? "мережа" : "HTTP " + r.http + ", " + String(r.j?.status || "без відповіді")}` };
    const ps = Array.isArray(r.j?.response?.products) ? r.j.response.products : [];
    products.push(...ps);
    if (ps.length < HOROSHOP_API.pageSize) return { ok: true, products, dropLevelId: lvl };
  }
  return { ok: false, reason: `Хорошоп API — понад ${HOROSHOP_API.maxPages} сторінок, вивантаження обірвано` };
}
