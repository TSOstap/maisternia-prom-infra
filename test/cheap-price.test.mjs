// Рішення власника 23.12.2026: «для дешевих товарів менше 500 грн не застосовуй правило -5-6 грн від ррц, наоборот трішки підніми», «не нижче
// ррц і щоб був хоч заробіток норм»; того ж вечора — і для 500–1000 грн («подумай як краще… нижче ррц не бери»). Робочий шлях
// (productionConfig): РРЦ < 1000 і без ціни власника → найменша ціна з кроком 4 грн, не нижча за РРЦ, із заробітком не менше норми
// (комісія Prom, дроп × 0,97, «Дешева доставка»). Рішення власника 24.12.2026 («4. Так»): РРЦ 1000–1499,99 — РРЦ − 5, але заробіток теж не
// менший за норму (30 грн). Від 1500 грн — правило РРЦ − 5 без змін.
import test from "node:test";
import assert from "node:assert/strict";
import { generateSynthetic } from "../src/synth/generator.mjs";
import { cheapFinal, cheapFloor, finalStep, mtPrices, rowPrices, DEFAULT_PRICING, OWNER_PRICE_COLUMN, MANUAL_PRICE_COLUMN, MANUAL_ANCHOR_COLUMN } from "../src/core/pricing.mjs";
import { economRate, prosaleCommission, PROSALE_TARIFF_COLUMN } from "../src/core/prosale.mjs";
import { candidateRow } from "../src/core/sheet-sync.mjs";
import { renderOffer, patchOfferLive, groupsForYml, objectsFromValues, GROUP_HEADERS } from "../src/core/yml.mjs";
import { planRows, LIVE_COLUMNS } from "../src/core/sync-plan.mjs";
import { parseSupplierText } from "../src/core/supplier-feed.mjs";
import CONFIG from "../config/default.json" with { type: "json" };
import RATES from "../config/prosale-rates.json" with { type: "json" };
import { productionConfig, PRODUCTION_CHEAP_RULE } from "../src/pipeline/production.mjs";

// Правила 2026 року: ціна, від якої рахує й режим 2027 (test/prosale-2027.test.mjs).
const PROD = productionConfig({ ...CONFIG, pricing: { ...CONFIG.pricing, prosaleRules: undefined } }).pricing;
const C = PRODUCTION_CHEAP_RULE;
const NOW = Date.parse("2026-12-23T18:00:00Z");
const STAMP = new Date(NOW).toISOString();
const [ORDER_CAT, ORDER] = Object.entries(RATES.categories).find(([, c]) => c.order >= 7 && c.order <= 8);
const [CLICK_CAT] = Object.entries(RATES.categories).find(([, c]) => !Number.isFinite(c.order));
const floorOf = (table, p) => table.find(([min]) => p >= min)?.[1] ?? 0;
const profit = (p, drop, rate) => p - prosaleCommission(p, rate) - 0.97 * drop - floorOf(C.delivery, p);

test("правило є лише в робочому конфігу; еталон (+5) і формула за замовчуванням — без нього", () => {
  assert.equal(PROD.cheap, C);
  assert.equal(CONFIG.pricing.cheap, undefined);
  assert.equal(DEFAULT_PRICING.cheap, undefined);
  assert.equal(finalStep(PROD), 4);
});

test("замовлення 449363826 (Yato YT-04691): РРЦ 192,5, дроп 170, комісія 7,51 % — 196 замість 184, заробіток 16 замість 5", () => {
  assert.equal(cheapFinal(192.5, 170, 7.51, PROD), 196);
  assert.ok(profit(184, 170, 7.51) < 6);
  assert.ok(profit(196, 170, 7.51) >= 15);
});

