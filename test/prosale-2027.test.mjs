/** ProSale з 01.01.2027 (новина кабінету Prom 14.12.2026; довідка 41331477663901 і FAQ 41342676850333). Мережі немає.
 *  Приклади комісії — дослівно з довідки Prom; режим вмикається лише pricing.prosaleRules = "2027". */
import test from "node:test";
import assert from "node:assert/strict";
import { mtPrices, DEFAULT_PRICING } from "../src/core/pricing.mjs";
import {
  prosaleCommission, prosaleCommission2027, prosaleFinal, prosaleFor, MODE_FACTORS_2027, PROSALE_RULES_2027, PROSALE_TARIFF_COLUMN,
} from "../src/core/prosale.mjs";
import RATES from "../config/prosale-rates.json" with { type: "json" };
import RATES_2027 from "../config/prosale-rates-2027.json" with { type: "json" };

const near = (a, b, eps = 0.005) => Math.abs(a - b) < eps;

test("2027: приклади довідки Prom — 22 000 грн, «Звичайний», єдина 11 %: поріг 20 000 → 2 244, поріг 10 000 → 1 364", () => {
  assert.ok(near(prosaleCommission2027(22000, { single: 11, threshold: 20000 }, 1), 2244));
  assert.ok(near(prosaleCommission2027(22000, { single: 11, threshold: 10000 }, 1), 1364));
});

test("2027: опт / «Турбо» (довідка): 25 000 грн, єдина 10 %, «Турбо» 15 % → 1 800 (поріг 10 000) / 3 100 (20 000); 12 000 при порозі 20 000 → 1 320", () => {
  assert.ok(near(prosaleCommission2027(25000, { single: 10, threshold: 10000 }, MODE_FACTORS_2027["турбо"]), 1800));
  assert.ok(near(prosaleCommission2027(25000, { single: 10, threshold: 20000 }, MODE_FACTORS_2027["турбо"]), 3100));
  assert.ok(near(prosaleCommission2027(12000, { single: 11, threshold: 20000 }, 1), 1320));
  // FAQ п. 11: 25 000, єдина 12 %, «Звичайний»: 1 560 / 2 520
  assert.ok(near(prosaleCommission2027(25000, { single: 12, threshold: 10000 }, 1), 1560));
  assert.ok(near(prosaleCommission2027(25000, { single: 12, threshold: 20000 }, 1), 2520));
});

test("2027: «Економ» = 0,75 єдиної (було 0,5); понад поріг — не менше 2 % і без множника режиму; без порогу — уся сума за ставкою режиму", () => {
  assert.deepEqual(MODE_FACTORS_2027, { "економ": 0.75, "звичайний": 1, "більше продажів": 1.25, "турбо": 1.5 });
  assert.ok(near(prosaleCommission2027(1000, { single: 10, threshold: 20000 }, MODE_FACTORS_2027["економ"]), 75));
  assert.ok(near(prosaleCommission2027(30000, { single: 5, threshold: 20000 }, 0.75) - prosaleCommission2027(20000, { single: 5, threshold: 20000 }, 0.75), 200));
  assert.ok(near(prosaleCommission2027(30000, { single: 15, threshold: 20000 }, 1.5) - prosaleCommission2027(20000, { single: 15, threshold: 20000 }, 1.5), 300));
  assert.ok(near(prosaleCommission2027(50000, { single: 1, threshold: null }, 1), 500));
});

test("2027: файл ставок — поріг лише 10 000 / 20 000 / без порогу; старий «Економ» = наша мапа prosale-rates.json (крім 3 розділених категорій)", () => {
  const cats = Object.entries(RATES_2027.categories);
  assert.ok(cats.length > 5000);
  for (const [id, c] of cats) {
    if (c.click != null) { assert.ok(c.click > 0 && c.econClick > 0, id); continue; }
    assert.ok(c.single > 0 && c.oldEcon > 0, id);
    assert.ok([10000, 20000, null].includes(c.threshold), id);
  }
  const SPLIT = new Set(["1250308", "1250321", "125031801"]); // Prom розділив на підкатегорії (12527xx) — у файлі 2027 їх немає
  for (const [id, c] of Object.entries(RATES.categories)) {
    if (!Number.isFinite(c.order)) continue;
    if (SPLIT.has(id)) { assert.equal(RATES_2027.categories[id], undefined, id); continue; }
    assert.ok(near(RATES_2027.categories[id].oldEcon, c.order, 0.006), `${id}: ${RATES_2027.categories[id]?.oldEcon} ≠ ${c.order}`);
  }
});

