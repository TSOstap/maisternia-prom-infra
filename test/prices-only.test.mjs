/** ENG-29 — «Оновити ціни й наявність» (рішення власника 03.11.2026): лише 8 колонок LIVE змінених рядків «Основного каталогу»
 *  з операційного фіду, за ключем через шлюз W2, + «Журнал». Синтетика, таблиця в пам'яті, мережі немає. */
import test from "node:test";
import assert from "node:assert/strict";
import { generateSynthetic } from "../src/synth/generator.mjs";
import { readSheet, LIVE_COLUMNS } from "../src/core/sync-plan.mjs";
import { mtText } from "../src/core/text.mjs";
import { planPrices, kitChanged } from "../src/core/prices-only.mjs";
import { parseSupplierText } from "../src/core/supplier-feed.mjs";
import { updatePrices } from "../src/pipeline/prices-run.mjs";
import { MemorySheets } from "../src/pipeline/sheets-writer.mjs";
import { MemoryStore } from "../src/pipeline/safe-write/store.mjs";
import { WriteGateway } from "../src/pipeline/safe-write/gateway.mjs";
import * as WT from "../src/pipeline/safe-write/write-target.mjs";
import { RUN_PLAN_KEY } from "../src/pipeline/run-plan.mjs";
import { perturb } from "../src/verify/supplier-shadow.mjs";
import { productionConfig } from "../src/pipeline/production.mjs";
import { PRESENCE_COLUMN } from "../src/core/supplier-presence.mjs";
import { ownerSummary } from "../src/pipeline/ops-summary.mjs";
import baseConfig from "../config/default.json" with { type: "json" };

const NOW = Date.parse("2026-11-03T08:00:00Z");
const MAIN = "Основний каталог", JOURNAL = "Журнал";
const cfg = (f) => { const c = productionConfig(structuredClone(baseConfig)); c.supplier.minimumOffers = 10; f?.(c); return c; };
const okCc = (removed = []) => Object.freeze({ held: new Set(), removed: new Set(removed), tombstoned: new Map(), blocked: false, reasons: [], fingerprint: "fp-", gate: { check: () => ({ blocked: false, kind: "NONE" }) } });
const dated = (xml, min = 0) => xml.replace(/date="[^"]*"/, () => { const d = new Date(NOW + min * 60_000 + 2 * 3600_000); return `date="${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}"`; });

function world() {
  const s = generateSynthetic({ products: 60, queue: 0, deferred: 0, newOffers: 0, seed: 41, now: NOW });
  // Колонка присутності (як у TEST після ENG-28): порожньо — товар у постачальника є.
  const mainValues = s.sheets["Основний каталог"].map((r, i) => [...r, i === 0 ? PRESENCE_COLUMN : ""]);
  const book = { [MAIN]: mainValues, "Групи": s.groups, [JOURNAL]: [["Дата / час", "Аркуш", "Offer ID", "Поле", "Було", "Стало", "Статус"]] };
  const w = { s, sheets: new MemorySheets(book), w2: new MemoryStore(), xml: dated(s.supplierXml()) };
  w.readBook = async (names) => { const b = await w.sheets.read(); return names ? Object.fromEntries(names.filter((n) => b[n]).map((n) => [n, b[n]])) : b; };
  return w;
}
const rows = (w) => readSheet(w.sheets.book[MAIN], MAIN).rows;
const headers = (w) => Object.fromEntries(Object.entries(w.sheets.book).map(([k, v]) => [k, (v[0] || []).slice()]));
async function prices(w, min, o = {}) {
  const sheets = WT.guardedSheets(w.sheets, { spreadsheetId: WT.TEST_SHEET_ID, policy: WT.MODE_POLICIES.prices, headers: headers(w) });
  const session = await new WriteGateway({ sheets, read: o.readBook || w.readBook, store: w.w2 }).open({ writer: "sync" });
  const stamp = new Date(NOW + min * 60_000).toISOString();
  try { return await updatePrices({ readBook: o.readBook || w.readBook, xml: o.xml || w.xml, stamp, now: NOW + min * 60_000, config: o.config || cfg(), controls: o.controls || okCc(), session, snapshotStore: w.w2, readColumns: o.narrow ? sparse(w) : null, horoshop: o.horoshop || null }); }
  finally { await session.close(); }
}
/** Вузьке читання, як GoogleSheetsCatalogSource.loadColumns: заголовок повністю, у рядках — лише вибрані колонки. */
const sparse = (w) => async (title, cols) => {
  const v = (await w.sheets.read())[title];
  if (!v) return null;
  const keep = new Set(cols.map((c) => v[0].indexOf(c)).filter((i) => i >= 0));
  return [v[0].slice(), ...v.slice(1).map((r) => v[0].map((_, j) => (keep.has(j) ? r[j] ?? "" : "")))];
};
const nonLive = (r) => Object.fromEntries(Object.entries(r).filter(([k]) => !LIVE_COLUMNS.includes(k)));

