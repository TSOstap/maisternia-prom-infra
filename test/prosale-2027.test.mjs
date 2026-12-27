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

// Рішення власника 27.12.2026 («готуй, але поки не впроваджуй»): правило дешевих товарів (РРЦ до 1500) рахує норму заробітку за комісією 2027 року.
test("правило до 1500 грн: без прапорця — стара ставка, з прапорцем — комісія 2027 і заробіток не менший за норму", async () => {
  const { rowPrices } = await import("../src/core/pricing.mjs");
  const { productionConfig, PRODUCTION_CHEAP_RULE: C } = await import("../src/pipeline/production.mjs");
  const CFG = (await import("../config/default.json", { with: { type: "json" } })).default;
  const R27 = (await import("../config/prosale-rates-2027.json", { with: { type: "json" } })).default.categories;
  const { economRate, prosaleCommission2027 } = await import("../src/core/prosale.mjs");
  const old = productionConfig(CFG).pricing, next = productionConfig({ ...CFG, pricing: { ...CFG.pricing, prosaleRules: "2027" } }).pricing;
  const cat = "14200386", row = { "Offer ID": "1", "Категорія Prom ID": cat }, floor = (t, p) => t.find(([m]) => p >= m)?.[1] ?? 0;
  assert.equal(economRate(row, old), R27[cat].oldEcon);
  assert.ok(Math.abs(economRate(row, next) - 0.75 * R27[cat].single) < 1e-9);
  assert.equal(economRate({ "Категорія Prom ID": "14400502" }, next), 0, "за перехід");
  assert.equal(economRate({ "Категорія Prom ID": "999999999" }, next), null);
  for (const [rrp, drop] of [[120, 100], [335, 301.5], [690, 621], [990, 891], [1264, 1137.6], [1499, 1349]]) {
    const a = rowPrices(row, rrp, true, old, null, drop).final, b = rowPrices(row, rrp, true, next, null, drop).final;
    assert.ok(b >= a, `${rrp}: ${a} → ${b}`);
    assert.ok(b - prosaleCommission2027(b, R27[cat], 0.75) - 0.97 * drop - floor(C.delivery, b) >= floor(C.profit, b) - 1e-6, `${rrp}: норма заробітку`);
    assert.equal(rowPrices({ ...row, "Тариф ProSale": "Звичайний" }, rrp, true, next, { rules: "2027", factor: 0.75, single: 14.6, threshold: 20000, rate: 7.3 }, drop).final, b);
  }
  assert.equal(rowPrices({ ...row, "Ціна власника": "335" }, 300, true, next, null, 200).final, rowPrices({ ...row, "Ціна власника": "335" }, 300, true, old, null, 200).final, "ціна власника не міняється");
});