const ORDER = "142001"; // комплектуючі та запчастини для інструменту: старий Економ 7,17 %, єдина 14,33 %, поріг 20 000 (є в обох мапах)
const P27 = { ...DEFAULT_PRICING, prosaleRules: PROSALE_RULES_2027, prosaleCategories: { [ORDER]: "Звичайний" } };

test("2027 вимкнено (немає pricing.prosaleRules) — prosaleFor / ціни точно як раніше", () => {
  const row = { "Категорія Prom ID": ORDER, [PROSALE_TARIFF_COLUMN]: "" };
  const old = { ...DEFAULT_PRICING, prosaleCategories: { [ORDER]: "Звичайний" } };
  assert.deepEqual(prosaleFor(row, old), { k: 2, rate: RATES.categories[ORDER].order });
  assert.deepEqual(mtPrices(1000, true, old, prosaleFor(row, old)), mtPrices(1000, true, DEFAULT_PRICING, { k: 2, rate: RATES.categories[ORDER].order }));
});

test("2027 увімкнено: «Звичайний» / Турбо у тарифі = компенсувати; «Економ», порожньо, «за перехід», невідома категорія — без націнки", () => {
  const ps = prosaleFor({ "Категорія Prom ID": ORDER }, P27);
  assert.deepEqual(ps, { rules: "2027", factor: 0.75, single: 14.33, threshold: 20000, rate: 7.17 });
  assert.equal(prosaleFor({ "Категорія Prom ID": ORDER, [PROSALE_TARIFF_COLUMN]: "Економ" }, P27), null);
  assert.equal(prosaleFor({ "Категорія Prom ID": "999999999", [PROSALE_TARIFF_COLUMN]: "Звичайний" }, P27), null);
  const click = Object.entries(RATES_2027.categories).find(([, c]) => c.click != null)[0];
  assert.equal(prosaleFor({ "Категорія Prom ID": click, [PROSALE_TARIFF_COLUMN]: "Турбо" }, P27), null);
  assert.equal(prosaleFor({ "Категорія Prom ID": ORDER }, { ...P27, prosaleMode: "Звичайний" }).factor, 1);
  assert.throws(() => prosaleFor({ "Категорія Prom ID": ORDER }, { ...P27, prosaleMode: "Супер" }), /невідомий режим/);
});

test("2027: після комісії лишається не менше, ніж на старому «Економі» (і не більше копійок зверху) — до порогу, між порогами, понад 20 000", () => {
  for (const [single, oldEcon, threshold] of [[12.57, 6.29, 20000], [9.65, 4.83, 20000], [18.39, 9.68, 10000], [1, 0.5, null]]) {
    for (const mode of ["економ", "звичайний", "турбо"]) {
      const ps = { rules: "2027", factor: MODE_FACTORS_2027[mode], single, threshold, rate: oldEcon };
      for (const P0 of [100, 999, 8691.25, 12000, 19999, 24004, 78648]) {
        const P1 = prosaleFinal(P0, ps);
        const keep0 = P0 - prosaleCommission(P0, oldEcon, 1);
        const keep1 = P1 - prosaleCommission2027(P1, ps, ps.factor);
        assert.ok(keep1 >= keep0 - 1e-9, `${single} ${mode} ${P0}`);
        assert.ok(P1 >= P0);
        // нова комісія на P0 уже не більша за стару (напр. «військові» 1 % без порогу) — ціну не знижуємо, лишається P0
        if (P0 - prosaleCommission2027(P0, ps, ps.factor) >= keep0) assert.equal(P1, P0, `${single} ${mode} ${P0}`);
        else assert.ok(keep1 - keep0 < 0.05, `${single} ${mode} ${P0}: зайве ${keep1 - keep0}`);
      }
    }
  }
});

test("2027: «Економ» 2027 дешевший за нинішній «Звичайний» для тієї ж ціни до 10 000 — націнка менша, ніж зараз", () => {
  const now = prosaleFinal(5000, { k: 2, rate: 6.29 });
  const jan = prosaleFinal(5000, { rules: "2027", factor: 0.75, single: 12.57, threshold: 20000, rate: 6.29 });
  assert.ok(jan < now, `${jan} < ${now}`);
  assert.ok(jan > 5000);
});