test("16.11: «Дроп-ціна» — дроп з Excel для зіставлених, порожньо для решти; у «Журнал» не йде; повтор — без змін; без колонки — не пишеться", async () => {
  const w = world();
  const v = w.sheets.book[MAIN], j = v[0].indexOf("Ціна постачальника");
  for (let i = 0; i < v.length; i++) v[i].splice(j, 0, i === 0 ? "Дроп-ціна" : ""); // колонка перед «Ціна постачальника» (як у TEST)
  const r0 = await prices(w, 0);
  assert.ok(["PRICES_UPDATED", "NO_CHANGES"].includes(r0.state), JSON.stringify(r0).slice(0, 300));
  const R0 = rows(w), a = R0[1], b = R0[2];
  const pa = Number(a["Ціна постачальника"]), dropA = Math.round(pa * 0.9);
  const horoshop = { rows: [{ a: mtText(a["ID постачальника"]), d: "", p: pa, dr: dropA, o: null, av: a["Наявність"] === "+", n: "" }], count: 1, lastModified: new Date(NOW).toUTCString() };
  const j0 = w.sheets.book[JOURNAL].length;
  const r = await prices(w, 5, { horoshop });
  assert.equal(r.state, "PRICES_UPDATED", JSON.stringify(r).slice(0, 300));
  const byId = (x) => rows(w).find((q) => mtText(q["Offer ID"]) === mtText(x["Offer ID"]));
  assert.equal(Number(byId(a)["Дроп-ціна"]), dropA, "зіставлений — дроп з Excel");
  assert.equal(mtText(byId(b)["Дроп-ціна"]), "", "без пари — порожньо");
  assert.equal(r.stats.dropChanged, 1);
  assert.ok(!w.sheets.book[JOURNAL].slice(j0).some((e) => e[3] === "Дроп-ціна"), "у «Журнал» не пишеться");
  assert.equal((await prices(w, 6, { horoshop })).state, "NO_CHANGES", "повтор — без змін");
  // Без колонки в таблиці — дроп не пишеться (порядок «деплой → вставка колонки» безпечний)
  const w2 = world();
  await prices(w2, 0);
  const a2 = rows(w2)[1], p2 = Number(a2["Ціна постачальника"]);
  const r2 = await prices(w2, 5, { horoshop: { rows: [{ a: mtText(a2["ID постачальника"]), d: "", p: p2, dr: Math.round(p2 * 0.9), o: null, av: a2["Наявність"] === "+", n: "" }], count: 1, lastModified: new Date(NOW).toUTCString() } });
  assert.ok(["NO_CHANGES", "PRICES_UPDATED"].includes(r2.state), JSON.stringify(r2).slice(0, 300));
  assert.equal(r2.stats.dropChanged, 0);
});

test("16.11: ціна постачальника змінилась більш ніж удвічі — запис не блокується, лише список у підсумку (bigPriceChanges)", async () => {
  const w = world();
  const r0 = await prices(w, 0);
  assert.ok(["PRICES_UPDATED", "NO_CHANGES"].includes(r0.state), JSON.stringify(r0).slice(0, 300));
  const before = rows(w);
  const sid = mtText(before[1]["ID постачальника"]), oid = mtText(before[1]["Offer ID"]);
  const was = Number(mtText(before[1]["Ціна постачальника"]).replace(",", "."));
  const nu = Math.round(was * 3);
  const xml = perturb.tag(w.xml, sid, "price", String(nu));
  const plan = planPrices({ values: w.sheets.book[MAIN], offers: (await parseSupplierText(xml, { maximumChars: 1e8, identityFields: true })).offers, stamp: "s", pricing: cfg().pricing });
  assert.equal(plan.stats.bigPriceChanges, 1);
  assert.deepEqual(plan.stats.bigPriceList, [{ id: oid, from: was, to: nu }]);
  assert.deepEqual(plan.changed.map((i) => mtText(plan.rows[i]["Offer ID"])), [oid], "рядок записується");
});

