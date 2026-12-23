/** Рішення власника 23.12.2026 («оновлюй товари»): поріг «масового зникнення» рахує лише НОВІ зникнення. Товари, які попередній запуск уже
 *  позначив «ВИДАЛЕНИЙ_У_ПОСТАЧАЛЬНИКА» і яких немає в продажу, накопичувались (116 штук) і щоразу зупиняли «Оновити товари».
 *  Сам поріг (менший із «50» і «2 %») не змінено. Справжній updateProducts на синтетичному каталозі, мережі немає. */
import test from "node:test";
import assert from "node:assert/strict";
import { generateSynthetic } from "../src/synth/generator.mjs";
import { readSheet } from "../src/core/sync-plan.mjs";
import { mtText } from "../src/core/text.mjs";
import { SHEET, extractFullOffers } from "../src/core/sheet-sync.mjs";
import { mergeNew92, syncSheet } from "../src/pipeline/sheet-sync-run.mjs";
import { MemorySheets } from "../src/pipeline/sheets-writer.mjs";
import { MemoryStore } from "../src/pipeline/safe-write/store.mjs";
import { parseSupplierText } from "../src/core/supplier-feed.mjs";
import { perturb } from "../src/verify/supplier-shadow.mjs";
import { PRESENCE, PRESENCE_COLUMN } from "../src/core/supplier-presence.mjs";
import { updateProducts } from "../src/pipeline/update-products.mjs";
import { EMPTY_CATALOG } from "./helpers/intake.mjs";
import baseConfig from "../config/default.json" with { type: "json" };

const NOW = Date.parse("2026-12-23T10:00:00Z");
const at = (min) => new Date(NOW + min * 60_000).toISOString();
const LIMIT = 5;
const cfg = () => {
  const c = structuredClone(baseConfig);
  c.ownerPriority = { enabled: true };
  c.supplier.minimumOffers = 10;
  c.policy.anomaly = { ...c.policy.anomaly, maxNewlyMissing: LIMIT, maxNewlyMissingRatio: 1 };
  c.presence = { limits: { maxGoneAbsolute: LIMIT, maxGoneRatio: 1 } };
  return c;
};
const okCc = () => Object.freeze({ held: new Set(), removed: new Set(), tombstoned: new Map(), blocked: false, reasons: [], fingerprint: "fp-", gate: { check: () => ({ blocked: false, kind: "NONE" }) } });
const full = (xml) => xml.replace(/<\/offer>/g, "<description>Опис постачальника</description></offer>");
/** Кожен запуск — новий фід: дата за Києвом (узимку UTC+2). */
const dated = (xml, min) => xml.replace(/date="[^"]*"/, () => { const d = new Date(NOW + min * 60_000 + 2 * 3600_000); return `date="${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}"`; });

async function world() {
  const s = generateSynthetic({ products: 60, queue: 4, deferred: 2, newOffers: 0, seed: 13, now: NOW });
  const book = { [SHEET.main]: s.sheets["Основний каталог"], [SHEET.queue]: s.sheets["Нові товари"], [SHEET.deferred]: s.sheets["Відкладені товари"],
    [SHEET.frozen]: [["Offer ID"]], [SHEET.groups]: s.groups, [SHEET.journal]: [["Дата / час", "Аркуш", "Offer ID", "Поле", "Було", "Стало", "Статус"]] };
  const sheets = new MemorySheets(book);
  const w = { sheets, readBook: async () => sheets.read(), xml: full(s.supplierXml()), store: new MemoryStore() };
  await mergeNew92({ sheets, readBook: w.readBook, stamp: at(0) });
  return w;
}
const main = (w) => readSheet(w.sheets.book[SHEET.main], SHEET.main).rows;
const sids = (w) => main(w).map((r) => mtText(r["ID постачальника"]));
const bySid = (w, sid) => main(w).find((r) => mtText(r["ID постачальника"]) === sid);
const update = (w, gone, min, config = cfg()) => updateProducts({
  sheets: w.sheets, readBook: w.readBook, xml: dated(perturb.drop(w.xml, gone), min), source: "https://market-tools.com.ua/feed.xml",
  fetchedAt: at(min), stamp: at(min), now: NOW + min * 60_000, config, catalog: EMPTY_CATALOG, controls: okCc(), snapshotStore: w.store,
});

