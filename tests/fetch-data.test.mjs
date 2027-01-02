// The scheduled data workflow (scripts/fetch-data.mjs), run against a stubbed
// Launch Library. This is the piece that spends the API calls on everyone's
// behalf, so it has to page a feed to exhaustion, retry rather than publish a
// partial list, refuse to publish nothing over something, and stay quiet when
// the data has not changed.

import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

let failures = 0;
const check = async (label, fn) => {
  try { await fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};

// Run the real script in a child process with fetch replaced by a stub loaded
// through --import, and with the output directory pointed at a temp checkout.
// `fail` is a pattern of URLs that never answer, `emptyFrom` the offset at which
// pages start coming back empty, `used` what Launch Library says is already spent
// this hour, `historyTotal` how long its history is, and `dir` reuses an earlier run's output.
async function runScript({ total, previousTotal = 3, failFirst = 0, gap = 0, fail = "", emptyFrom = Infinity, used = 15, historyTotal = 7722, dir = null }) {
  dir ||= await mkdtemp(join(tmpdir(), "usmc-fetch-"));
  await mkdir(join(dir, "data"), { recursive: true });

  const stub = join(dir, "stub.mjs");
  await writeFile(
    stub,
    `
const TOTAL = ${total};
const PREVIOUS_TOTAL = ${previousTotal};
let failsLeft = ${failFirst};
const FAIL = ${JSON.stringify(fail)};
const EMPTY_FROM = ${emptyFrom};
const USED = ${used};
const HISTORY_TOTAL = ${historyTotal};
const DAYS_AGO = (i) => new Date(Date.now() - (i + 1) * 86400000).toISOString();
globalThis.__calls = [];
const FIRST = (Math.floor(Date.now() / 86400000) - HISTORY_TOTAL) * 86400000;

const record = (id, i) => ({
  id: id + i, name: "Mission " + i, net: id === "prev-" ? DAYS_AGO(i) : "2035-11-0" + ((i % 9) + 1) + "T00:00:00Z",
  status: { id: 3, name: "Launch Successful" },
  launch_service_provider: { id: 121, name: "SpaceX" },
  mission: { name: "m", agencies: [] },
  rocket: { configuration: { full_name: "Falcon 9", families: [] } },
  pad: { name: "Pad", latitude: "28.56", longitude: "-80.57", location: { name: "Cape Canaveral" } }
});

globalThis.fetch = async (url) => {
  const text = String(url);
  globalThis.__calls.push(text);
  if (text.includes("api-throttle")) {
    console.log("THROTTLE");
    if (FAIL && new RegExp(FAIL).test(text)) return { ok: false, status: 503, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ your_request_limit: 15, current_use: USED }) };
  }
  console.log("CALL " + text);
  if (FAIL && new RegExp(FAIL).test(text)) return { ok: false, status: 503, json: async () => ({}) };

  if (failsLeft > 0) { failsLeft -= 1; return { ok: false, status: 503, json: async () => ({}) }; }

  // History pages are a date onwards, oldest first. One launch a day, up to yesterday.
  if (text.includes("net__gte=")) {
    const from = Date.parse(new URL(text).searchParams.get("net__gte"));
    const first = Math.max(0, Math.round((from - FIRST) / 86400000));
    const size = Math.max(0, Math.min(100, HISTORY_TOTAL - first));
    const results = Array.from({ length: size }, (_, i) => ({ ...record("old-", first + i), net: new Date(FIRST + (first + i) * 86400000).toISOString() }));
    return { ok: true, status: 200, json: async () => ({ count: HISTORY_TOTAL - first, results }) };
  }

  const isPrevious = text.includes("/previous/");
  // LL2 reports every completed launch it knows about in the count field, over
  // seven thousand of them, regardless of the limit on the query.
  const total = isPrevious ? 7722 : TOTAL;
  const m = /[?&]offset=(\\d+)/.exec(text);
  const offset = m ? Number(m[1]) : 0;
  const cap = isPrevious ? PREVIOUS_TOTAL : 100;
  const size = offset >= EMPTY_FROM ? 0 : Math.min(cap, Math.max(0, total - offset));
  const prefix = isPrevious ? "prev-" : "up-";
  const results = Array.from({ length: size }, (_, i) => record(prefix, offset + i));
  return { ok: true, status: 200, json: async () => ({ count: total, results }) };
};
`,
    "utf8"
  );

  const output = await new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ["--import", `file://${stub}`, join(ROOT, "scripts/fetch-data.mjs")],
      { cwd: dir, env: { ...process.env, USMC_DATA_DIR: join(dir, "data"), USMC_REQUEST_GAP_MS: String(gap), USMC_RETRY_BASE_MS: "10" } }
    );
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });

  return { dir, ...output, calls: (output.out.match(/^CALL .*/gm) || []).map((l) => l.slice(5)) };
}

