/** Ціноутворення — точний порт mtPrices/mtMoney/mtSameDiscount_ з Code.LIVE-CURRENT.gs.
 *  Final = round2(ціна постачальника + extra); Base = round2(round(Final × (1 + markup) / rounding) × rounding).
 *  Знижка «20%» і наявність «+» — лише для available=true. */
import { mtText } from "./text.mjs";
import { PROSALE_TARIFF_COLUMN, economRate, isRules2027, modeFactor2027, prosaleCommission, prosaleCommission2027, prosaleFinal, tariff2026, terms2027 } from "./prosale.mjs";

export const DEFAULT_PRICING = Object.freeze({ extra: 5, markup: 0.25, discount: 20, rounding: 0.01 });

export function mtMoney(v) {
  return Math.round(v * 100) / 100;
}

/** Рішення власника 16.11.2026 (реєстр № 63; замінює правила 06.11 / 14.11 / 15.11): дві колонки цін власника — ціну в них власник
 *  пише ЯК НОВУ РРЦ (постачальник сказав 2000 — пише 2000), далі все як завжди: +5, націнка ProSale (тариф не «Економ»), × 1,25,
 *  знижка 20 % для наявних. «Ціна постачальника» (РРЦ) лишається з Excel / фіду — для звірки.
 *   • «Ціна власника» — ПОСТІЙНА: діє, навіть коли постачальник змінив РРЦ (тоді — попередження в «Попередження постачальника»).
 *   • «Ціна вручну» — ТИМЧАСОВА: діє, поки РРЦ та сама, що була, коли її вписали («Ціна вручну: при ціні постачальника» — якір; порожній
 *     — «Ціни» записують поточну РРЦ). РРЦ змінилась — «Ціни» очищують обидві клітинки, далі стандартна ціна.
 *   Обидві заповнені — діє «Ціна власника». Ціна нижча за дроп (закупівлю) — не діє (захист від помилки в клітинці). Невалідне — не діє. */
export const OWNER_PRICE_COLUMN = "Ціна власника";
/** Рішення власника 23.12.2026: товари, де «Ціна власника» діє й нижче дропу (свідомо, постійно). Лише точні Offer ID; для решти захист
 *  «нижче дропу» без змін. 2979454877 — Bosch Truvo 0603681201, 1700 для покупця. */