// Рішення власника 27.12.2026: з 01.01.2027 «піднімаємо ціну товару на стільки щоб заробіток був як на економі 50%».
const { rowPrices, sameProfit2027 } = await import("../src/core/pricing.mjs");
const { productionConfig, PRODUCTION_CHEAP_RULE: CHEAP } = await import("../src/pipeline/production.mjs");
const { terms2027 } = await import("../src/core/prosale.mjs");
const { renderOffer } = await import("../src/core/yml.mjs");
const CFG = (await import("../config/default.json", { with: { type: "json" } })).default;
// Правила й режим задано явно: у config/default.json вони чинні з 01.01.2027, а тут порівнюємо «до» і «після».
const rules = (extra) => productionConfig({ ...CFG, pricing: { ...CFG.pricing, payoutFee: undefined, ...extra } }).pricing; // виплату Пром-оплати перевірено окремо
const OLD = rules({ prosaleRules: undefined, prosaleMode: undefined }), NEW = rules({ prosaleRules: "2027", prosaleMode: "економ" });
const fee = (p) => CHEAP.delivery.find(([m]) => p >= m)?.[1] ?? 0;
const CLICK27 = Object.entries(RATES_2027.categories).find(([, c]) => c.click != null)[0];

test("01.01.2027: заробіток у грн не менший, ніж на «Економі» 50 %, і зайвого — менше за крок ціни; РРЦ від 120 до 90 000", () => {
  for (const cat of ["142001", "14200386", "14200317", "999999999"]) {
    const row = { "Offer ID": "1", "Категорія Prom ID": cat }, t = terms2027(row, CHEAP.unknownRate);
    for (const rrp of [120, 187, 199, 335, 640, 699, 990, 1264, 1499, 1500, 2450, 9999, 14500, 21000, 90000]) {
      const a = rowPrices(row, rrp, true, OLD, null, rrp * 0.9).final, r = rowPrices(row, rrp, true, NEW, null, rrp * 0.9), b = r.final;
      const was = a - prosaleCommission(a, t.oldEcon) - fee(a), keep = (p) => p - prosaleCommission2027(p, t, 0.75) - fee(p);
      assert.ok(b >= a && b % 4 === 0 && r.base === b * 1.25, `${cat} ${rrp}: ${a} → ${b}`);
      assert.ok(keep(b) >= was - 1e-3, `${cat} ${rrp}: ${was} → ${keep(b)}`);
      if (b > a) assert.ok(keep(b - 4) < was, `${cat} ${rrp}: вистачило б ${b - 4}`);
    }
  }
});

test("01.01.2027: «за перехід» — без змін; «Ціна власника» з міткою «Економ» — без змін, без мітки або з дозволом піднімається; «Ціна вручну» піднімається; без прапорця все як було", () => {
  const row = { "Offer ID": "1", "Категорія Prom ID": "14200386" };
  const at = (r, p) => rowPrices(r, 2450, true, p, null, 2200).final;
  assert.equal(at({ ...row, "Категорія Prom ID": CLICK27 }, NEW), at({ ...row, "Категорія Prom ID": CLICK27 }, OLD));
  const own = { ...row, "Ціна власника": "2601", [PROSALE_TARIFF_COLUMN]: "Економ" }, man = { ...row, "Ціна вручну": "2601" };
  assert.equal(at(own, NEW), at(own, OLD));
  assert.ok(at(own, { ...NEW, prosaleOwnerPrices: true }) > at(own, OLD));
  // Рішення власника 30.12.2026 (167 товарів сезонної акції): мітку знято, тож ціна йде за тарифом і 1 січня не падає назад.
  for (const label of ["", "Звичайний"]) assert.equal(at({ ...own, [PROSALE_TARIFF_COLUMN]: label }, NEW), at(own, { ...NEW, prosaleOwnerPrices: true }), label);
  assert.ok(at(man, NEW) > at(man, OLD));
  assert.equal(at({ ...row, [PROSALE_TARIFF_COLUMN]: "Звичайний" }, NEW), at(row, NEW), "тариф рядка не впливає");
  assert.deepEqual(rowPrices(row, 2450, true, { ...NEW, prosaleRules: undefined }, null, 2200), rowPrices(row, 2450, true, OLD, null, 2200));
  assert.equal(sameProfit2027(1000, null, NEW), 1000);
});

