// Builds the launch snapshots that the dashboard actually reads.
//
// Run by .github/workflows/refresh-data.yml twice an hour. It calls Launch
// Library 2 from a CI runner, normalizes the payload with the same module the
// browser uses, and writes data/launches.json, data/previous.json and the launch
// history under data/history/. Visitors then load those static files from their own origin and make no API call at
// all, so no one can be rate limited and everyone sees the same complete list.
//
// Because this runs on a schedule rather than per visitor, it can afford to do
// the job properly: page until the feed is exhausted, and retry a feed that
// fails instead of publishing a partial list.
//
// Plain Node 22, no dependencies, no API key. Run it locally with:
//   node scripts/fetch-data.mjs

import { mkdir, writeFile, readFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  API_UPCOMING,
  API_PREVIOUS,
  SNAPSHOT_SCHEMA,
  WORKFLOW_MAX_PAGES,
  WORKFLOW_REQUEST_BUDGET,
  LL2_HOURLY_BUDGET,
  WORKFLOW_RUNS_PER_HOUR,
  WORKFLOW_REQUEST_GAP_MS
} from "../js/config.js";
import { simplifyLaunch, dedupeLaunches } from "../js/normalize.js";
import { mergePreviousLaunches } from "../js/previous-store.js";
import { getRecordedWeatherForLaunch } from "../js/weather.js";
import { log, plannedRequests, request, sleep, usage } from "./launch-library.mjs";
import { catchUp, readHistory, writeHistory } from "./history-store.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Overridable so the test harness can point the script at a scratch directory
// and drop the polite delays. The workflow sets none of these.
const OUT_DIR = process.env.USMC_DATA_DIR
  ? resolve(process.env.USMC_DATA_DIR)
  : resolve(ROOT, "data");
const REQUEST_GAP_MS = Number(process.env.USMC_REQUEST_GAP_MS ?? WORKFLOW_REQUEST_GAP_MS);

const OUT_LAUNCHES = resolve(OUT_DIR, "launches.json");
const OUT_PREVIOUS = resolve(OUT_DIR, "previous.json");
const OUT_HISTORY = resolve(OUT_DIR, "history");

// Page a feed until it is exhausted. Bounded so a misreported count cannot loop.
// `reserve` is how many first-page requests are still owed to the feeds after
// this one. Every feed's first page is mandatory, so paging has to leave room
// for them or the run overshoots the budget on the last feed.
async function fetchAll(url, label, { reserve = 0, maxPages = WORKFLOW_MAX_PAGES } = {}) {
  const first = await request(url);
  const total = Number(first?.count) || 0;
  let results = Array.isArray(first?.results) ? first.results : [];

  let stoppedForBudget = false;
  for (let page = 1; page < maxPages; page += 1) {
    if (results.length === 0 || total <= results.length) break;
    if (plannedRequests() + reserve >= WORKFLOW_REQUEST_BUDGET) {
      stoppedForBudget = true;
      break;
    }
    await sleep(REQUEST_GAP_MS);
    const next = await request(`${url}&offset=${results.length}`);
    const batch = Array.isArray(next?.results) ? next.results : [];
    if (batch.length === 0) break;
    results = results.concat(batch);
  }

  // A feed we deliberately only take the head of is complete by definition.
  const complete = maxPages === 1 ? true : results.length >= total;
  log(
    `${label}: ${results.length} of ${total} records${complete ? "" : " (truncated)"}` +
      (stoppedForBudget ? ` — stopped early to stay inside the ${WORKFLOW_REQUEST_BUDGET}-request run budget` : "")
  );
  return { results, count: total, complete };
}

// Stable key order, so an unchanged dataset serializes byte-identically and the
// workflow can tell "nothing happened" from "something moved".
function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
}

// Write only when the launch data actually differs. The timestamp and the
// request accounting change on every run by definition, so both are excluded
// from the comparison; otherwise a no-op run would still commit and the
// repository would churn 48 times a day.
const VOLATILE_FIELDS = { generatedAt: null, apiUsage: null };

async function writeSnapshot(path, payload) {
  const body = stableStringify({ ...payload, ...VOLATILE_FIELDS });

  let previousBody = null;
  try {
    const existing = JSON.parse(await readFile(path, "utf8"));
    previousBody = stableStringify({ ...existing, ...VOLATILE_FIELDS });
  } catch {
    /* no usable previous file */
  }

  if (previousBody === body) {
    log(`${basename(path)}: unchanged, leaving as is`);
    return false;
  }

  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  log(`${basename(path)}: written`);
  return true;
}

// Recorded conditions for the completed launches, fetched here so every visitor
// reads the same stored reading instead of each browser calling Open-Meteo for
// itself. Carried forward from the previous publish, so a launch is looked up
// once and never again: a steady run costs nothing here, and the first one
// costs at most PREVIOUS_LIMIT lookups.
async function attachRecordedWeather(launches) {
  let carried = 0;
  let fetched = 0;
  const out = [];
  for (const launch of launches) {
    if (launch.weather) {
      carried += 1;
      out.push(launch);
      continue;
    }
    try {
      if (fetched > 0) await sleep(REQUEST_GAP_MS);
      const weather = await getRecordedWeatherForLaunch(launch);
      fetched += 1;
      // Only a real reading is worth storing; a transient failure retries next
      // run rather than being cached as "unavailable" forever.
      out.push(weather.status === "error" ? { ...launch } : { ...launch, weather });
    } catch {
      out.push({ ...launch });
    }
  }

  log(`weather: ${carried} carried forward, ${fetched} looked up`);
  return out;
}

