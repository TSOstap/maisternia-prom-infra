/** ProSale: націнка, що перекриває додаткову комісію Prom на дорожчому тарифі (рішення власника 04.11.2026).
 *
 *  Правила Prom (офіційна довідка + звірка з реальним списанням 03.11, замовлення 437761344):
 *   • комісія за замовлення = ставка × ціна до 10 000 грн + знижена ставка × частина ціни понад 10 000 грн;
 *   • кабінет показує ставки тарифу «Економ» (= ½ єдиної ставки категорії), над 10 000 грн — 1 %;
 *   • «Звичайний» = ×2, «Більше продажів» = ×2,5, «Турбо» = ×3 до «Економу» (і для частини понад 10 000 грн: 2 / 2,5 / 3 %).
 *     «Турбо» має ще плату за кліки в рекламних блоках — розмір Prom не публікує, тут не враховано.
 *  Мета: після комісії продавцю лишається стільки ж, скільки на «Економі»: P1 − C_t(P1) = P0 − C_економ(P0).
 *  Категорії з комісією «за перехід» — без націнки (плата не залежить від ціни). Порожній / невідомий тариф — без націнки. */
import RATES from "../../config/prosale-rates.json" with { type: "json" };
import RATES_2027 from "../../config/prosale-rates-2027.json" with { type: "json" };
import { mtText } from "./text.mjs";

export const PROSALE_TARIFF_COLUMN = "Тариф ProSale";
export const PROSALE_MARKUP_COLUMN = "Націнка ProSale %";
export const TARIFFS = Object.freeze({ "економ": 1, "звичайний": 2, "більше продажів": 2.5, "турбо": 3 });
const THRESHOLD = 10000;
const ABOVE_ECON = 0.01;

/** Комісія Prom за замовлення (грн) при ціні P, ставці «Економ» rate (%) і множнику тарифу k. */
export function prosaleCommission(P, rate, k = 1) {
  return k * ((rate / 100) * Math.min(P, THRESHOLD) + ABOVE_ECON * Math.max(0, P - THRESHOLD));
}

/** Умови ProSale з 01.01.2027 (новина кабінету Prom 14.12.2026, довідка support.prom.ua 41331477663901 + FAQ 41342676850333,
 *  файл «Ставки Prom, 2027» → config/prosale-rates-2027.json). Вмикаються лише pricing.prosaleRules = "2027"; без нього — точно як раніше.
 *   • ставка режиму = множник × єдина ставка категорії: «Економ» 0,75 (було 0,5), «Звичайний» 1, «Більше продажів» 1,25, «Турбо» 1,5;
 *   • поріг дорогих товарів — 10 000 або 20 000 грн за категорією (30 «військових» категорій — без порогу);
 *   • до порогу включно — ставка режиму; понад поріг — max(20 % єдиної ставки, 2 %), режим на цю частину не впливає.
 *  Рішення власника 14.12.2026: з 01.01 продаж на «Економі» (pricing.prosaleMode, типово «економ»), заробіток — як зараз.
 *  Тому мета та сама, що 04.11: після комісії лишається стільки ж, скільки на СТАРОМУ «Економі» (oldEcon, поріг 10 000, понад 1 %).
 *  Тариф категорії / товару в цьому режимі означає лише «компенсувати» (Звичайний / Більше продажів / Турбо) чи ні («Економ» / порожньо) —
 *  аркуш «Тарифи ProSale» 01.01 міняти не потрібно. */
export const PROSALE_RULES_2027 = "2027";
export const MODE_FACTORS_2027 = Object.freeze({ "економ": 0.75, "звичайний": 1, "більше продажів": 1.25, "турбо": 1.5 });
const ABOVE_MIN_2027 = 0.02;
const ABOVE_SHARE_2027 = 0.2;

export const isRules2027 = (pricing) => mtText(pricing?.prosaleRules).trim() === PROSALE_RULES_2027;
const modeName2027 = (pricing) => mtText(pricing?.prosaleMode || "економ").trim().toLowerCase();
/** Чинний режим мовою правил 2026 року: { k, rate } — щоб порахувати ціну, яка стояла в цьому режимі до 01.01.2027. */
export const tariff2026 = (pricing, terms) => ({ k: TARIFFS[modeName2027(pricing)], rate: terms.oldEcon });
/** Множник чинного режиму (pricing.prosaleMode, типово «економ»); невідомий режим — помилка. */
export function modeFactor2027(pricing) {
  const factor = MODE_FACTORS_2027[modeName2027(pricing)];
  if (!(factor > 0)) throw new Error("pricing.prosaleMode: невідомий режим ProSale «" + pricing.prosaleMode + "»");
  return factor;
}

/** Комісія Prom за замовлення з 01.01.2027 (грн): ціна P, категорія { single (%), threshold (грн | null) }, множник режиму factor. */
export function prosaleCommission2027(P, { single, threshold }, factor) {
  const s = single / 100;
  const T = Number.isFinite(threshold) ? threshold : Infinity;
  return factor * s * Math.min(P, T) + Math.max(ABOVE_SHARE_2027 * s, ABOVE_MIN_2027) * Math.max(0, P - T);
}