test("01.01.2027, «Звичайний»: ціна, яка вже дає заробіток «Економу» 50 %, лишається; де комісія зросла — піднімається до того самого заробітку", () => {
  const usual = rules({ prosaleRules: "2027", prosaleMode: "звичайний" });
  let same = 0, raised = 0;
  for (const cat of ["142001", "14200386", "14200317"]) {
    const row = { "Offer ID": "1", "Категорія Prom ID": cat }, t = terms2027(row, CHEAP.unknownRate);
    const keep = (p) => p - prosaleCommission2027(p, t, 1) - fee(p);
    for (const column of [null, "Ціна вручну", "Ціна власника"]) {
      for (const rrp of [120, 187, 199, 335, 640, 699, 990, 1264, 1499, 1500, 2450, 7300, 9100, 9999, 14500, 21000, 90000]) {
        const r = column ? { ...row, [column]: String(rrp) } : row;
        const econ = rowPrices(r, rrp, true, OLD, null, rrp * 0.9).final, was = econ - prosaleCommission(econ, t.oldEcon) - fee(econ);
        const before = rowPrices(r, rrp, true, OLD, { k: 2, rate: t.oldEcon }, rrp * 0.9).final;      // ціна «Звичайного» в грудні 2026
        const next = rowPrices(r, rrp, true, usual, null, rrp * 0.9), name = `${cat} ${column} ${rrp}: ${before} → ${next.final}`;
        assert.ok(next.final % 4 === 0 && next.base === next.final * 1.25, name);
        assert.ok(keep(next.final) > was - 4, name);
        if (Math.abs(keep(before) - was) < 4) { assert.equal(next.final, before, name); same++; }
        else { assert.ok(keep(next.final) >= was - 1e-3 && (next.final === econ || keep(next.final - 4) < was), name); raised++; }
        if (before > 11000) assert.ok(next.final > before, name);                                      // від 10 000 грн комісія справді більша
      }
    }
  }
  assert.ok(same > 60 && raised > 20, `${same} / ${raised}`);
});

/** Рядок каталогу, який фід публікує, і перевірка цього рядка фідом за правилами pricing. */
async function feedCase() {
  const { generateSynthetic } = await import("../src/synth/generator.mjs");
  const { parseSupplierText } = await import("../src/core/supplier-feed.mjs");
  const { planRows, LIVE_COLUMNS } = await import("../src/core/sync-plan.mjs");
  const { groupsForYml, objectsFromValues, GROUP_HEADERS } = await import("../src/core/yml.mjs");
  const now = Date.parse("2027-01-01T08:00:00Z"), stamp = new Date(now).toISOString();
  const s = generateSynthetic({ products: 12, queue: 0, deferred: 0, newOffers: 0, seed: 11, now });
  const [h, ...rest] = s.sheets["Основний каталог"], rows = rest.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""])));
  const parsed = await parseSupplierText(s.supplierXml(), { maximumChars: 45_000_000, identityFields: true });
  const all = parsed.offers instanceof Map ? parsed.offers : new Map(Object.entries(parsed.offers));
  const { groupMap } = groupsForYml(objectsFromValues(s.groups, GROUP_HEADERS));
  const base = { ...rows.find((x) => x["Наявність"] === "+" && x["Стан синхронізації"] === "ЗІСТАВЛЕНО" && x["Статус імпорту"] === "ДОЗВОЛЕНО"), "Категорія Prom ID": "14200386" };
  const sid = base["ID постачальника"];
  /** by(pr) — рядок після «Цін» за правилами pr; show(row, pr) — той самий рядок у фіді. */
  return (price, cells = {}) => {
    const drop = Math.round(price * 90) / 100, r = { ...base, ...cells, "Ціна постачальника": price, "Дроп-ціна": drop };
    const offers = new Map(all).set(sid, { ...all.get(sid), price, drop });
    const by = (pr) => { const [p] = planRows([r], offers, stamp, pr); return Object.fromEntries(Object.entries(r).map(([k, v]) => { const i = LIVE_COLUMNS.indexOf(k); return [k, i >= 0 ? p.next[i] : v]; })); };
    const show = (row, pricing = NEW) => renderOffer(row, { success: new Date(row["Оновлено"]).getTime(), groupMap, pricing, missingPolicy: "unavailable", conflictPolicy: "isolate", inStock: true });
    return { by, show };
  };
}

