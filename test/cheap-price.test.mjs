// Рішення власника 23.12.2026: «для дешевих товарів менше 500 грн не застосовуй правило -5-6 грн від ррц, наоборот трішки підніми», «не нижче
// ррц і щоб був хоч заробіток норм»; того ж вечора — і для 500–1000 грн («подумай як краще… нижче ррц не бери»). Робочий шлях
// (productionConfig): РРЦ < 1000 і без ціни власника → найменша ціна з кроком 4 грн, не нижча за РРЦ, із заробітком не менше норми
// (комісія Prom, дроп × 0,97, «Дешева доставка»). Від 1000 грн — правило РРЦ − 5 без змін.
import test from "node:test";
import assert from "node:assert/strict";
import { generateSynthetic } from "../src/synth/generator.mjs";
import { cheapFinal, finalStep, mtPrices, rowPrices, DEFAULT_PRICING, OWNER_PRICE_COLUMN, MANUAL_PRICE_COLUMN, MANUAL_ANCHOR_COLUMN } from "../src/core/pricing.mjs";
import { economRate, prosaleCommission, PROSALE_TARIFF_COLUMN } from "../src/core/prosale.mjs";
import { candidateRow } from "../src/core/sheet-sync.mjs";
import { renderOffer, patchOfferLive, groupsForYml, objectsFromValues, GROUP_HEADERS } from "../src/core/yml.mjs";
import { planRows, LIVE_COLUMNS } from "../src/core/sync-plan.mjs";
import { parseSupplierText } from "../src/core/supplier-feed.mjs";
import CONFIG from "../config/default.json" with { type: "json" };
import RATES from "../config/prosale-rates.json" with { type: "json" };
import { productionConfig, PRODUCTION_CHEAP_RULE } from "../src/pipeline/production.mjs";

const PROD = productionConfig(CONFIG).pricing;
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

test("межа: 999,99 — ще правило, 1000 і вище — РРЦ − 5 без змін", () => {
  const row = { "Категорія Prom ID": ORDER_CAT };
  assert.equal(C.below, 1000);
  const a = rowPrices(row, 999.99, true, PROD, null, 900);
  assert.equal(a.rule.cheap, true);
  assert.ok(a.final >= 1000);
  assert.equal(a.base, a.final * 1.25);
  assert.equal(a.discount, "20%");
  for (const rrp of [1000, 1012, 1999, 25717]) {
    const { rule, ...b } = rowPrices(row, rrp, true, PROD, null, rrp * 0.9);
    assert.equal(rule.cheap, undefined);
    assert.deepEqual(b, mtPrices(rrp, true, { ...PROD, cheap: undefined }));
  }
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
  for (const [price, wrong] of [[235, [220, 232, 234, 400]], [690, [676, 688, 694, 896]], [890, [872, 888, 894, 1156]]]) {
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
  const w = await world(335);
  const [p] = planRows([w.r], w.offers, STAMP, PROD);
  const row = apply(w.r, p);
  for (const cat of [CLICK_CAT, "999999999"]) {
    const moved = { ...row, "Категорія Prom ID": cat };
    assert.notEqual(rowPrices(moved, 335, true, PROD, null, 301.5).final, row["Ціна кінцева"], "за новою ставкою ціна інша");
    const o = renderOffer(moved, opt(moved, w.groupMap));
    assert.ok(!o.issue && o.kind === "published", cat);
    assert.ok(o.xml.includes("<price>" + Number(row["Ціна"]).toFixed(2) + "</price>"), "у фіді — ціна таблиці");
  }
});

test("ціну власника щойно вписали, «Ціни» ще не перерахували — дешевий товар із фіду не зникає (№ 63 для робочого конфігу)", async () => {
  for (const price of [99, 235, 335, 480, 640, 890]) {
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
  for (const [price, drop, oldDrop] of [[210, 189, 211.5], [235, 211.5, 190], [335, 301.5, 270], [335, 270, 330], [99, 80, 97], [690, 621, 600], [890, 801, 840]]) {
    const w = await world(price);
    const id = w.r["ID постачальника"], offers = new Map(w.offers).set(id, { ...w.offers.get(id), drop });
    const [p] = planRows([w.r], offers, STAMP, PROD);
    const row = { ...apply(w.r, p), "Дроп-ціна": oldDrop }, o = renderOffer(row, opt(row, w.groupMap));
    assert.equal(Number(row["Ціна кінцева"]), cheapFinal(price, drop, ORDER.order, PROD));
    assert.ok(!o.issue && o.kind === "published", `${price}: дроп ${oldDrop} → ${drop}`);
  }
});

test("новинка до 1000 грн у «Нових товарах» — одразу за правилом (категорії ще немає — комісія 10 %), від 1000 — як було", () => {
  const offer = (price, drop) => ({ id: "900000001", sku: "X-1", nameUa: "Товар", nameRu: "Товар", price, drop, available: true, currency: "UAH", quantity: "", vendor: "X", url: "" });
  const at = (price, drop) => candidateRow(offer(price, drop), null, STAMP, PROD);
  assert.equal(at(192.5, 170)["Ціна кінцева"], cheapFinal(192.5, 170, C.unknownRate, PROD));
  assert.equal(at(192.5, undefined)["Ціна кінцева"], cheapFinal(192.5, null, C.unknownRate, PROD));
  assert.equal(at(890, 801)["Ціна кінцева"], cheapFinal(890, 801, C.unknownRate, PROD));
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
