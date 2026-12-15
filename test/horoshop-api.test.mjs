/** 15.12.2026 (власник «роби», «магазин має працювати»): Хорошоп API замість «Excel (розширений)» — той самий компактний список,
 *  розклад у київському часі, збій API → Excel. Синтетика, мережі немає; формат відповіді — як у реальному вивантаженні 15.12. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compactFromApi, dropLevelId, nextHoroshopSlot, kyivMinuteOfDay, fetchHoroshopCatalog, HOROSHOP_SLOTS, HOROSHOP_API } from "../src/core/horoshop-api.mjs";
import { compactFromExcel, matchHoroshop, HOROSHOP_DATA_KEY, HOROSHOP_META_KEY } from "../src/core/horoshop.mjs";
import { refreshHoroshop, refreshHoroshopApi, loadHoroshopCompact } from "../src/pipeline/horoshop-source.mjs";
import { MemoryStore } from "../src/pipeline/safe-write/store.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const XLSX = fs.readFileSync(path.join(here, "fixtures", "horoshop-mini.xlsx"));
const SECRET = "секретний-пароль-123";
const prod = (a, { price = 1000, old = 1250, drop = 800, av = "В наявності", disp = "", title = "Товар " + a } = {}) => ({
  parent_article: a, article: a, article_for_display: disp, price, price_old: old, title: { ru: title + " ru", ua: title },
  presence: { id: av === "В наявності" ? 1 : 2, value: { ua: av, ru: av === "В наявності" ? "В наличии" : "Нет в наличии" } },
  brand: { id: 13, value: { ua: "Werk", ru: "Werk" } }, price_levels: drop == null ? [] : [{ level_id: 3, price: drop }],
});

test("15.12: compactFromApi — формат compactFromExcel (a, d, p, dr, o, av, n, b); дроп — тип «Дроп ціна»; без артикула — пропуск", () => {
  const c = compactFromApi([prod("WE2129", { price: 19, old: 15.6, drop: 16, av: "Немає в наявності" }), prod("4431160, 4512112", { disp: "4431160" }), { article: "", price: 5 }], 3);
  assert.equal(c.count, 2);
  assert.deepEqual(c.rows[0], { a: "WE2129", d: "", p: 19, dr: 16, o: 15.6, av: false, n: "Товар WE2129", b: "Werk" });
  assert.deepEqual(c.rows[1], { a: "4431160, 4512112", d: "4431160", p: 1000, dr: 800, o: 1250, av: true, n: "Товар 4431160, 4512112", b: "Werk" });
  assert.equal(compactFromApi([prod("X", { drop: null })]).rows[0].dr, null, "немає дроп-ціни — null, як порожня клітинка Excel");
  assert.equal(compactFromApi([{ article: "Y", presence: { value: { ua: "Очікується" } } }]).rows[0].av, null, "інший статус — null");
  // ключі ті самі, що в Excel, — зіставлення (matchHoroshop) приймає список без змін
  const ex = compactFromExcel({ rows: [["A1", "", "10", "8", "", "В наявності", "", "Назва", "Бренд"]], missing: [] }).rows[0];
  assert.deepEqual(Object.keys(c.rows[0]).sort(), Object.keys(ex).sort());
  const m = matchHoroshop(new Map([["WE2129", { sku: "WE2129" }]]), c.rows, {});
  assert.equal((m.map || m).get("WE2129"), 0);
});

test("15.12: тип ціни «Дроп ціна» — за назвою; немає — 3 (як у постачальника 15.12)", () => {
  assert.equal(dropLevelId([{ id: 1, title: "Скрыть цены" }, { id: 2, title: "Розничная цена" }, { id: 7, title: "Дроп ціна" }]), 7);
  assert.equal(dropLevelId([]), HOROSHOP_API.dropLevelIdFallback);
  assert.equal(dropLevelId(undefined), 3);
});

test("15.12: розклад — 7:30; кожні 30 хв 8–11 і 19–23; 13, 15, 17; вночі нічого (київський час, зима UTC+2)", () => {
  const at = (iso) => Date.parse(iso);
  const k = (ts) => { const m = kyivMinuteOfDay(ts); return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); };
  assert.equal(k(at("2026-12-16T05:00:00Z")), "07:00");
  assert.equal(nextHoroshopSlot(at("2026-12-16T05:00:00Z")), at("2026-12-16T05:30:00Z"), "07:00 → 07:30");
  assert.equal(nextHoroshopSlot(at("2026-12-16T05:30:00Z")), at("2026-12-16T06:00:00Z"), "рівно 07:30 → 08:00 (строго після)");
  assert.equal(nextHoroshopSlot(at("2026-12-16T06:10:00Z")), at("2026-12-16T06:30:00Z"), "08:10 → 08:30");
  assert.equal(nextHoroshopSlot(at("2026-12-16T09:00:00Z")), at("2026-12-16T11:00:00Z"), "11:00 → 13:00");
  assert.equal(nextHoroshopSlot(at("2026-12-16T10:47:30Z")), at("2026-12-16T11:00:00Z"), "12:47:30 → 13:00 рівно");
  assert.equal(nextHoroshopSlot(at("2026-12-16T15:00:00Z")), at("2026-12-16T17:00:00Z"), "17:00 → 19:00");
  assert.equal(nextHoroshopSlot(at("2026-12-16T20:40:00Z")), at("2026-12-16T21:00:00Z"), "22:40 → 23:00");
  assert.equal(nextHoroshopSlot(at("2026-12-16T21:00:00Z")), at("2026-12-17T05:30:00Z"), "23:00 → завтра 07:30");
  assert.equal(nextHoroshopSlot(at("2026-12-16T23:59:00Z")), at("2026-12-17T05:30:00Z"), "01:59 → 07:30");
  assert.equal(HOROSHOP_SLOTS.length, 20, "20 перевірок на добу");
  assert.deepEqual([...HOROSHOP_SLOTS].sort((a, b) => a - b), [...HOROSHOP_SLOTS], "по зростанню");
});

/** Мок Хорошопу: auth (логін / пароль), price-levels/export, catalog/export сторінками по 500. */
function fakeHoroshop({ total = 503, authOk = true, exportFail = false } = {}) {
  const calls = [];
  const all = Array.from({ length: total }, (_, i) => prod("A" + i));
  const fetchImpl = async (url, init) => {
    const fn = String(url).replace(/^https:\/\/shop\.example\/api\//, "").replace(/\/$/, "");
    const body = JSON.parse(init.body);
    calls.push({ url: String(url), fn, body });
    const json = (o) => new Response(JSON.stringify(o), { status: 200 });
    if (fn === "auth") return authOk && body.login === "test-login" && body.password === SECRET ? json({ status: "OK", response: { token: "T" + calls.length } }) : json({ status: "ERROR", response: { message: "User with such username/password not found" } });
    if (!String(body.token || "").startsWith("T")) return json({ status: "ERROR", response: { message: "bad token" } });
    if (fn === "price-levels/export") return json({ status: "OK", response: { price_levels: [{ id: 1, title: "Скрыть цены" }, { id: 3, title: "Дроп ціна" }] } });
    if (fn === "catalog/export") return exportFail ? new Response("oops", { status: 502 }) : json({ status: "OK", response: { products: all.slice(body.offset, body.offset + body.limit) } });
    return json({ status: "ERROR" });
  };
  return { fetchImpl, calls };
}

test("15.12: fetchHoroshopCatalog — вхід, тип дроп-ціни, сторінки по 500; токен оновлюється за 8 хв; помилки без пароля", async () => {
  const h = fakeHoroshop();
  const r = await fetchHoroshopCatalog({ domain: "https://shop.example/", login: "test-login", password: SECRET, fetchImpl: h.fetchImpl });
  assert.equal(r.ok, true); assert.equal(r.products.length, 503); assert.equal(r.dropLevelId, 3);
  const ex = h.calls.filter((c) => c.fn === "catalog/export");
  assert.deepEqual(ex.map((c) => c.body.offset), [0, 500]);
  assert.ok(ex.every((c) => c.body.limit === 500 && c.body.includedParams.includes("price_levels")));
  assert.ok(h.calls.every((c) => c.url.startsWith("https://shop.example/api/")), "лише https і лише домен постачальника");
  // токен старший за 8 хв — повторний вхід перед наступною сторінкою
  let t = 0; const h2 = fakeHoroshop({ total: 1200 });
  const r2 = await fetchHoroshopCatalog({ domain: "shop.example", login: "test-login", password: SECRET, fetchImpl: h2.fetchImpl, clock: () => (t += 300_000) });
  assert.equal(r2.ok, true); assert.equal(r2.products.length, 1200);
  assert.ok(h2.calls.filter((c) => c.fn === "auth").length >= 2);
  // невірний пароль / збій вивантаження / не задано — ok:false, і пароль у тексті не з'являється
  const bad = await fetchHoroshopCatalog({ domain: "shop.example", login: "test-login", password: SECRET + "x", fetchImpl: h.fetchImpl });
  assert.equal(bad.ok, false); assert.match(bad.reason, /вхід/); assert.ok(!bad.reason.includes(SECRET));
  const fail = await fetchHoroshopCatalog({ domain: "shop.example", login: "test-login", password: SECRET, fetchImpl: fakeHoroshop({ exportFail: true }).fetchImpl });
  assert.equal(fail.ok, false); assert.match(fail.reason, /сторінка 1/); assert.ok(!fail.reason.includes(SECRET));
  assert.equal((await fetchHoroshopCatalog({ domain: "", login: "a", password: "b", fetchImpl: h.fetchImpl })).ok, false);
});

test("15.12: refreshHoroshop — API → сховище (джерело api, дата = час вивантаження); збій API → Excel як раніше; неповна відповідь не чіпає список", async () => {
  const store = new MemoryStore();
  const now = Date.parse("2026-12-16T06:00:00Z");
  const api = { domain: "shop.example", login: "test-login", password: SECRET };
  const r = await refreshHoroshop({ api, url: "u", store, fetchImpl: fakeHoroshop({ total: 4100 }).fetchImpl, now });
  assert.equal(r.state, "REFRESHED"); assert.equal(r.source, "api"); assert.equal(r.count, 4100);
  const data = (await store.getJsonVersioned(HOROSHOP_DATA_KEY)).value, meta = (await store.getJsonVersioned(HOROSHOP_META_KEY)).value;
  assert.equal(data.source, "api"); assert.equal(data.lastModified, new Date(now).toISOString()); assert.equal(meta.count, 4100);
  const L = await loadHoroshopCompact(store);
  assert.equal(L.count, 4100, "«Ціни» читають список з API так само, як з Excel"); assert.equal(L.rows[0].dr, 800);
  // збій API (невірний пароль) → Excel; apiError без пароля
  const v0 = (await store.getJsonVersioned(HOROSHOP_DATA_KEY)).version;
  const bad = { ...api, password: SECRET + "x" };
  const fetchMix = async (url, init) => (String(url).startsWith("https://shop.example/") ? fakeHoroshop().fetchImpl(url, init) : new Response(XLSX, { headers: { "last-modified": "Tue, 15 Dec 2026 10:00:00 GMT" } }));
  const f = await refreshHoroshop({ api: bad, url: "https://excel.example/x.xlsx", store, fetchImpl: fetchMix, now, minRows: 3 });
  assert.equal(f.state, "REFRESHED"); assert.ok(!f.source, "дані з Excel"); assert.match(f.apiError, /вхід/); assert.ok(!JSON.stringify(f).includes(SECRET));
  assert.notEqual((await store.getJsonVersioned(HOROSHOP_DATA_KEY)).version, v0);
  // без облікових даних — одразу Excel (без запитів до API)
  const h = fakeHoroshop();
  const e = await refreshHoroshop({ api: { domain: "shop.example", login: "", password: "" }, url: "", store, fetchImpl: h.fetchImpl });
  assert.equal(e.state, "SKIPPED"); assert.equal(h.calls.length, 0); assert.ok(!e.apiError);
  // неповна відповідь API (менше мінімуму) — список не змінено
  const v1 = (await store.getJsonVersioned(HOROSHOP_DATA_KEY)).version;
  const small = await refreshHoroshopApi({ ...api, store, fetchImpl: fakeHoroshop({ total: 10 }).fetchImpl, now });
  assert.equal(small.state, "ERROR"); assert.match(small.reason, /неповна/);
  assert.equal((await store.getJsonVersioned(HOROSHOP_DATA_KEY)).version, v1);
});