test("до 1000 грн: не нижче РРЦ, заробіток не менше норми, крок 4 грн — і це найменша така ціна", () => {
  for (const [rrp, drop] of [[20, 16], [24, 21.6], [99, 89], [107, 94.47], [159, 143.1], [185, 150], [199, 175.12], [200, 176], [235, 210], [299, 275], [349, 317.59], [450, 396], [499, 449.1], [499.99, 450], [500, 450], [599, 527.1], [660, 594], [689, 620.1], [699, 612], [700, 630], [749, 674.1], [890, 801], [999, 899.1], [999.99, 850]])
    for (const rate of [0, 4.47, 7.5, 12.5]) {
      const p = cheapFinal(rrp, drop, rate, PROD), why = `РРЦ ${rrp}, дроп ${drop}, ${rate} % → ${p}`;
      assert.equal(p % 4, 0, why);
      assert.ok(p >= rrp, "не нижче РРЦ: " + why);
      assert.ok(profit(p, drop, rate) >= floorOf(C.profit, p) - 1e-9, "заробіток: " + why);
      for (let q = Math.ceil(rrp / 4) * 4; q < p; q += 4) assert.ok(profit(q, drop, rate) < floorOf(C.profit, q), `є менша ціна ${q}: ` + why);
    }
});

test("дроп помилковий (удвічі вищий за РРЦ) — ціна не вища за 2 × РРЦ; дропу немає — оцінка 90 % РРЦ", () => {
  assert.ok(cheapFinal(100, 900, 7, PROD) <= 200);
  assert.equal(cheapFinal(235, null, 7.5, PROD), cheapFinal(235, 235 * 0.9, 7.5, PROD));
  assert.equal(cheapFinal(235, 0, 7.5, PROD), cheapFinal(235, 235 * 0.9, 7.5, PROD));
});

test("1000–1499,99 грн: ціна РРЦ − 5, якщо заробіток уже від 30 грн; інакше — найменша вища, де він є", () => {
  let raised = 0, kept = 0;
  for (const [rrp, drop] of [[1000, 900], [1000, 800], [1040, 936], [1100, 990], [1199, 1079.1], [1264, 1137.6], [1264, 1010], [1350, 1215], [1499.99, 1350], [1499.99, 1499]])
    for (const rate of [0, 4.47, 7.5, 12.5]) {
      const std = mtPrices(rrp, true, { ...PROD, cheap: undefined }).final, p = cheapFinal(rrp, drop, rate, PROD), why = `РРЦ ${rrp}, дроп ${drop}, ${rate} % → ${p}`;
      assert.equal(cheapFloor(rrp, rate, PROD), std, why);
      assert.equal(p % 4, 0, why);
      assert.ok(p >= std, "не нижче звичайної ціни: " + why);
      assert.ok(profit(p, drop, rate) >= 30 - 1e-9, "заробіток: " + why);
      if (profit(std, drop, rate) >= 30) { kept++; assert.equal(p, std, "заробіток уже є — ціна без змін: " + why); } else raised++;
      for (let q = std; q < p; q += 4) assert.ok(profit(q, drop, rate) < 30, `є менша ціна ${q}: ` + why);
    }
  assert.ok(raised >= 5 && kept >= 5, `піднято ${raised}, без змін ${kept}`);
});

test("межі: 999,99 — не нижче РРЦ; 1000–1499,99 — від РРЦ − 5; 1500 і вище — РРЦ − 5 без змін", () => {
  const row = { "Категорія Prom ID": ORDER_CAT };
  assert.deepEqual([C.notBelowRrp, C.below], [1000, 1500]);
  const a = rowPrices(row, 999.99, true, PROD, null, 900);
  assert.equal(a.rule.cheap, true);
  assert.ok(a.final >= 1000);
  assert.equal(a.base, a.final * 1.25);
  assert.equal(a.discount, "20%");
  for (const [rrp, cheap] of [[1000, true], [1012, true], [1499.99, true], [1500, undefined], [1999, undefined], [25717, undefined]]) {
    const { rule, ...b } = rowPrices(row, rrp, true, PROD, null, rrp * 0.8); // дроп низький — заробіток і так більший за норму
    assert.equal(rule.cheap, cheap);
    assert.deepEqual(b, mtPrices(rrp, true, { ...PROD, cheap: undefined }));
  }
  const low = rowPrices(row, 1500, true, PROD, null, 1490); // від 1500 малий заробіток ціну не змінює
  assert.equal(low.final, mtPrices(1500, true, { ...PROD, cheap: undefined }).final);
});