const readIndex = async (dir) => JSON.parse(await readFile(join(dir, "data", "history", "index.json"), "utf8"));
const historyCalls = (run) => run.calls.filter((c) => c.includes("net__gte=")).length;

const readSnapshot = async (dir, name) =>
  JSON.parse(await readFile(join(dir, "data", name), "utf8"));

await check("a feed larger than one page is paged to exhaustion", async () => {
  const { dir, code, calls } = await runScript({ total: 237 });
  assert.equal(code, 0, "script should succeed");

  const snap = await readSnapshot(dir, "launches.json");
  assert.equal(snap.launches.length, 237, "every upcoming launch is published");
  assert.equal(snap.truncated, false);

  const offsets = calls.filter((c) => c.includes("upcoming") && c.includes("offset="));
  assert.equal(offsets.length, 2, "pages 2 and 3 were fetched");
  await rm(dir, { recursive: true, force: true });
});

await check("the published launches are already normalized for the browser", async () => {
  const { dir } = await runScript({ total: 5 });
  const snap = await readSnapshot(dir, "launches.json");
  const first = snap.launches[0];
  assert.ok(first.id && first.name && first.net, "core fields present");
  assert.equal(first.providerName, "SpaceX", "provider was resolved, not left raw");
  assert.ok(Array.isArray(first.agencies), "agencies normalized to a list");
  assert.equal(first.launch_service_provider, undefined, "raw LL2 shape is not published");
  await rm(dir, { recursive: true, force: true });
});

await check("the snapshot carries a schema and a generation time", async () => {
  const { dir } = await runScript({ total: 4 });
  const snap = await readSnapshot(dir, "launches.json");
  assert.equal(snap.schema, 1);
  assert.ok(Number.isFinite(Date.parse(snap.generatedAt)));
  assert.equal(snap.counts.published, snap.launches.length);
  await rm(dir, { recursive: true, force: true });
});

await check("completed launches are filed in the history, and nowhere else", async () => {
  const { dir } = await runScript({ total: 5, previousTotal: 3 });
  assert.ok((await readIndex(dir)).total >= 3);
  await assert.rejects(readSnapshot(dir, "previous.json"), { code: "ENOENT" });
  await rm(dir, { recursive: true, force: true });
});

await check("the file the old panel read is cleared away", async () => {
  const dir = await mkdtemp(join(tmpdir(), "usmc-fetch-"));
  await mkdir(join(dir, "data"), { recursive: true });
  await writeFile(join(dir, "data", "previous.json"), "{}", "utf8");
  const { code } = await runScript({ total: 5, dir });
  assert.equal(code, 0);
  await assert.rejects(readSnapshot(dir, "previous.json"), { code: "ENOENT" });
  await rm(dir, { recursive: true, force: true });
});

await check("a transient failure is retried rather than published as partial", async () => {
  const { dir, code, calls } = await runScript({ total: 4, failFirst: 2 });
  assert.equal(code, 0, "the run recovered");
  assert.ok(calls.length > 3, "the failed requests were retried");
  const snap = await readSnapshot(dir, "launches.json");
  assert.equal(snap.launches.length, 4);
  await rm(dir, { recursive: true, force: true });
});