/** Аркуш «Тарифи ProSale» (рішення власника 04.11: тариф — на всю категорію Prom, як кампанія в Prom): Категорія Prom ID → Тариф. */
export const PROSALE_SHEET = "Тарифи ProSale";
export const PROSALE_SHEET_HEADER = Object.freeze(["Категорія Prom ID", "Категорія Prom", "Комісія", "Ставка Економ", "Товарів", "Тариф", "Націнка Звичайний %", "Націнка Більше продажів %", "Націнка Турбо %"]);
/** pricing + тарифи категорій з аркуша (values — 2D значення аркуша або null/undefined → без змін). */
export function withProsale(pricing, values) {
  if (!Array.isArray(values) || values.length < 2) return pricing;
  const h = values[0].map((x) => mtText(x).trim()), ci = h.indexOf("Категорія Prom ID"), ti = h.indexOf("Тариф");
  if (ci < 0 || ti < 0) return pricing;
  const categories = {};
  for (const r of values.slice(1)) { const id = mtText(r[ci]).trim(), t = mtText(r[ti]).trim(); if (id && t && TARIFFS[t.toLowerCase()] > 1) categories[id] = t; }
  return { ...pricing, prosaleCategories: categories };
}

/** Тариф і ставка рядка → { k, rate } або null (без націнки). Тариф товару (колонка каталогу) має перевагу над тарифом категорії.
 *  pricing.prosaleRules = "2027" → { rules, factor, single, threshold, rate } (rate — старий «Економ», від нього рахується мета). */
export function prosaleFor(row, pricing = null, rates = RATES, rates2027 = RATES_2027) {
  const own = mtText(row?.[PROSALE_TARIFF_COLUMN]).trim();
  const t = (own || mtText(pricing?.prosaleCategories?.[mtText(row?.["Категорія Prom ID"]).trim()])).trim().toLowerCase();
  const k = TARIFFS[t];
  if (!k || k === 1) return null;
  if (isRules2027(pricing)) {
    const c = rates2027?.categories?.[mtText(row?.["Категорія Prom ID"]).trim()];
    if (!c || !Number.isFinite(c.single) || !Number.isFinite(c.oldEcon)) return null;
    const factor = modeFactor2027(pricing);
    return { rules: PROSALE_RULES_2027, factor, single: c.single, threshold: c.threshold, rate: c.oldEcon };
  }
  const c = rates?.categories?.[mtText(row?.["Категорія Prom ID"]).trim()];
  if (!c || !Number.isFinite(c.order)) return null;
  return { k, rate: c.order };
}

/** Ставка «Економ» 2026 року для категорії рядка, %: число — «за замовлення»; 0 — «за перехід» (плата не залежить від ціни); null — категорії немає у файлі. */
export function economRate(row, rates = RATES) {
  const c = rates?.categories?.[mtText(row?.["Категорія Prom ID"]).trim()];
  if (!c) return null;
  return Number.isFinite(c.order) ? c.order : 0;
}

/** Умови 2027 року для категорії рядка → { single, threshold, oldEcon } | null («за перехід» — плата не залежить від ціни).
 *  Категорії немає у файлі — обережна оцінка: старий «Економ» unknownRate %, єдина вдвічі більша, поріг 20 000. */
export function terms2027(row, unknownRate = 10, rates2027 = RATES_2027) {
  const c = rates2027?.categories?.[mtText(row?.["Категорія Prom ID"]).trim()];
  if (!c) return { single: 2 * unknownRate, threshold: 20000, oldEcon: unknownRate };
  return Number.isFinite(c.single) && Number.isFinite(c.oldEcon) ? { single: c.single, threshold: c.threshold, oldEcon: c.oldEcon } : null;
}

/** Ціна на тарифі з тим самим залишком після комісії, що й ціна final0 на «Економі»; копійки — вгору.
 *  Правила 2027: залишок як на старому «Економі» (ставка rate), комісія — за режимом 2027 (factor) з порогом категорії. */
export function prosaleFinal(final0, ps) {
  const { k, rate } = ps;
  const net = final0 - prosaleCommission(final0, rate, 1);
  const kept = ps.rules === PROSALE_RULES_2027 ? (P) => P - prosaleCommission2027(P, ps, ps.factor) : (P) => P - prosaleCommission(P, rate, k);
  let lo = final0, hi = final0 * 2;
  for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (kept(m) < net) lo = m; else hi = m; }
  let p = Math.ceil(hi * 100 - 1e-6) / 100;
  while (kept(p) + 1e-9 < net) p = Math.round(p * 100 + 1) / 100;
  return p;
}

/** Націнка у % до ціни «Економ» (для показу), 2 знаки. */
export const prosaleMarkupPct = (final0, final1) => Math.round((final1 / final0 - 1) * 10000) / 100;