test("«Ціна власника» і «Ціна вручну» мають перевагу — рахуються як раніше (вписане − 5); знята ручна ціна — знову правило", () => {
  const row = { "Категорія Prom ID": ORDER_CAT };
  const own = rowPrices({ ...row, [OWNER_PRICE_COLUMN]: "229" }, 192.5, true, PROD, null, 170);
  assert.deepEqual([own.rule.kind, own.final], ["owner", 224]);
  const man = rowPrices({ ...row, [MANUAL_PRICE_COLUMN]: "221", [MANUAL_ANCHOR_COLUMN]: "192.5" }, 192.5, true, PROD, null, 170);
  assert.deepEqual([man.rule.kind, man.final], ["manual", 216]);
  const stale = rowPrices({ ...row, [MANUAL_PRICE_COLUMN]: "221", [MANUAL_ANCHOR_COLUMN]: "190" }, 192.5, true, PROD, null, 170);
  assert.deepEqual([stale.rule.kind, stale.rule.anchor, stale.rule.cheap], ["standard", "stale", true]);
  assert.equal(stale.final, cheapFinal(192.5, 170, ORDER.order, PROD));
});

test("комісія: ставка категорії; «за перехід» — 0; невідома категорія — обережні 10 %", () => {
  assert.equal(economRate({ "Категорія Prom ID": ORDER_CAT }), ORDER.order);
  assert.equal(economRate({ "Категорія Prom ID": CLICK_CAT }), 0);
  assert.equal(economRate({ "Категорія Prom ID": "999999999" }), null);
  assert.equal(economRate({}), null);
  const at = (cat) => rowPrices({ "Категорія Prom ID": cat }, 319, true, PROD, null, 287.1).final;
  assert.equal(at(CLICK_CAT), cheapFinal(319, 287.1, 0, PROD));
  assert.equal(at("999999999"), cheapFinal(319, 287.1, 10, PROD));
});

test("дорожчий тариф ProSale: норма заробітку лишається і з більшою комісією (без націнки зверху)", () => {
  for (const [rrp, drop] of [[192.5, 170], [194.75, 171.38], [319, 287.1], [480, 432], [660, 594], [890, 801]]) for (const k of [2, 2.5, 3]) {
    const { final } = rowPrices({ "Категорія Prom ID": ORDER_CAT }, rrp, true, PROD, { k, rate: ORDER.order }, drop);
    assert.equal(final, cheapFinal(rrp, drop, ORDER.order, PROD, k));
    assert.ok(final - prosaleCommission(final, ORDER.order, k) - 0.97 * drop - floorOf(C.delivery, final) >= floorOf(C.profit, final) - 1e-9, `${rrp} × ${k} → ${final}`);
  }
  // 1000–1499,99: відлік — від звичайної ціни з націнкою тарифу; заробіток уже є — ціна та сама, що й без правила
  for (const [rrp, drop] of [[1000, 900], [1264, 1137.6], [1264, 1010], [1499, 1300]]) for (const k of [2, 2.5, 3]) {
    const ps = { k, rate: ORDER.order }, std = mtPrices(rrp, true, { ...PROD, cheap: undefined }, ps).final;
    const { final } = rowPrices({ "Категорія Prom ID": ORDER_CAT }, rrp, true, PROD, ps, drop);
    const left = (p) => p - prosaleCommission(p, ORDER.order, k) - 0.97 * drop - 30;
    assert.ok(final >= std && left(final) >= 30 - 1e-9, `${rrp} × ${k} → ${final}`);
    if (left(std) >= 30) assert.equal(final, std);
  }
});