// Рішення власника 24.12.2026: «поміняй так щоб ціни і наявність знову підтягувались» — постачальник уточнив 172 назви, і «Ціни» ці товари пропускали.
test("24.12: постачальник уточнив назву (ID і артикул ті самі) — ціна й наявність оновлюються, назва в таблиці лишається; інша назва чи артикул — без змін", async () => {
  const w = world();
  await prices(w, 0);
  const before = rows(w), sid = (i) => mtText(before[i]["ID постачальника"]), oid = (i) => mtText(before[i]["Offer ID"]);
  const cost = (i) => Number(before[i]["Ціна постачальника"]), ua = (i) => mtText(before[i]["Назва постачальника UA"]), ru = (i) => mtText(before[i]["Назва постачальника RU"]);
  const tag = (xml, i, k, v) => perturb.tag(xml, sid(i), k, v);
  assert.ok([1, 2, 3, 4, 5].every((i) => mtText(before[i]["Артикул постачальника"]).trim()), "у синтетиці є артикули");
  let xml = tag(tag(w.xml, 1, "name_ua", ua(1) + " уточнено"), 1, "price", String(cost(1) + 100));           // уточнено лише назву UA
  xml = tag(tag(xml, 2, "name_ua", ua(2) + " нова"), 2, "name", ru(2) + " новая");                             // обидві назви + наявність
  xml = xml.replace(new RegExp(`(<offer\\b[^>]*\\bid="${sid(2)}"[^>]*\\bavailable=")(true|false)`), (_, p, v) => p + (v === "true" ? "false" : "true"));
  xml = tag(tag(xml, 3, "name_ua", "Зовсім інший товар"), 3, "price", String(cost(3) + 50));                   // інша назва
  xml = tag(tag(tag(xml, 4, "name_ua", ua(4) + " уточнено"), 4, "vendorCode", "INSHYI-1"), 4, "price", String(cost(4) + 50)); // інший артикул
  xml = tag(tag(xml, 5, "name_ua", ua(5) + " 2 АКБ"), 5, "price", String(cost(5) + 70));                      // у назві з'явилась комплектація — у список «перевірте картки»
  const r = await prices(w, 5, { xml });
  assert.equal(r.state, "PRICES_UPDATED", JSON.stringify(r).slice(0, 400));
  const after = rows(w), get = (i, k) => after[i][k];
  assert.equal(Number(get(1, "Ціна постачальника")), cost(1) + 100);
  assert.notEqual(get(2, "Наявність"), before[2]["Наявність"]);
  assert.equal(Number(get(3, "Ціна постачальника")), cost(3), "зовсім інша назва — ціна не змінюється");
  assert.equal(Number(get(4, "Ціна постачальника")), cost(4), "інший артикул — ціна не змінюється");
  assert.equal(Number(get(5, "Ціна постачальника")), cost(5) + 70);
  for (const i of [1, 2, 3, 4, 5]) assert.deepEqual(nonLive(after[i]), nonLive(before[i]), "назви й решта полів — без змін");
  assert.equal(get(1, "Стан синхронізації"), "ЗІСТАВЛЕНО");
  assert.deepEqual([r.stats.reworded, r.stats.rewordedIds.slice().sort()], [3, [oid(1), oid(2), oid(5)].sort()]);
  assert.deepEqual([r.stats.rewordedKit, r.stats.rewordedKitCount], [[oid(5)], 1], "лише там, де змінилась комплектація");
  assert.deepEqual(r.stats.skipped.mismatch, { "ЗМІНА_ІДЕНТИЧНОСТІ_АБО_КОМПЛЕКТУ": 1, "КОНФЛІКТ_АРТИКУЛА": 1 });
  assert.equal((await prices(w, 6, { xml })).state, "NO_CHANGES", "повтор — без змін");
  // без артикула «той самий товар» не доведено — як раніше
  const h = w.sheets.book[MAIN][0].map(mtText), noSku = structuredClone(w.sheets.book[MAIN]);
  noSku[2][h.indexOf("Артикул постачальника")] = "";
  const offers = new Map((await parseSupplierText(xml, { maximumChars: 1e8, identityFields: true })).offers);
  offers.set(sid(1), { ...offers.get(sid(1)), sku: "", url: before[1]["URL постачальника"], price: cost(1) + 500 });
  const p = planPrices({ values: noSku, offers, stamp: "s", pricing: cfg().pricing });
  assert.ok(!p.stats.rewordedIds.includes(oid(1)));
  assert.equal(p.stats.skipped.mismatch["ЗМІНА_ІДЕНТИЧНОСТІ_АБО_КОМПЛЕКТУ"], 2);
});