test("прийняті зникнення не накопичуються: рахуються лише нові, поріг для нових — той самий", async () => {
  const w = await world(), S = sids(w), A = S.slice(0, LIMIT - 1), B = S.slice(LIMIT - 1, 2 * (LIMIT - 1));
  const r1 = await update(w, [], 1);
  assert.equal(r1.state, "SYNCED", JSON.stringify(r1).slice(0, 400));
  const r2 = await update(w, A, 2);
  assert.equal(r2.state, "SYNCED", JSON.stringify(r2).slice(0, 400));
  for (const sid of A) {
    assert.equal(mtText(bySid(w, sid)[PRESENCE_COLUMN]), PRESENCE.GONE);
    assert.equal(mtText(bySid(w, sid)["Наявність"]), "-");
  }
  // Другий запуск: ті самі A ще відсутні + B нових. Разом 8 ≥ 5 — раніше «МАСОВЕ ЗНИКНЕННЯ» назавжди; нових 4 < 5 — оновлення йде.
  const r3 = await update(w, [...A, ...B], 3);
  assert.equal(r3.state, "SYNCED", JSON.stringify(r3).slice(0, 400));
  for (const sid of B) assert.equal(mtText(bySid(w, sid)[PRESENCE_COLUMN]), PRESENCE.GONE);
  // Третій: нових рівно поріг → нічого не записано, у повідомленні — лише нові.
  const before = structuredClone(w.sheets.book[SHEET.main]), C = S.slice(20, 20 + LIMIT);
  const r4 = await update(w, [...A, ...B, ...C], 4);
  assert.equal(r4.state, "ABORTED", JSON.stringify(r4).slice(0, 400));
  assert.match(r4.reason, new RegExp(`зникло ${LIMIT} товарів основного каталогу \\(поріг ${LIMIT}\\)`));
  assert.deepEqual(w.sheets.book[SHEET.main], before, "масове нове зникнення — жодного запису товарів");
});

test("позначений «видаленим», але знову в продажу («+»), — рахується як зниклий", async () => {
  const w = await world(), S = sids(w), A = S.slice(0, LIMIT - 1);
  assert.equal((await update(w, [], 1)).state, "SYNCED");
  assert.equal((await update(w, A, 2)).state, "SYNCED");
  const h = w.sheets.book[SHEET.main][0].map(mtText);
  const rowNo = (sid) => w.sheets.book[SHEET.main].findIndex((r, i) => i > 0 && mtText(r[h.indexOf("ID постачальника")]) === sid) + 1;
  // Один із прийнятих хтось повернув у продаж: це вже не «прийняте зникнення». Разом із 4 новими — 5, тобто поріг.
  w.sheets.humanSet(SHEET.main, rowNo(A[0]), "Наявність", "+");
  const r = await update(w, [...A, ...S.slice(20, 20 + LIMIT - 1)], 3);
  assert.equal(r.state, "ABORTED", JSON.stringify(r).slice(0, 400));
  assert.match(r.reason, new RegExp(`зникло ${LIMIT} товарів`));
});

test("без позначки (клітинку очищено) — рахуються всі зниклі, як раніше; звичайна синхронізація — те саме правило", async () => {
  const w = await world(), S = sids(w), A = S.slice(0, LIMIT - 1);
  assert.equal((await update(w, [], 1)).state, "SYNCED");
  assert.equal((await update(w, A, 2)).state, "SYNCED");
  const h = w.sheets.book[SHEET.main][0].map(mtText);
  const rowNo = (sid) => w.sheets.book[SHEET.main].findIndex((r, i) => i > 0 && mtText(r[h.indexOf("ID постачальника")]) === sid) + 1;
  const xml = dated(perturb.drop(w.xml, [...A, S[30]]), 3);
  const sync = async () => syncSheet({
    sheets: w.sheets, readBook: w.readBook, parsed: await parseSupplierText(xml, { maximumChars: 400_000_000, identityFields: true }),
    fetchFull: async (ids) => extractFullOffers(xml, ids), stamp: at(3), config: cfg(), now: NOW + 180_000, catalog: EMPTY_CATALOG, controls: okCc(),
  });
  for (const sid of A) w.sheets.humanSet(SHEET.main, rowNo(sid), PRESENCE_COLUMN, "");
  const r = await sync();
  assert.equal(r.state, "ABORTED", JSON.stringify(r).slice(0, 400));
  assert.match(r.reason, new RegExp(`зникло ${LIMIT} товарів`));
  // Обидві позначки попереднього запуску — «видалений» і «відсутній у знімку» — означають уже відоме зникнення.
  A.forEach((sid, i) => w.sheets.humanSet(SHEET.main, rowNo(sid), PRESENCE_COLUMN, i ? PRESENCE.GONE : PRESENCE.ABSENT_IN_SNAPSHOT));
  const ok = await sync();
  assert.equal(ok.state, "SYNCED", JSON.stringify(ok).slice(0, 400));
  assert.deepEqual([ok.stats.main.missingInFeed, ok.stats.main.missingKnown], [LIMIT, LIMIT - 1]);
});