test("01.01.2027: «Ціни» пишуть нову ціну, фід приймає її і стару (доки рядок не перераховано), а довільну — ні", async () => {
  const make = await feedCase();
  for (const price of [335, 1264, 2450]) {
    const { by, show } = make(price), a = by(OLD), b = by(NEW);
    assert.ok(Number(b["Ціна кінцева"]) > Number(a["Ціна кінцева"]), String(price));
    for (const row of [a, b]) { const o = show(row); assert.ok(!o.issue && o.kind === "published", `${price}: ${row["Ціна кінцева"]}`); }
    const f = Number(b["Ціна кінцева"]) + 1001;
    assert.throws(() => show({ ...b, "Ціна кінцева": f, "Ціна": f * 1.25 }), /не відповідають погодженій формулі/, "довільна ціна");
  }
});

// 30.12.2026 у всіх розділах поставлено «Звичайний»: 1 січня в таблиці лежатимуть ціни з націнкою 2026 року. Без цього фід між вмиканням
// правил і «Цінами» прибрав би з продажу 590 товарів на «Звичайному» і 1878 на «Економі» (розрахунок на таблиці 30.12).
test("01.01.2027: фід приймає ціни з націнкою «Звичайний» 2026 року, доки «Ціни» не перерахували рядок; довільну — ні", async () => {
  const make = await feedCase(), prosaleCategories = { 14200386: "Звичайний" };
  for (const mode of ["звичайний", "економ"]) {
    const next = { ...NEW, prosaleMode: mode, prosaleCategories };
    for (const [price, cells] of [[335, {}], [1264, {}], [2450, {}], [14500, {}], [2450, { "Ціна власника": "2601" }], [2450, { "Ціна власника": "2601", [PROSALE_TARIFF_COLUMN]: "Економ" }]]) {
      const { by, show } = make(price, cells), was = by({ ...OLD, prosaleCategories }), will = by(next), name = `${mode} ${price} ${JSON.stringify(cells)}`;
      for (const row of [was, will]) { const o = show(row, next); assert.ok(!o.issue && o.kind === "published", `${name}: ${row["Ціна кінцева"]}`); }
      const f = Number(was["Ціна кінцева"]) + 1001;
      assert.throws(() => show({ ...was, "Ціна кінцева": f, "Ціна": f * 1.25 }, next), /не відповідають погодженій формулі/, name);
    }
  }
});

// Власник 01.01.2027: «якщо завтра дадуть статус топ продавця поставимо на економ». Ціни від 10 000 грн на «Звичайному» 2027 не збігаються з
// жодною ціною 2026 року, тож без цього фід між викладкою сервера і «Цінами» прибрав би ці товари з продажу.
test("2027: режим змінено («Звичайний» ↔ «Економ») — фід приймає ціни попереднього режиму, доки «Ціни» не перерахували рядок; довільну — ні", async () => {
  const make = await feedCase(), prosaleCategories = { 14200386: "Звичайний" };
  const at = (prosaleMode) => ({ ...NEW, prosaleMode, prosaleCategories });
  for (const [from, to] of [["звичайний", "економ"], ["економ", "звичайний"]]) {
    for (const [price, cells] of [[335, {}], [1264, {}], [2450, {}], [14500, {}], [24000, {}], [14500, { "Ціна власника": "15000" }]]) {
      const { by, show } = make(price, cells), was = by(at(from)), will = by(at(to)), name = `${from} → ${to} ${price} ${JSON.stringify(cells)}`;
      for (const row of [was, will]) {
        const offer = show(row, at(to));
        assert.ok(!offer.issue && offer.kind === "published", `${name}: ${row["Ціна кінцева"]}`);
      }
      const wrong = Number(was["Ціна кінцева"]) + 1001;
      assert.throws(() => show({ ...was, "Ціна кінцева": wrong, "Ціна": wrong * 1.25 }, at(to)), /не відповідають погодженій формулі/, name);
    }
  }
});

// Власник 01.01.2027: «під новий економ ціни став подивись чи немає ніде мінусу якщо є підніми до мін заробітку цін групи».
const { CARD_PAYOUT_FEE, notMinusWithPayout } = await import("../src/core/pricing.mjs");
const PAY = { ...NEW, payoutFee: CARD_PAYOUT_FEE }, NO_PAY = { ...NEW, payoutFee: undefined };
const norm = (p) => CHEAP.profit.find(([m]) => p >= m)?.[1] ?? 0;