async function readPublished(path) {
  try {
    const existing = JSON.parse(await readFile(path, "utf8"));
    if (Array.isArray(existing?.launches)) return existing;
  } catch {
    /* nothing published yet */
  }
  return { launches: [], truncated: true };
}

// The completed-launch window. Merged into what is already published rather
// than replacing it, the way the browser's own store does, so one short answer
// cannot empty the panel or throw away weather readings already looked up.
// Empty lists when the feed fails: that leaves the published files alone, and is
// no reason to hold back the upcoming list this run did get.
async function buildPrevious() {
  let feed;
  try {
    // Never paged. The query is already ordered newest-first and limited to the
    // window we keep, but LL2 reports `count` as every completed launch it knows
    // about, over seven thousand, so paging it burnt most of the run budget walking
    // backwards through history we throw away.
    feed = await fetchAll(API_PREVIOUS, "previous", { reserve: 0, maxPages: 1 });
  } catch (error) {
    console.log(`::warning::Completed launches were not refreshed this run: ${error.message}`);
    return { recent: [], previous: [] };
  }
  const recent = feed.results.map(simplifyLaunch);
  if (recent.length === 0) return { recent, previous: [] };
  const merged = mergePreviousLaunches((await readPublished(OUT_PREVIOUS)).launches, recent);
  return { recent, previous: await attachRecordedWeather(merged) };
}

// File the launches just fetched into the history, and spend whatever is left of
// the budget closing a gap in it. Never a reason to fail the run: the two lists
// above matter more, and the next run picks up wherever this one stopped.
async function updateHistory(recent) {
  if (recent.length === 0) return false;
  try {
    const history = await readHistory(OUT_HISTORY);
    const before = history.rows.size;
    try {
      await catchUp(history, {
        recent,
        maxRequests: Math.max(0, WORKFLOW_REQUEST_BUDGET - plannedRequests()),
        request: async (url) => {
          await sleep(REQUEST_GAP_MS);
          return request(url);
        }
      });
    } catch (error) {
      // What did arrive is still worth keeping, and `through` has not moved past it.
      console.log(`::warning::A page of launch history could not be fetched: ${error.message}`);
    }
    const written = await writeHistory(OUT_HISTORY, history);
    log(
      `history: ${history.rows.size} launches, ${history.rows.size - before} new, ` +
        (history.complete ? "complete" : `collected up to ${history.through.slice(0, 10)}`) +
        (written.length ? ` (${written.join(", ")})` : "")
    );
    return written.length > 0;
  } catch (error) {
    console.log(`::warning::The launch history was not updated this run: ${error.message}`);
    return false;
  }
}

async function main() {
  const generatedAt = new Date().toISOString();

  // Sequential rather than concurrent: there is no deadline here, and one
  // caller at a time is the polite way to sweep an API that rate limits.
  // The completed-launch request is still to come after this one.
  const upcoming = await fetchAll(API_UPCOMING, "upcoming", { reserve: 1 });
  const launches = dedupeLaunches(upcoming.results.map(simplifyLaunch));

  if (launches.length === 0) {
    // Never publish an empty list over a good one; a bad run should leave the
    // last good snapshot in place.
    throw new Error("Refusing to publish an empty upcoming-launch snapshot");
  }

  // Nor a list with pages missing over a complete one. Launches leave the list a
  // few at a time; losing some because a page came back empty is not that.
  const truncated = !upcoming.complete;
  const published = await readPublished(OUT_LAUNCHES);
  if (truncated && !published.truncated && launches.length < published.launches.length) {
    throw new Error(
      `Refusing to publish an incomplete list of ${launches.length} over a complete one of ${published.launches.length}`
    );
  }

  if (truncated) {
    console.log(`::warning::Only ${launches.length} of ${upcoming.count} upcoming launches were fetched this run.`);
  }

  await sleep(REQUEST_GAP_MS);
  const { recent, previous } = await buildPrevious();
  const changedHistory = await updateHistory(recent);

  // Recorded before the write so the published number covers the whole run.
  const apiUsage = {
    requests: usage.total,
    byFeed: { ...usage.byFeed },
    retries: usage.retries,
    // LL2's anonymous allowance, for context on how much headroom is left.
    hourlyBudget: LL2_HOURLY_BUDGET,
    runsPerHour: WORKFLOW_RUNS_PER_HOUR,
    runBudget: WORKFLOW_REQUEST_BUDGET
  };
  log(
    `API requests this run: ${apiUsage.requests}` +
      ` (${Object.entries(apiUsage.byFeed).map(([k, v]) => `${k} ${v}`).join(", ")})` +
      `${apiUsage.retries ? `, including ${apiUsage.retries} retries` : ""}` +
      `. About ${apiUsage.requests * apiUsage.runsPerHour} an hour against a budget of ${apiUsage.hourlyBudget}.`
  );

  const changedLaunches = await writeSnapshot(OUT_LAUNCHES, {
    schema: SNAPSHOT_SCHEMA,
    generatedAt,
    truncated,
    counts: { upcoming: upcoming.count, published: launches.length },
    apiUsage,
    launches
  });

  const changedPrevious = previous.length
    ? await writeSnapshot(OUT_PREVIOUS, {
        schema: SNAPSHOT_SCHEMA,
        generatedAt,
        truncated: false,
        counts: { published: previous.length },
        launches: previous
      })
    : false;

  log(
    changedLaunches || changedPrevious || changedHistory
      ? "Snapshot updated."
      : "No changes; nothing to publish."
  );
}

main().catch((error) => {
  console.error(`[fetch-data] ${error.message}`);
  process.exit(1);
});