export const OWNER_PRICE_BELOW_DROP_OK = new Set(["2979454877"]);
export function ownerCost(row) {
  const t = mtText(row?.[OWNER_PRICE_COLUMN]).replace(/[\s ₴]|грн\.?/gi, "").replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export const MANUAL_PRICE_COLUMN = "Ціна вручну";
export const MANUAL_ANCHOR_COLUMN = "Ціна вручну: при ціні постачальника";
// «Надбавку» прибрано (рішення власника 16.11, № 63: «прибрати «Надбавку»»; −1 скасовано ще 14.11).
export const PRICE_RULE_COLUMNS = Object.freeze([MANUAL_PRICE_COLUMN, MANUAL_ANCHOR_COLUMN]);

/** Число з клітинки: порожньо → null; не число → NaN. «1 234,50», «−1», «5 грн» — числа. */
export function cellNumber(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  const t = mtText(v).replace(/[\s ₴]|грн\.?/gi, "").replace(/[−–]/g, "-").replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

/** Ефективна РРЦ рядка (рішення власника 16.11, № 63) → { cost, kind: "owner" | "manual" | "standard", notes: [], anchor: null | "set" | "stale" }.
 *  rrp — РРЦ постачальника (Excel / фід); drop — дроп (закупівля) з Excel або null. anchor: "set" — «Ціна вручну» діє, якоря ще немає
 *  («Ціни» запишуть якір = rrp); "stale" — РРЦ змінилась відносно якоря («Ціни» очищують «Ціна вручну» і якір). */
export function effectiveCost(row, rrp, drop = null) {
  const notes = [];
  const belowDrop = (v) => Number.isFinite(drop) && drop > 0 && v < drop - 1e-9;
  const own = ownerCost(row);
  if (own != null) {
    if (belowDrop(own) && !OWNER_PRICE_BELOW_DROP_OK.has(mtText(row?.["Offer ID"]).trim())) notes.push(`«Ціна власника» ${own} нижча за дроп ${drop} — не діє`);
    else return { cost: own, kind: "owner", notes, anchor: null };
  }
  const manual = cellNumber(row?.[MANUAL_PRICE_COLUMN]);
  if (manual !== null) {
    const anchor = cellNumber(row?.[MANUAL_ANCHOR_COLUMN]);
    if (Number.isNaN(manual) || !(manual > 0)) notes.push("«Ціна вручну» — не число, не діє");
    else if (anchor !== null && (Number.isNaN(anchor) || Math.abs(anchor - rrp) > 0.005)) return { cost: rrp, kind: "standard", notes: [...notes, `РРЦ змінилась (${anchor} → ${rrp}) — «Ціна вручну» знята`], anchor: "stale" };
    else if (belowDrop(manual)) notes.push(`«Ціна вручну» ${manual} нижча за дроп ${drop} — не діє`);
    else return { cost: manual, kind: "manual", notes, anchor: anchor === null ? "set" : null };
  }
  return { cost: rrp, kind: "standard", notes, anchor: null };
}

/** Рішення власника 18.11.2026 (№ 87): ціни без копійок (pricing.whole = true). «Ціна» (база, у фід) кратна кроку, при якому
 *  «Ціна кінцева» = база × (1 − знижка) теж ціла: знижка 20 % → крок 5 грн. Округлення ВНИЗ — покупець платить на 0–3,99 грн менше;
 *  не нижче ефективної РРЦ (+5 грн перекриває округлення; інакше — крок угору). Без прапорця — точно як раніше (з копійками). */
export function wholeStep(discount) {
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  return 100 / gcd(100, 100 - discount);
}

function fromFinal0(final0, available, pricing, prosale) {
  const raw = prosale ? prosaleFinal(final0, prosale) : final0;
  let final = raw;
  let base = mtMoney(Math.round((raw * (1 + pricing.markup)) / pricing.rounding) * pricing.rounding);
  if (pricing.whole === true) {
    const step = wholeStep(pricing.discount), keep = 1 - pricing.discount / 100;
    base = Math.floor((raw * (1 + pricing.markup)) / step + 1e-7) * step;
    // захист «не нижче ефективної РРЦ» — лише для надбавки ≥ 0. Рішення власника 17.12.2026: надбавка −5 (ціна навмисно на 5 грн
    // нижче РРЦ, далі округлення вниз до 3,99 грн; націнка ProSale зверху лишається) — тоді захист не діє.
    if (pricing.extra >= 0 && mtMoney(base * keep) + 1e-9 < final0 - pricing.extra) base += step;
    final = mtMoney(base * keep);
  }
  return {
    final,
    base,
    discount: available ? pricing.discount + "%" : "",
    availability: available ? "+" : "-",
  };
}

/** Значення таблиці [від якої ціни, грн] для ціни p; таблиця — від більшої ціни до меншої. */
const band = (table, p) => table.find(([min]) => p >= min)?.[1] ?? 0;

/** Крок «Ціни кінцевої» без копійок: знижка 20 % → 4 грн. */
export const finalStep = (pricing) => mtMoney(wholeStep(pricing.discount) * (1 - pricing.discount / 100));

/** Рішення власника 23.12.2026: «для дешевих товарів менше 500 грн не застосовуй правило -5-6 грн від ррц, наоборот трішки підніми», «не нижче
 *  ррц і щоб був хоч заробіток норм» (замовлення 449363826: товар за 184 грн лишив близько 5 грн); того ж вечора — і для РРЦ 500–999,99.
 *  Діє лише там, де задано pricing.cheap (робочий шлях — src/pipeline/production.mjs), РРЦ постачальника < cheap.below і немає чинної
 *  «Ціни власника» / «Ціни вручну».
 *  Ціна для покупця — найменша з кроком 4 грн, яка не нижча за РРЦ і лишає заробіток не менше норми:
 *  ціна − комісія Prom (rate, % на «Економі», × множник тарифу k) − дроп × purchase − внесок у «Дешеву доставку».
 *  Дропу немає — оцінка dropShare × РРЦ. Не вище maxRaise × РРЦ — захист від помилкового дропу.
 *  Рішення власника 24.12.2026 («4. Так»): для РРЦ від cheap.notBelowRrp (1000) до cheap.below (1500) звичайна ціна РРЦ − 5 лишається
 *  скрізь, де заробіток уже не менший за норму; де менший — ціна піднімається з тим самим кроком, доки норма не набереться. */
export function cheapFinal(rrp, drop, rate, pricing, k = 1) {
  const c = pricing.cheap, step = finalStep(pricing);
  const buy = c.purchase * (Number.isFinite(drop) && drop > 0 ? drop : rrp * c.dropShare);
  const enough = (p) => p - prosaleCommission(p, rate, k) - buy - band(c.delivery, p) >= band(c.profit, p) - 1e-9;
  let p = cheapFloor(rrp, rate, pricing, k);
  while (!enough(p) && p + step <= rrp * c.maxRaise) p += step;
  return mtMoney(p);
}

/** Найнижча ціна правила pricing.cheap: до cheap.notBelowRrp — РРЦ, округлена вгору до кроку; далі — звичайна ціна (РРЦ − 5, а на
 *  дорожчому тарифі ProSale — з його націнкою). */
export function cheapFloor(rrp, rate, pricing, k = 1) {
  const step = finalStep(pricing);
  if (rrp < (pricing.cheap.notBelowRrp ?? Infinity)) return mtMoney(Math.ceil(rrp / step - 1e-9) * step);
  return fromFinal0(mtMoney(rrp + pricing.extra), true, pricing, k > 1 ? { k, rate } : null).final;
}

/** prosale — { k, rate } тарифу ProSale рядка (src/core/prosale.mjs prosaleFor) або null: тоді формула точно як раніше. */
export function mtPrices(price, available, pricing = DEFAULT_PRICING, prosale = null) {
  if (!Number.isFinite(price) || price <= 0 || typeof available !== "boolean") throw new Error("Невалідні ціна або наявність");
  return fromFinal0(mtMoney(price + pricing.extra), available, pricing, prosale);
}

/** Рішення власника 27.12.2026: з 01.01.2027 «піднімаємо ціну товару на стільки щоб заробіток був як на економі 50%».
 *  final0 — чинна ціна за правилами 2026 року («Економ», ½ єдиної ставки). Повертає найменшу ціну з кроком 4 грн, не нижчу за final0, з якої
 *  після комісії 2027 року і внеску в «Дешеву доставку» лишається не менше, ніж лишалося з final0. «За перехід» — ціна та сама.
 *  usual — ціна, яка стояла в цьому самому режимі до 01.01.2027. Якщо вона й тепер лишає той самий заробіток (різниця менша за крок ціни),
 *  повертається вона: на «Звичайному» до 10 000 грн комісія не змінилась, і міняти ціну на 4 грн лише через округлення нема для чого. */
export function sameProfit2027(final0, terms, pricing, usual = null) {
  if (!terms) return final0;
  const step = finalStep(pricing), factor = modeFactor2027(pricing);
  const delivery = (p) => pricing.cheap?.delivery.find(([min]) => p >= min)?.[1] ?? 0;
  const left = (p) => p - prosaleCommission2027(p, terms, factor) - delivery(p);
  const target = final0 - prosaleCommission(final0, terms.oldEcon) - delivery(final0) - 1e-6;
  if (usual !== null && Math.abs(left(usual) - target) < step) return usual;
  let p = final0;
  while (left(p) < target) p = mtMoney(p + step);
  return p;
}

/** Скільки знімають із виплати Пром-оплати на картку, частка суми замовлення (кабінет Prom, «Картки компанії»: 3,5 %). */
export const CARD_PAYOUT_FEE = 0.035;

/** Рішення власника 01.01.2027: «під новий економ ціни став подивись чи немає ніде мінусу якщо є підніми до мін заробітку цін групи».
 *  Покупець платить Пром-оплатою — з виплати знімають ще pricing.payoutFee. Якщо з ціни final після комісії 2027 року, закупівлі,
 *  «Дешевої доставки» і цієї виплати виходить мінус, ціна піднімається кроком 4 грн, доки не лишиться мінімальний заробіток групи цін
 *  (pricing.cheap.profit). Хто не в мінусі — без змін. Дропу немає — оцінка dropShare × РРЦ; не вище maxRaise × РРЦ, як у cheapFinal.
 *  Без pricing.payoutFee (Пром-оплату вимкнено) правило не діє. */
export function notMinusWithPayout(final, rrp, drop, terms, pricing) {
  const { payoutFee, cheap } = pricing;
  if (!(payoutFee > 0) || !cheap) return final;
  const step = finalStep(pricing), factor = modeFactor2027(pricing);
  const buy = cheap.purchase * (Number.isFinite(drop) && drop > 0 ? drop : rrp * cheap.dropShare);
  const left = (p) => p - (terms ? prosaleCommission2027(p, terms, factor) : 0) - buy - band(cheap.delivery, p) - payoutFee * p;
  if (left(final) >= -1e-9) return final;
  let p = final;
  while (left(p) < band(cheap.profit, p) - 1e-9 && p + step <= rrp * cheap.maxRaise) p = mtMoney(p + step);
  return p;
}

/** Ціни рядка за умовами ProSale 2027: спершу звичайна ціна (усі правила 2026, тариф «Економ»), тоді sameProfit2027. Тариф рядка впливає
 *  лише на «Ціну власника»: з міткою «Економ» вона постійна, покупець бачить її без змін; без мітки — піднімається так само, як решта
 *  (рішення власника 30.12.2026 для 167 товарів сезонної акції: «онови йому тариф на звичайний зміни ціну» — інакше 1 січня вони впали б
 *  назад). pricing.prosaleOwnerPrices = true → піднімаються всі. Наприкінці — notMinusWithPayout (постійних цін не стосується). */
function rowPrices2027(row, rrp, available, pricing, drop) {
  const rules2026 = { ...pricing, prosaleRules: undefined };
  const now = rowPrices(row, rrp, available, rules2026, null, drop);
  const keepOwner = mtText(row?.[PROSALE_TARIFF_COLUMN]).trim().toLowerCase() === "економ" && pricing.prosaleOwnerPrices !== true;
  if (now.rule.kind === "owner" && keepOwner) return now;
  const terms = terms2027(row, pricing.cheap?.unknownRate), tariff = terms && tariff2026(pricing, terms);
  const usual = tariff?.k > 1 ? rowPrices(row, rrp, available, rules2026, tariff, drop).final : null;
  const final = notMinusWithPayout(sameProfit2027(now.final, terms, pricing, usual), rrp, drop, terms, pricing);
  return final === now.final ? now : { ...now, final, base: mtMoney(final / (1 - pricing.discount / 100)) };
}

/** Ціни рядка з урахуванням «Ціна власника» / «Ціна вручну» (№ 63): ефективна РРЦ + 5, далі ProSale / × 1,25 / знижка. Без цих
 *  клітинок — точно mtPrices(rrp). rrp — РРЦ постачальника; drop — дроп з Excel (захист «нижче дропу») або null. → { …, rule } */
export function rowPrices(row, rrp, available, pricing = DEFAULT_PRICING, prosale = null, drop = null) {
  if (!Number.isFinite(rrp) || rrp <= 0 || typeof available !== "boolean") throw new Error("Невалідні ціна або наявність");
  if (isRules2027(pricing) && pricing.whole === true) return rowPrices2027(row, rrp, available, pricing, drop);
  const rule = effectiveCost(row, rrp, drop);
  if (rule.kind === "standard" && pricing.cheap && rrp < pricing.cheap.below) {
    // дорожчий тариф ProSale враховано в самій нормі: націнка зверху могла б перейти поріг доставки або вищої норми
    const final0 = cheapFinal(rrp, drop, economRate(row) ?? pricing.cheap.unknownRate, pricing, prosale?.k ?? 1);
    return { ...fromFinal0(final0, available, { ...pricing, extra: 0 }, null), rule: { ...rule, cheap: true } };
  }
  return { ...fromFinal0(mtMoney(rule.cost + pricing.extra), available, pricing, prosale), rule };
}

/** «20%» ≡ 0.2 (допуск 1e-9); '' — без знижки. Інші подання не еквівалентні. */
export function mtSameDiscount(a, b) {
  const value = (v) => {
    if (v === "" || v == null) return "";
    if (typeof v === "number") return v;
    const m = /^(\d+(?:\.\d+)?)%$/.exec(mtText(v));
    return m ? Number(m[1]) / 100 : NaN;
  };
  const x = value(a);
  const y = value(b);
  if (x === "" || y === "") return x === y;
  return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) < 1e-9;
}