async function world(price) {
  const s = generateSynthetic({ products: 12, queue: 0, deferred: 0, newOffers: 0, seed: 11, now: NOW });
  const h = s.sheets["Основний каталог"][0];
  const rows = s.sheets["Основний каталог"].slice(1).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""])));
  const r = { ...rows.find((x) => x["Наявність"] === "+" && x["Стан синхронізації"] === "ЗІСТАВЛЕНО" && x["Статус імпорту"] === "ДОЗВОЛЕНО"), "Категорія Prom ID": ORDER_CAT };
  const parsed = await parseSupplierText(s.supplierXml(), { maximumChars: 45_000_000, identityFields: true });
  const all = parsed.offers instanceof Map ? parsed.offers : new Map(Object.entries(parsed.offers));
  const offers = new Map(all).set(r["ID постачальника"], { ...all.get(r["ID постачальника"]), price, drop: Math.round(price * 90) / 100 });
  return { r: { ...r, "Ціна постачальника": price, "Дроп-ціна": Math.round(price * 90) / 100 }, offers, groupMap: groupsForYml(objectsFromValues(s.groups, GROUP_HEADERS)).groupMap };
}
const apply = (row, p) => Object.fromEntries(Object.entries(row).map(([k, v]) => { const i = LIVE_COLUMNS.indexOf(k); return [k, i >= 0 ? p.next[i] : v]; }));
const opt = (r, groupMap) => ({ success: new Date(r["Оновлено"]).getTime(), groupMap, pricing: PROD, missingPolicy: "unavailable", conflictPolicy: "isolate", inStock: true });
const FORMULA = /не відповідають погодженій формулі/;

test("«Ціни» пишуть ціну правила, фід її приймає; старі ціни (−5 і +5) погоджені до перерахунку; довільна — ні", async () => {
  for (const [price, wrong] of [[235, [220, 232, 234, 400]], [690, [676, 688, 694, 896]], [890, [872, 888, 894, 1156]], [1100, [1088, 1098, 1500]], [1264, [1252, 1258, 1700]]]) {
    const w = await world(price);
    const [p] = planRows([w.r], w.offers, STAMP, PROD);
    const row = apply(w.r, p);
    assert.equal(p.rule.cheap, true);
    assert.equal(row["Ціна кінцева"], cheapFinal(price, Math.round(price * 90) / 100, ORDER.order, PROD));
    const ok = renderOffer(row, opt(row, w.groupMap));
    assert.ok(!ok.issue && ok.kind === "published");
    assert.ok(ok.xml.includes("<price>" + Number(row["Ціна"]).toFixed(2) + "</price><discount>20%</discount>"));
    assert.equal(patchOfferLive(ok.xml, row, { pricing: PROD, inStock: true }), ok.xml);
    for (const extra of [-5, 5]) {
      const [q] = planRows([w.r], w.offers, STAMP, { ...PROD, cheap: undefined, extra });
      const old = apply(w.r, q), o = renderOffer(old, opt(old, w.groupMap));
      assert.ok(!o.issue && o.kind === "published", "надбавка " + extra);
      assert.ok(o.xml.includes("<price>" + Number(old["Ціна"]).toFixed(2) + "</price>"));
    }
    for (const f of wrong) assert.throws(() => renderOffer({ ...row, "Ціна кінцева": f, "Ціна": f * 1.25 }, opt(row, w.groupMap)), FORMULA, String(f));
    assert.throws(() => renderOffer({ ...row, "Ціна": Number(row["Ціна"]) + 5 }, opt(row, w.groupMap)), FORMULA, "база не від цієї кінцевої");
  }
});

test("категорію або ставку змінено, «Ціни» ще не перерахували — товар із фіду не зникає", async () => {
  for (const price of [335, 1100]) {
    const w = await world(price);
    const [p] = planRows([w.r], w.offers, STAMP, PROD);
    const row = apply(w.r, p);
    for (const cat of [CLICK_CAT, "999999999"]) {
      const moved = { ...row, "Категорія Prom ID": cat };
      assert.notEqual(rowPrices(moved, price, true, PROD, null, price * 0.9).final, row["Ціна кінцева"], "за новою ставкою ціна інша");
      const o = renderOffer(moved, opt(moved, w.groupMap));
      assert.ok(!o.issue && o.kind === "published", cat);
      assert.ok(o.xml.includes("<price>" + Number(row["Ціна"]).toFixed(2) + "</price>"), "у фіді — ціна таблиці");
    }
  }
});

