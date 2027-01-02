// The launch history: one file per year, collected oldest first, kept current
// by the scheduled refresh, and never losing a launch it already has.

import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { addLaunches, catchUp, readHistory, toHistoryRow, writeHistory } = await import("../scripts/history-store.mjs");
const { FEED_PAGE_SIZE, historyUrl } = await import("../js/config.js");
const { simplifyLaunch } = await import("../js/normalize.js");
const { launchOutcome } = await import("../js/organizations.js");

let failures = 0;
async function check(name, fn) {
  const dir = await mkdtemp(join(tmpdir(), "history-"));
  try { await fn(join(dir, "history")); console.log(`  ok   ${name}`); }
  catch (e) { failures += 1; console.error(`  FAIL ${name}`); console.error(`       ${e.message}`); }
  finally { await rm(dir, { recursive: true, force: true }); }
}

const SUCCESS = 3;
const FAILURE = 4;
const DAY = 24 * 60 * 60 * 1000;

// Launch Library's own record shape, one launch every ten days from Sputnik.
const START = Date.parse("1957-10-04T19:28:34Z");
const raw = (n, status = SUCCESS) => ({
  id: `launch-${String(n).padStart(4, "0")}`,
  name: `Rocket | Flight ${n}`,
  net: new Date(START + n * 10 * DAY).toISOString().replace(".000", ""),
  status: { id: status, name: status === SUCCESS ? "Launch Successful" : "Launch Failure" },
  launch_service_provider: { id: 66, name: "Soviet Space Program", abbrev: "CCCP", country: [{ alpha_2_code: "RU" }] },
  rocket: { configuration: { full_name: "Rocket" } },
  pad: { name: "1/5", latitude: "45.92", longitude: "63.342", location: { name: "Baikonur" }, country: { alpha_2_code: "KZ" } },
  mission: { name: `Flight ${n}`, type: "Test Flight", description: "A flight.", orbit: { name: "Low Earth Orbit", abbrev: "LEO" } }
});
const world = Array.from({ length: 250 }, (_, n) => raw(n));
const newest = (count = 20) => world.slice(-count).reverse().map(simplifyLaunch);

// Answers the way Launch Library does: from a date onward, oldest first.
function api(list = world) {
  const urls = [];
  const request = async (url) => {
    urls.push(url);
    const from = Date.parse(new URL(url).searchParams.get("net__gte"));
    return { count: list.length, results: list.filter((l) => Date.parse(l.net) >= from).slice(0, FEED_PAGE_SIZE) };
  };
  return { request, urls };
}

await check("the page address asks for completed launches, oldest first, from a moment on", () => {
  const url = new URL(historyUrl("1957-01-01T00:00:00Z"));
  assert.match(url.pathname, /\/launches\/previous\/$/);
  assert.equal(url.searchParams.get("ordering"), "net");
  assert.equal(url.searchParams.get("net__gte"), "1957-01-01T00:00:00Z");
  assert.equal(url.searchParams.get("limit"), String(FEED_PAGE_SIZE));
});

await check("collecting from nothing ends with every launch, filed by year", async (dir) => {
  const { request, urls } = api();
  const history = await readHistory(dir);
  await catchUp(history, { maxRequests: Infinity, request });
  await writeHistory(dir, history);

  assert.equal(history.rows.size, world.length);
  assert.equal(history.complete, true);
  assert.equal(urls.length, 3, "250 launches should take three pages");

  const index = JSON.parse(await readFile(join(dir, "index.json"), "utf8"));
  assert.equal(index.total, world.length);
  assert.equal(Object.values(index.years).reduce((a, b) => a + b, 0), world.length);
  for (const [year, count] of Object.entries(index.years)) {
    const file = JSON.parse(await readFile(join(dir, `${year}.json`), "utf8"));
    assert.equal(file.launches.length, count);
    assert.ok(file.launches.every((l) => l.net.startsWith(year)), `${year}.json holds another year's launch`);
    const nets = file.launches.map((l) => l.net);
    assert.deepEqual(nets, [...nets].sort(), `${year}.json is out of order`);
  }
});