test("24.12: що вважається зміною комплектації (ємність у будь-якому записі, кількість, «з'явилось / зникло»)", () => {
  for (const [a, b] of [["Набір DeWALT DCK2060L2T-SFGR: 2 акб 18В 4А/г", "Набір DeWALT DCK2060L2T-SFGR: 2 акб 18В 2А/г"], ["Акумулятор DCBP518H2 : 18V 5.0 Аh", "Акумулятор DCBP518H2 : 2 шт, 18V 5.0 Аh"],
    ["Зарядний пристрій DeWALT DCB115P2", "Зарядний пристрій DeWALT DCB115P2 + 2 акумулятори 18В 5Аг"], ["Дриль без АКБ та ЗП", "Дриль"], ["Пила 2,5 А·год", "Пила 2 А·год"]]) assert.ok(kitChanged(a, b), a + " → " + b);
  for (const [a, b] of [["АКБ 18В 5 А·год", "АКБ 18В 5.0Аг"], ["Акумулятор 4000 мАг", "Акумулятор 4 А·год"], ["Пила ланцюгова GP-LC 36/35, 2x4,0Ah", "Пила ланцюгова GE-LC 36/35, 2x4,0Ah"], ["Насос 550 Вт", "Насос 750 Вт"]]) assert.ok(!kitChanged(a, b), a + " → " + b);
});

test("24.12: у назві змінилась комплектація — ціна оновлюється, товар у списку «перевірте картки»; підсумок простими словами", async () => {
  const w = world();
  await prices(w, 0);
  const v = w.sheets.book[MAIN], h = v[0].map(mtText), long = "Акумуляторна кутова шліфмашина Тест TT 125 18 В диск 125 мм регулювання обертів кейс";
  const old = [long + " (без АКБ)", long + " (без АКБ та ЗП)"], next = [long + " (2 АКБ 4 Ач)", long + " (2 АКБ 4 Ач та ЗП)"];
  v[2][h.indexOf("Назва постачальника UA")] = old[0]; v[2][h.indexOf("Назва постачальника RU")] = old[1];
  const row = rows(w)[1], id = mtText(row["Offer ID"]), sid = mtText(row["ID постачальника"]);
  const offers = new Map((await parseSupplierText(w.xml, { maximumChars: 1e8, identityFields: true })).offers);
  offers.set(sid, { ...offers.get(sid), nameUa: next[0], nameRu: next[1], price: Number(row["Ціна постачальника"]) + 900 });
  const p = planPrices({ values: v, offers, stamp: "s", pricing: cfg().pricing });
  assert.deepEqual([p.stats.rewordedIds, p.stats.rewordedKit], [[id], [id]]);
  assert.deepEqual(p.changed.map((i) => mtText(p.rows[i]["Offer ID"])), [id]);
  assert.equal(p.rows[1]["Назва постачальника UA"], old[0], "у плані — назва з таблиці");
  const s = ownerSummary("prices", { result: { state: "PRICES_UPDATED", stats: p.stats } });
  assert.match(JSON.stringify(s), /уточнив назву \(артикул той самий\): 1 .*змінилась комплектація у 1 — перевірте картки: /);
  assert.ok(JSON.stringify(s).includes(id));
  // видалений товар із уточненою назвою — не рахується й не змінюється
  const q = planPrices({ values: v, offers, stamp: "s", pricing: cfg().pricing, removed: new Set([id]) });
  assert.deepEqual([q.stats.reworded, q.changed.length, q.stats.skipped.removed], [0, 0, 1]);
});