test("Пром-оплата −3,5 %: ціна в мінусі піднімається до мінімального заробітку групи, найменшим кроком; хто не в мінусі — без змін", () => {
  let same = 0, raised = 0;
  for (const cat of ["142001", "14200386", "14200317", "999999999", CLICK27]) {
    const row = { "Offer ID": "1", "Категорія Prom ID": cat }, t = terms2027(row, CHEAP.unknownRate);
    for (const column of [null, "Ціна вручну", "Ціна власника"]) {
      for (const rrp of [24, 95, 120, 187, 199, 335, 640, 699, 990, 1264, 1499, 1500, 2450, 5500, 9999, 14500, 21000, 90000]) {
        for (const share of [0.7, 0.85, 0.9, 0.945]) {
          const r = column ? { ...row, [column]: String(rrp) } : row, drop = Math.round(rrp * share * 100) / 100;
          const a = rowPrices(r, rrp, true, NO_PAY, null, drop).final, next = rowPrices(r, rrp, true, PAY, null, drop), b = next.final;
          const left = (p) => p - (t ? prosaleCommission2027(p, t, 0.75) : 0) - 0.97 * drop - fee(p) - 0.035 * p, name = `${cat} ${column} ${rrp} × ${share}: ${a} → ${b}`;
          assert.ok(b % 4 === 0 && next.base === b * 1.25, name);
          if (left(a) >= 0) { assert.equal(b, a, name); same++; continue; }
          assert.ok(b > a && left(b) >= norm(b) - 1e-6 && left(b - 4) < norm(b - 4), `${name}, лишається ${left(b)}`);
          raised++;
        }
      }
    }
  }
  assert.ok(same > 300 && raised > 100, `${same} / ${raised}`);
});

test("Пром-оплата −3,5 %: постійна ціна з міткою «Економ» — без змін; дропу немає — оцінка 90 % РРЦ; хибний дроп не підніме ціну понад дві РРЦ; без payoutFee правило не діє", () => {
  const row = { "Offer ID": "1", "Категорія Prom ID": "14200386" }, own = { ...row, "Ціна власника": "2450", [PROSALE_TARIFF_COLUMN]: "Економ" };
  assert.deepEqual(rowPrices(own, 2450, true, PAY, null, 2400), rowPrices(own, 2450, true, NO_PAY, null, 2400));
  assert.equal(rowPrices(row, 2450, true, PAY, null, null).final, rowPrices(row, 2450, true, PAY, null, 2450 * 0.9).final);
  assert.ok(rowPrices(row, 2450, true, PAY, null, 9000).final <= 4900);
  for (const payoutFee of [undefined, 0]) assert.equal(notMinusWithPayout(1000, 1000, 2000, null, { ...PAY, payoutFee }), 1000);
  assert.equal(CFG.pricing.payoutFee, CARD_PAYOUT_FEE);
});

test("Пром-оплату або режим змінено — фід приймає ціни попереднього стану, доки «Ціни» не перерахували рядок; довільну — ні", async () => {
  const make = await feedCase(), prosaleCategories = { 14200386: "Звичайний" };
  const states = [["звичайний", undefined], ["економ", undefined], ["економ", CARD_PAYOUT_FEE], ["звичайний", CARD_PAYOUT_FEE]].map(([prosaleMode, payoutFee]) => ({ ...NEW, prosaleMode, payoutFee, prosaleCategories }));
  let differ = 0;
  for (const [price, cells] of [[335, {}], [1264, {}], [1899, {}], [2450, {}], [14500, {}], [24000, {}], [2450, { "Ціна вручну": "2500" }], [14500, { "Ціна власника": "15000" }]]) {
    const { by, show } = make(price, cells), rows = states.map(by);
    for (const to of states) for (const row of rows) {
      const offer = show(row, to), name = `${price} ${JSON.stringify(cells)}: ${row["Ціна кінцева"]} за ${to.prosaleMode} / ${to.payoutFee}`;
      assert.ok(!offer.issue && offer.kind === "published", name);
      const wrong = Number(row["Ціна кінцева"]) + 1001;
      assert.throws(() => show({ ...row, "Ціна кінцева": wrong, "Ціна": wrong * 1.25 }, to), /не відповідають погодженій формулі/, name);
    }
    if (rows[1]["Ціна кінцева"] !== rows[2]["Ціна кінцева"]) differ++;
  }
  assert.ok(differ > 0, "жоден приклад не зачеплено правилом");
});