await check("one page a run reaches the same place, and today's launches are in from the first run", async (dir) => {
  let runs = 0;
  let complete = false;
  while (!complete && runs < 10) {
    const { request } = api();
    const history = await readHistory(dir);
    await catchUp(history, { recent: newest(), maxRequests: 1, request });
    await writeHistory(dir, history);
    complete = history.complete;
    runs += 1;
    if (runs === 1) {
      assert.equal(history.rows.size, 120, "the first page and the newest twenty");
      assert.equal(complete, false);
    }
  }
  const history = await readHistory(dir);
  assert.equal(history.rows.size, world.length);
  assert.ok(runs <= 4, `took ${runs} runs`);
});

await check("once complete, a refresh costs no requests and adds what has flown since", async (dir) => {
  const first = await readHistory(dir);
  await catchUp(first, { maxRequests: Infinity, request: api().request });
  await writeHistory(dir, first);

  const flown = [...world, raw(250), raw(251, FAILURE)];
  const { request, urls } = api(flown);
  const history = await readHistory(dir);
  await catchUp(history, { recent: flown.slice(-20).reverse().map(simplifyLaunch), maxRequests: 1, request });
  assert.equal(urls.length, 0, "the newest launches already reach the stored ones");
  assert.equal(history.rows.size, 252);
  assert.equal(history.complete, true);

  const changed = await writeHistory(dir, history);
  assert.equal(changed.length, 3, `only the current year, the index and the list should change, not ${changed.join(", ")}`);
});

await check("a schedule that stopped for months catches up instead of leaving a hole", async (dir) => {
  const first = await readHistory(dir);
  await catchUp(first, { maxRequests: Infinity, request: api(world.slice(0, 180)).request });
  await writeHistory(dir, first);

  const { request, urls } = api();
  const history = await readHistory(dir);
  await catchUp(history, { recent: newest(), maxRequests: 1, request });
  assert.equal(urls.length, 1);
  assert.equal(history.rows.size, world.length, "the launches in between are missing");
  assert.equal(history.complete, true);
});

await check("a corrected outcome replaces the old one", async (dir) => {
  const history = await readHistory(dir);
  addLaunches(history, [simplifyLaunch(raw(1, SUCCESS))]);
  addLaunches(history, [simplifyLaunch(raw(1, FAILURE))]);
  assert.equal(history.rows.size, 1);
  assert.equal(launchOutcome([...history.rows.values()][0]), "failure");
});

await check("a launch with no outcome yet is left out", async (dir) => {
  const history = await readHistory(dir);
  addLaunches(history, [simplifyLaunch({ ...raw(1), status: { id: 2, name: "To Be Determined" } })]);
  assert.equal(history.rows.size, 0);
});

await check("a stored launch keeps its outcome, people and place, and nothing empty", () => {
  const row = toHistoryRow(simplifyLaunch(raw(7, FAILURE)));
  assert.equal(launchOutcome(row), "failure", "the outcome cannot be read back");
  assert.equal(row.providerName, "Soviet Space Program");
  assert.deepEqual(row.providerCountries, ["RU"]);
  assert.equal(row.padCountry, "KZ");
  assert.equal(row.orbitAbbrev, "LEO");
  for (const [field, value] of Object.entries(row)) {
    assert.ok(value !== "" && value !== null && !(Array.isArray(value) && !value.length), `${field} is empty`);
  }
});

await check("nothing learned means nothing written", async (dir) => {
  const history = await readHistory(dir);
  await catchUp(history, { maxRequests: Infinity, request: api().request });
  await writeHistory(dir, history);
  const before = (await stat(join(dir, "1957.json"))).mtimeMs;
  const again = await readHistory(dir);
  await catchUp(again, { recent: newest(), maxRequests: 1, request: api().request });
  assert.deepEqual(await writeHistory(dir, again), []);
  assert.equal((await stat(join(dir, "1957.json"))).mtimeMs, before);
});

await check("a damaged year stops the run rather than being written over", async (dir) => {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "1999.json"), "{ half a fi");
  await assert.rejects(readHistory(dir));
});

await check("an empty page is an error, not the end of the list", async (dir) => {
  const history = await readHistory(dir);
  await assert.rejects(catchUp(history, { maxRequests: 1, request: async () => ({ results: [] }) }));
  assert.equal(history.complete, false);
  assert.deepEqual(await writeHistory(dir, history), [], "nothing should be written from nothing");
  await assert.rejects(readdir(dir));
});

if (failures > 0) { console.error(`\n${failures} history test(s) failed.`); process.exit(1); }
console.log("\nAll history tests passed.");