for (const narrow of [false, true]) test(`«Ціни й наявність»${narrow ? " (вузьке читання колонок)" : ""}: лише змінені рядки й лише 8 колонок LIVE; назви / артикул змінені, відсутні, видалені (CC), «видалений у постачальника» — не чіпаються; «Журнал» — події з ID; повтор — без змін`, async () => {
  const w = world();
  const P = (ww, min, o = {}) => prices(ww, min, { ...o, narrow });
  // Вирівнювання: перший запуск приводить ціни до чинних правил (синтетика може відрізнятись).
  const r0 = await P(w, 0);
  assert.ok(["PRICES_UPDATED", "NO_CHANGES"].includes(r0.state), JSON.stringify(r0).slice(0, 400));
  assert.equal((await P(w, 1)).state, "NO_CHANGES");

  const before = rows(w);
  const sid = (i) => mtText(before[i]["ID постачальника"]);
  const oid = (i) => mtText(before[i]["Offer ID"]);
  const parsedPrice = (i) => Number(before[i]["Ціна постачальника"]);
  let xml = perturb.tag(w.xml, sid(1), "price", String(parsedPrice(1) + 100));                 // A: ціна
  xml = xml.replace(new RegExp(`(<offer\\b[^>]*\\bid="${sid(2)}"[^>]*\\bavailable=")(true|false)`), (_, p, v) => p + (v === "true" ? "false" : "true")); // B: наявність
  xml = perturb.tag(xml, sid(3), "name_ua", "Зовсім інша назва " + sid(3));                     // C: змінились дані постачальника
  xml = perturb.tag(xml, sid(3), "price", String(parsedPrice(3) + 50));
  xml = perturb.drop(xml, [sid(4)]);                                                            // D: немає у фіді
  xml = perturb.tag(xml, sid(5), "price", String(parsedPrice(5) + 70));                         // E: видалено (CC)
  xml = perturb.tag(xml, sid(6), "price", String(parsedPrice(6) + 90));                         // F: «видалений у постачальника»
  const h = w.sheets.book[MAIN][0].map(mtText);
  w.sheets.book[MAIN][7][h.indexOf(PRESENCE_COLUMN)] = "ВИДАЛЕНИЙ_У_ПОСТАЧАЛЬНИКА";
  before[6][PRESENCE_COLUMN] = "ВИДАЛЕНИЙ_У_ПОСТАЧАЛЬНИКА";

  const plan = planPrices({ values: w.sheets.book[MAIN], offers: (await parseSupplierText(xml, { maximumChars: 1e8, identityFields: true })).offers, stamp: "s", pricing: cfg().pricing, removed: new Set([oid(5)]) });
  assert.deepEqual(plan.changed.map((i) => oid(i)).sort(), [oid(1), oid(2)].sort());
  assert.equal(plan.stats.skipped.removed, 1); assert.equal(plan.stats.skipped.missing, 1);
  assert.equal(Object.values(plan.stats.skipped.mismatch).reduce((a, b) => a + b, 0), 1);
  assert.equal(plan.stats.skipped.gone, 1);

  const r = await P(w, 10, { xml: dated(xml, 10), controls: okCc([oid(5)]) });
  assert.equal(r.state, "PRICES_UPDATED", JSON.stringify(r).slice(0, 500));
  assert.equal(r.stats.written, 2); assert.equal(r.stats.supplierPriceChanged, 1); assert.equal(r.stats.availabilityChanged, 1);
  const after = rows(w);
  for (let i = 0; i < before.length; i++) {
    assert.deepEqual(nonLive(after[i]), nonLive(before[i]), "інші колонки без змін: " + oid(i));
    if (![1, 2].includes(i)) assert.deepEqual(LIVE_COLUMNS.map((k) => mtText(after[i][k])), LIVE_COLUMNS.map((k) => mtText(before[i][k])), "рядок не змінено: " + oid(i));
  }
  assert.equal(Number(after[1]["Ціна постачальника"]), parsedPrice(1) + 100);
  assert.notEqual(mtText(after[1]["Оновлено"]), mtText(before[1]["Оновлено"]));
  assert.notEqual(mtText(after[2]["Наявність"]), mtText(before[2]["Наявність"]));
  // «Журнал»: лише зміни F:K записаних рядків, з «ID події»; план запуску закрито.
  const jh = w.sheets.book[JOURNAL][0].map(mtText);
  assert.ok(jh.includes("ID події"));
  const run10 = "prices:" + new Date(NOW + 10 * 60_000).toISOString();
  const ev = w.sheets.book[JOURNAL].slice(1).filter((e) => String(e[jh.indexOf("ID події")] || "").startsWith(run10));
  assert.ok(ev.length >= 2);
  assert.deepEqual([...new Set(ev.map((e) => mtText(e[2])))].sort(), [oid(1), oid(2)].sort());
  assert.equal((await w.w2.getJsonVersioned(RUN_PLAN_KEY)).value.status, "DONE");
  // Повтор тим самим фідом — нічого.
  assert.equal((await P(w, 11, { xml: dated(xml, 11), controls: okCc([oid(5)]) })).state, "NO_CHANGES");
  assert.equal(r.stats.skipped.gone, 1);
});