test("ціну власника щойно вписали, «Ціни» ще не перерахували — дешевий товар із фіду не зникає (№ 63 для робочого конфігу)", async () => {
  for (const price of [99, 235, 335, 480, 640, 890, 1100, 1264, 1490]) {
    const w = await world(price);
    const [p] = planRows([w.r], w.offers, STAMP, PROD);
    const std = apply(w.r, p);
    for (const cells of [{ [OWNER_PRICE_COLUMN]: String(price + 60) }, { [MANUAL_PRICE_COLUMN]: String(price + 60), [MANUAL_ANCHOR_COLUMN]: "" }]) {
      const row = { ...std, ...cells }, o = renderOffer(row, opt(row, w.groupMap));
      assert.ok(!o.issue && o.kind === "published", price + " " + JSON.stringify(cells));
      assert.ok(o.xml.includes("<price>" + Number(std["Ціна"]).toFixed(2) + "</price>"), "поки що ціна таблиці");
    }
  }
});

test("«Оновити товари» порахували ціну від нового дропу, а «Дроп-ціна» в таблиці ще стара — товар із фіду не зникає", async () => {
  for (const [price, drop, oldDrop] of [[210, 189, 211.5], [235, 211.5, 190], [335, 301.5, 270], [335, 270, 330], [99, 80, 97], [690, 621, 600], [890, 801, 840], [1100, 990, 880], [1264, 1010, 1137.6], [1264, 1137.6, 1010]]) {
    const w = await world(price);
    const id = w.r["ID постачальника"], offers = new Map(w.offers).set(id, { ...w.offers.get(id), drop });
    const [p] = planRows([w.r], offers, STAMP, PROD);
    const row = { ...apply(w.r, p), "Дроп-ціна": oldDrop }, o = renderOffer(row, opt(row, w.groupMap));
    assert.equal(Number(row["Ціна кінцева"]), cheapFinal(price, drop, ORDER.order, PROD));
    assert.ok(!o.issue && o.kind === "published", `${price}: дроп ${oldDrop} → ${drop}`);
  }
});

test("новинка до 1500 грн у «Нових товарах» — одразу за правилом (категорії ще немає — комісія 10 %), від 1500 — як було", () => {
  const offer = (price, drop) => ({ id: "900000001", sku: "X-1", nameUa: "Товар", nameRu: "Товар", price, drop, available: true, currency: "UAH", quantity: "", vendor: "X", url: "" });
  const at = (price, drop) => candidateRow(offer(price, drop), null, STAMP, PROD);
  assert.equal(at(192.5, 170)["Ціна кінцева"], cheapFinal(192.5, 170, C.unknownRate, PROD));
  assert.equal(at(192.5, undefined)["Ціна кінцева"], cheapFinal(192.5, null, C.unknownRate, PROD));
  assert.equal(at(890, 801)["Ціна кінцева"], cheapFinal(890, 801, C.unknownRate, PROD));
  assert.equal(at(1264, 1137.6)["Ціна кінцева"], cheapFinal(1264, 1137.6, C.unknownRate, PROD));
  assert.equal(at(1999, 1800)["Ціна кінцева"], mtPrices(1999, true, PROD).final);
  assert.equal(at(0, 0)["Ціна кінцева"], "", "некоректна ціна — як раніше");
});

test("тариф ProSale рядка дорожчий — теж проходить «Ціни» → фід", async () => {
  const w = await world(335);
  const r = { ...w.r, [PROSALE_TARIFF_COLUMN]: "Звичайний" };
  const [p] = planRows([r], w.offers, STAMP, PROD);
  const row = apply(r, p), o = renderOffer(row, opt(row, w.groupMap));
  assert.ok(row["Ціна кінцева"] > cheapFinal(335, 301.5, ORDER.order, PROD));
  assert.ok(!o.issue && o.kind === "published");
});
