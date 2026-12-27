/** 15.12.2026 (власник «роби»): Хорошоп API — «Оновити з Хорошопу» за розкладом (київський час) замість перевірки дати Excel (HEAD).
 *  Вмикається HOROSHOP_API = "1"; без неї — як раніше (тест у ops-stale.test.mjs). Мережі немає. */
import test from "node:test";
import assert from "node:assert/strict";
import { OpsCore, HOROSHOP_CHECK_KEY, HOROSHOP_RETRY_MINUTES, HOROSHOP_API_BY } from "../workers/ops/src/ops-core.mjs";
import { nextHoroshopSlot } from "../src/core/horoshop-api.mjs";

let DatabaseSync = null;
try { ({ DatabaseSync } = await import("node:sqlite")); } catch { /* старий Node — тести пропускаються */ }
const skip = DatabaseSync ? false : "немає node:sqlite";
const M = 60_000;

function fakeStorage() {
  const db = new DatabaseSync(":memory:");
  let alarm = null, depth = 0;
  return {
    sql: { exec: (q, ...a) => { const st = db.prepare(q); const rows = /^\s*(SELECT|PRAGMA)/i.test(q) ? st.all(...a) : (st.run(...a), []); return { toArray: () => rows, [Symbol.iterator]: () => rows[Symbol.iterator]() }; } },
    transactionSync: (fn) => {
      const sp = "s" + depth++;
      db.exec("SAVEPOINT " + sp);
      try { const r = fn(); db.exec("RELEASE " + sp); return r; } catch (e) { db.exec("ROLLBACK TO " + sp); db.exec("RELEASE " + sp); throw e; } finally { depth--; }
    },
    getAlarm: async () => alarm, setAlarm: async (t) => { alarm = t; }, deleteAlarm: async () => { alarm = null; },
  };
}
const ENV = {
  BUTTON_KEY: "b".repeat(32), RUNNER_KEY: "r".repeat(32), ADMIN_KEY: "a".repeat(32), GITHUB_TOKEN: "t".repeat(40), GITHUB_REPO: "TSOstap/maisternia-prom-infra", GITHUB_WORKFLOW: "ops.yml", GITHUB_REF: "main",
  PRICES_RUNNER: "github", PROM_API_TOKEN: "p".repeat(40), PROM_FEED_URL: "https://mm-ops.example.workers.dev/yml/" + "k".repeat(40) + ".xml",
};

test("15.12: API-режим — запуск «Оновити з Хорошопу» за розкладом без запиту до Excel; наступний — за слотом; зайнято — повтор за 3 хв", { skip }, async () => {
  const c = { t: Date.parse("2026-12-16T05:00:00Z") }; // 07:00 за Києвом
  const dispatched = [];
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith("https://api.github.com/")) { dispatched.push(JSON.parse(init.body).inputs.op); return new Response(null, { status: 204 }); }
    throw new Error("неочікувана адреса (Excel не перевіряється): " + u);
  };
  const core = new OpsCore(fakeStorage(), { ...ENV, HOROSHOP_API: "1", HOROSHOP_EXCEL_URL: "https://tools-store.example/excel.xlsx" }, { now: () => c.t, fetchImpl });
  await core.alarm();
  assert.deepEqual(dispatched, ["horoshop"]);
  let hc = core.metaGet(HOROSHOP_CHECK_KEY);
  assert.equal(hc.nextAt, Date.parse("2026-12-16T05:30:00Z"), "наступний — 07:30");
  assert.equal(hc.last.state, "STARTED"); assert.equal(core.recentRuns(1)[0].by, HOROSHOP_API_BY);
  // перший запуск завершився; до слоту — нічого
  await core.runFinish({ runId: core.recentRuns(1)[0].id, ok: true, state: "PRICES_UPDATED", summary: "" });
  core.metaDel("feed-job");
  c.t = Date.parse("2026-12-16T05:20:00Z"); await core.alarm();
  assert.deepEqual(dispatched, ["horoshop"]);
  // о 07:29 власник запустив «Оновити товари»; слот 07:30 — зайнято: повтор за 3 хв, без нового запуску
  c.t = Date.parse("2026-12-16T05:29:00Z");
  assert.equal((await core.button({ op: "update" })).state, "STARTED");
  c.t = Date.parse("2026-12-16T05:30:00Z"); await core.alarm();
  assert.deepEqual(dispatched, ["horoshop", "update"]);
  assert.equal(core.metaGet(HOROSHOP_CHECK_KEY).nextAt, c.t + HOROSHOP_RETRY_MINUTES * M);
  // «Оновити товари» завершилась — через 3 хв новий запуск «Оновити з Хорошопу», далі — 08:00
  await core.runFinish({ runId: core.recentRuns(1)[0].id, ok: true, state: "SYNCED", summary: "" });
  core.metaDel("feed-job");
  c.t += HOROSHOP_RETRY_MINUTES * M; await core.alarm();
  assert.deepEqual(dispatched, ["horoshop", "update", "horoshop"]);
  assert.equal(core.metaGet(HOROSHOP_CHECK_KEY).nextAt, nextHoroshopSlot(c.t));
  assert.equal(core.metaGet(HOROSHOP_CHECK_KEY).nextAt, Date.parse("2026-12-16T06:00:00Z"));
  // будильник стоїть не пізніше наступного слоту
  assert.ok((await core.storage.getAlarm()) <= Date.parse("2026-12-16T06:00:00Z"));
});