test("«Ціни й наявність»: масова зміна наявності → нічого не записано; Catalog Controls недоступний → BLOCKED; правка людини між читанням і записом → цей рядок не пишеться", async () => {
  const w = world();
  await prices(w, 0);
  const snap = JSON.stringify(w.sheets.book);
  // Масова зміна: робочий поріг — більший із 50 товарів і 2 % каталогу; у синтетиці (60 товарів) — поріг 5 для перевірки механізму.
  const allOff = w.xml.replace(/(<offer\b[^>]*\bavailable=")true"/g, '$1false"');
  const m = await prices(w, 5, { xml: dated(allOff, 5), config: cfg((c) => { c.policy.anomaly = { maxNewlyMissing: 5, maxNewlyMissingRatio: 0.02 }; }) });
  assert.equal(m.state, "ABORTED"); assert.match(m.reason, /МАСОВА|наявності/);
  assert.equal(JSON.stringify(w.sheets.book), snap, "нічого не записано");
  const b = await prices(w, 6, { controls: Object.freeze({ ...okCc(), blocked: true, reasons: ["тест"] }) });
  assert.equal(b.state, "BLOCKED");
  assert.equal(JSON.stringify(w.sheets.book), snap);

  // Правка людини: після планування, до запису — інша «Ціна» в рядку A.
  const before = rows(w);
  const sid = (i) => mtText(before[i]["ID постачальника"]);
  let xml = perturb.tag(w.xml, sid(1), "price", String(Number(before[1]["Ціна постачальника"]) + 100));
  xml = perturb.tag(xml, sid(2), "price", String(Number(before[2]["Ціна постачальника"]) + 100));
  let mainReads = 0;
  const readBook = async (names) => {
    if (names?.includes(MAIN) && ++mainReads === 2) { const h = w.sheets.book[MAIN][0].map(mtText); w.sheets.book[MAIN][2][h.indexOf("Ціна постачальника")] = 12345; }
    return w.readBook(names);
  };
  const r = await prices(w, 10, { xml: dated(xml, 10), readBook });
  assert.equal(r.state, "PARTIAL", JSON.stringify(r).slice(0, 400));
  assert.deepEqual(r.notWritten.map((x) => x.offerId), [mtText(before[1]["Offer ID"])]);
  assert.equal(Number(rows(w)[1]["Ціна постачальника"]), 12345, "правку людини не перезаписано");
  assert.equal(Number(rows(w)[2]["Ціна постачальника"]), Number(before[2]["Ціна постачальника"]) + 100);
});

// Рішення власника 30.12.2026: «якщо там зараз кожен день буде по 100-200 нових товарів прибери поки це правило».
test("«Ціни й наявність»: масове надходження не зупиняє оновлення, масове зникнення — зупиняє; stopOnArrivals: true — старе правило", async () => {
  assert.equal(baseConfig.policy.anomaly.stopOnArrivals, false, "робоче налаштування");
  const w = world(), allOff = w.xml.replace(/(<offer\b[^>]*\bavailable=")true"/g, '$1false"');
  const limit = (n, extra = {}) => cfg((c) => { c.policy.anomaly = { ...c.policy.anomaly, maxNewlyMissing: n, ...extra }; });
  const inStock = () => rows(w).filter((r) => r["Наявність"] === "+").length;
  await prices(w, 0, { xml: allOff, config: limit(1e6) }); // усе «немає»
  assert.equal(inStock(), 0);
  const empty = JSON.stringify(w.sheets.book);

  const old = await prices(w, 5, { xml: dated(w.xml, 5), config: limit(5, { stopOnArrivals: true }) });
  assert.equal(old.state, "ABORTED");
  assert.match(old.reason, /«в наявності» стало б \d+ товарів \(поріг 5\)/);
  assert.equal(JSON.stringify(w.sheets.book), empty, "нічого не записано");

  const now = await prices(w, 10, { xml: dated(w.xml, 10), config: limit(5) });
  assert.equal(now.state, "PRICES_UPDATED", JSON.stringify(now).slice(0, 300));
  assert.ok(now.stats.becameAvailable > 5);
  assert.equal(inStock(), now.stats.becameAvailable);
  const full = JSON.stringify(w.sheets.book);

  const gone = await prices(w, 15, { xml: dated(allOff, 15), config: limit(5) });
  assert.equal(gone.state, "ABORTED");
  assert.match(gone.reason, /«немає в наявності» стало б \d+ товарів \(поріг 5\)/);
  assert.equal(gone.block.affected, String(now.stats.becameAvailable));
  assert.equal(JSON.stringify(w.sheets.book), full, "нічого не записано");
});

test("«Ціни й наявність» (вузьке читання колонок): правка людини між читанням і записом → цей рядок не пишеться; «Журнал» дописано лише для записаного", async () => {
  const w = world();
  await prices(w, 0, { narrow: true });
  const before = rows(w);
  const sid = (i) => mtText(before[i]["ID постачальника"]);
  let xml = perturb.tag(w.xml, sid(1), "price", String(Number(before[1]["Ціна постачальника"]) + 100));
  xml = perturb.tag(xml, sid(2), "price", String(Number(before[2]["Ціна постачальника"]) + 100));
  const base = sparse(w);
  let mainReads = 0;
  const readColumns = async (title, cols) => {
    if (title === MAIN && ++mainReads === 2) { const h = w.sheets.book[MAIN][0].map(mtText); w.sheets.book[MAIN][2][h.indexOf("Ціна постачальника")] = 12345; }
    return base(title, cols);
  };
  const sheets = WT.guardedSheets(w.sheets, { spreadsheetId: WT.TEST_SHEET_ID, policy: WT.MODE_POLICIES.prices, headers: headers(w) });
  const session = await new WriteGateway({ sheets, read: w.readBook, store: w.w2 }).open({ writer: "sync" });
  const stamp = new Date(NOW + 10 * 60_000).toISOString();
  let r;
  try { r = await updatePrices({ readBook: w.readBook, xml: dated(xml, 10), stamp, now: NOW + 10 * 60_000, config: cfg(), controls: okCc(), session, snapshotStore: w.w2, readColumns }); }
  finally { await session.close(); }
  assert.equal(r.state, "PARTIAL", JSON.stringify(r).slice(0, 400));
  assert.equal(Number(rows(w)[1]["Ціна постачальника"]), 12345, "правку людини не перезаписано");
  assert.equal(Number(rows(w)[2]["Ціна постачальника"]), Number(before[2]["Ціна постачальника"]) + 100);
  const jh = w.sheets.book[JOURNAL][0].map(mtText);
  const ev = w.sheets.book[JOURNAL].slice(1).filter((e) => String(e[jh.indexOf("ID події")] || "").startsWith("prices:" + stamp));
  assert.deepEqual([...new Set(ev.map((e) => mtText(e[2])))], [mtText(before[2]["Offer ID"])]);
});