await check("an empty result never replaces a good snapshot", async () => {
  const { dir } = await runScript({ total: 4 });
  const before = await readFile(join(dir, "data", "launches.json"), "utf8");

  // Second run against a feed that returns nothing at all.
  const empty = await runScript({ total: 0 });
  assert.notEqual(empty.code, 0, "the run should fail rather than publish nothing");
  await rm(empty.dir, { recursive: true, force: true });

  const after = await readFile(join(dir, "data", "launches.json"), "utf8");
  assert.equal(after, before, "the previous good snapshot is untouched");
  await rm(dir, { recursive: true, force: true });
});

await check("an unchanged dataset is not rewritten, so the repo does not churn", async () => {
  const first = await runScript({ total: 12 });
  const original = await readFile(join(first.dir, "data", "launches.json"), "utf8");

  // Re-run in the same directory against the same data.
  const stub = join(first.dir, "stub.mjs");
  const rerun = await new Promise((resolve) => {
    const child = spawn(process.execPath, ["--import", `file://${stub}`, join(ROOT, "scripts/fetch-data.mjs")], {
      cwd: first.dir,
      env: { ...process.env, USMC_DATA_DIR: join(first.dir, "data"), USMC_REQUEST_GAP_MS: "0", USMC_RETRY_BASE_MS: "10" }
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });

  assert.equal(rerun.code, 0);
  assert.match(rerun.out, /unchanged|No changes/, "the run reported nothing to publish");
  const after = await readFile(join(first.dir, "data", "launches.json"), "utf8");
  assert.equal(after, original, "the file is byte-identical, so git sees no change");
  await rm(first.dir, { recursive: true, force: true });
});

await check("the run publishes exactly what it spent on the API", async () => {
  const { dir, out } = await runScript({ total: 237, previousTotal: 5, used: 13 });
  const snap = await readSnapshot(dir, "launches.json");

  assert.ok(snap.apiUsage, "apiUsage missing from the snapshot");
  // 3 upcoming pages + 1 previous + 1 page of history for this fixture.
  assert.equal(snap.apiUsage.requests, 5, `unexpected request count: ${snap.apiUsage.requests}`);
  assert.deepEqual(snap.apiUsage.byFeed, { upcoming: 3, previous: 1, history: 1 });
  assert.equal(snap.apiUsage.retries, 0);
  assert.match(out, /API requests this run: 5/);
  await rm(dir, { recursive: true, force: true });
});

await check("the completed-launch feed is never paged", async () => {
  // LL2 reports over seven thousand completed launches in `count` even though the
  // query asks for twenty. Paging that walked backwards through history we
  // throw away and burnt most of the run budget, which then starved the
  // upcoming feed and truncated the list everyone actually reads.
  const { dir, out, calls } = await runScript({ total: 237, previousTotal: 20 });
  const previousCalls = calls.filter((c) => c.includes("/previous/") && !c.includes("net__gte="));
  assert.equal(previousCalls.length, 1, `previous feed made ${previousCalls.length} requests`);
  assert.ok(!previousCalls.some((c) => c.includes("offset=")), "the previous feed was paged");

  assert.ok(!/previous.*truncated/.test(out), `previous reported as truncated: ${out}`);
  await rm(dir, { recursive: true, force: true });
});

await check("not paging the previous feed leaves the budget for the upcoming one", async () => {
  const { dir } = await runScript({ total: 450, previousTotal: 20 });
  const snap = await readSnapshot(dir, "launches.json");
  assert.equal(snap.truncated, false, "the upcoming list should now fit in budget");
  assert.equal(snap.launches.length, 450, "every upcoming launch is published");
  await rm(dir, { recursive: true, force: true });
});

await check("the real-world upcoming count is published whole", async () => {
  // 495 worldwide when the feed was widened in v4.0.0. Nothing should be left
  // behind at that size, nor for a good while after it grows.
  const { dir } = await runScript({ total: 590, previousTotal: 20 });
  const snap = await readSnapshot(dir, "launches.json");
  assert.equal(snap.launches.length, 590);
  assert.equal(snap.truncated, false, "a complete list must not be flagged as partial");
  await rm(dir, { recursive: true, force: true });
});

await check("retries are counted, because they cost the same allowance", async () => {
  const { dir } = await runScript({ total: 4, failFirst: 2 });
  const snap = await readSnapshot(dir, "launches.json");
  assert.equal(snap.apiUsage.retries, 2, "retried requests must be counted");
  assert.ok(snap.apiUsage.requests > 3);
  await rm(dir, { recursive: true, force: true });
});

await check("a huge feed stops paging rather than blowing the hourly allowance", async () => {
  // 5000 launches would be 50 pages. The run budget stops it well before that
  // and says so, instead of silently spending the next hour's requests.
  const { dir, out } = await runScript({ total: 5000 });
  const snap = await readSnapshot(dir, "launches.json");
  assert.ok(snap.apiUsage.requests <= snap.apiUsage.runBudget, `spent ${snap.apiUsage.requests}`);
  assert.equal(snap.truncated, true, "the shortfall must be reported");
  assert.match(out, /stopped early to stay inside/, "the cap must be logged, not silent");
  assert.match(out, /::warning::Only \d+ of 5000 upcoming launches/, "and show up on the run");
  await rm(dir, { recursive: true, force: true });
});

await check("the published spend sits inside the hourly allowance", async () => {
  const { dir } = await runScript({ total: 237 });
  const snap = await readSnapshot(dir, "launches.json");
  // The schedule asks for two runs an hour.
  const perHour = snap.apiUsage.requests * 2;
  assert.ok(perHour <= snap.apiUsage.hourlyBudget, `two runs would spend ${perHour} of ${snap.apiUsage.hourlyBudget}`);
  await rm(dir, { recursive: true, force: true });
});

await check("changing only the request count does not trigger a commit", async () => {
  // apiUsage moves every run by definition. If it counted as a change the repo
  // would churn 48 times a day for nothing.
  const first = await runScript({ total: 12 });
  const original = await readFile(join(first.dir, "data", "launches.json"), "utf8");
  const stub = join(first.dir, "stub.mjs");
  const rerun = await new Promise((resolve) => {
    const child = spawn(process.execPath, ["--import", `file://${stub}`, join(ROOT, "scripts/fetch-data.mjs")], {
      cwd: first.dir,
      env: { ...process.env, USMC_DATA_DIR: join(first.dir, "data"), USMC_REQUEST_GAP_MS: "0", USMC_RETRY_BASE_MS: "10" }
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
  assert.equal(rerun.code, 0);
  assert.equal(await readFile(join(first.dir, "data", "launches.json"), "utf8"), original);
  await rm(first.dir, { recursive: true, force: true });
});

await check("a short answer does not take launches out of the history", async () => {
  const first = await runScript({ total: 4, previousTotal: 12 });
  const before = (await readIndex(first.dir)).total;
  await runScript({ total: 4, previousTotal: 1, dir: first.dir });
  assert.ok((await readIndex(first.dir)).total >= before);
  await rm(first.dir, { recursive: true, force: true });
});

await check("a failing completed-launch feed does not hold back the upcoming list", async () => {
  const { dir, code, out } = await runScript({ total: 4, fail: "/previous/" });
  assert.equal(code, 0, out.slice(-200));
  assert.equal((await readSnapshot(dir, "launches.json")).launches.length, 4);
  assert.match(out, /::warning::/, "it should still be visible in the run");
  await rm(dir, { recursive: true, force: true });
});

await check("the refresh files what it fetched in the launch history", async () => {
  const { dir, out } = await runScript({ total: 4, previousTotal: 12 });
  const index = JSON.parse(await readFile(join(dir, "data", "history", "index.json"), "utf8"));
  assert.ok(index.total >= 12, `only ${index.total} launches filed`);
  assert.match(out, /history: \d+ launches/);
  await rm(dir, { recursive: true, force: true });
});

await check("history that cannot be fetched does not hold back anything else", async () => {
  const { dir, code, out } = await runScript({ total: 4, previousTotal: 12, fail: "net__gte=" });
  assert.equal(code, 0, out);
  assert.equal((await readSnapshot(dir, "launches.json")).launches.length, 4);
  const index = JSON.parse(await readFile(join(dir, "data", "history", "index.json"), "utf8"));
  assert.equal(index.total, 12, "the newest launches should still be filed");
  assert.equal(index.complete, false);
  await rm(dir, { recursive: true, force: true });
});

await check("a full schedule leaves history one request, and never goes over the budget", async () => {
  const run = await runScript({ total: 495, previousTotal: 20, fail: "api-throttle" });
  assert.ok(run.calls.length <= 7, `${run.calls.length} requests in one run`);
  assert.equal(historyCalls(run), 1, "an allowance that cannot be read means the usual budget");
  await rm(run.dir, { recursive: true, force: true });
});

await check("while history is being collected, a run uses what is left of the hour and keeps one back", async () => {
  // Five upcoming pages and the newest completed launches are spent by then.
  const run = await runScript({ total: 495, previousTotal: 20, used: 6 });
  assert.equal(historyCalls(run), 8);
  const index = await readIndex(run.dir);
  assert.equal(index.complete, false);
  assert.ok(index.collectedAt, "nothing says this hour's allowance is spent");

  // The next run inside the hour goes back to its own share.
  const again = await runScript({ total: 495, previousTotal: 20, used: 6, dir: run.dir });
  assert.equal(historyCalls(again), 1);
  assert.ok(!again.out.includes("THROTTLE"));
  await rm(run.dir, { recursive: true, force: true });
});

await check("an allowance already spent elsewhere is left alone", async () => {
  const run = await runScript({ total: 495, previousTotal: 20, used: 15 });
  assert.equal(historyCalls(run), 0);
  assert.equal(run.code, 0);
  await rm(run.dir, { recursive: true, force: true });
});

await check("once history is complete, a run asks for none of it", async () => {
  const first = await runScript({ total: 4, previousTotal: 3, used: 2, historyTotal: 150 });
  const index = await readIndex(first.dir);
  assert.equal(index.complete, true, first.out);
  assert.equal(index.collectedAt, undefined);
  const next = await runScript({ total: 4, previousTotal: 3, used: 2, historyTotal: 150, dir: first.dir });
  assert.equal(historyCalls(next), 0);
  assert.ok(!next.out.includes("THROTTLE"));
  await rm(first.dir, { recursive: true, force: true });
});

await check("an incomplete list is not published over a complete one", async () => {
  const { dir } = await runScript({ total: 237 });
  const { code, out } = await runScript({ total: 237, emptyFrom: 100, dir });
  assert.equal(code, 1, "the run should fail rather than lose 137 launches");
  assert.match(out, /Refusing to publish an incomplete list of 100/);
  assert.equal((await readSnapshot(dir, "launches.json")).launches.length, 237);
  await rm(dir, { recursive: true, force: true });
});

await check("retries do not use up the pages, and do not run without limit", async () => {
  const recovered = await runScript({ total: 437, failFirst: 2 });
  assert.equal((await readSnapshot(recovered.dir, "launches.json")).launches.length, 437, "retries cost it pages");
  const hopeless = await runScript({ total: 437, fail: "/previous/|offset=400" });
  assert.ok(hopeless.calls.length <= 12, `${hopeless.calls.length} requests in one run`);
  await rm(recovered.dir, { recursive: true, force: true });
  await rm(hopeless.dir, { recursive: true, force: true });
});

if (failures > 0) { console.error(`\n${failures} fetch-data test(s) failed.`); process.exit(1); }
console.log("\nAll fetch-data tests passed.");
