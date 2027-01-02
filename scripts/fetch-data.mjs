// Builds the launch snapshots that the dashboard actually reads.
//
// Run by .github/workflows/refresh-data.yml twice an hour. It calls Launch
// Library 2 from a CI runner, normalizes the payload with the same module the
// browser uses, and writes data/launches.json and data/previous.json. Visitors
// then load those static files from their own origin and make no API call at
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
  API_PROVIDERS,
  API_NASA,
  API_PREVIOUS,
  SNAPSHOT_SCHEMA,
  WORKFLOW_MAX_PAGES,
  WORKFLOW_REQUEST_BUDGET,
  WORKFLOW_REQUEST_CEILING,
  LL2_HOURLY_BUDGET,
  WORKFLOW_RUNS_PER_HOUR,
  WORKFLOW_RETRIES,
  WORKFLOW_RETRY_BASE_MS,
  WORKFLOW_REQUEST_GAP_MS
} from "../js/config.js";
import { simplifyLaunch, dedupeMerge } from "../js/normalize.js";
import { mergePreviousLaunches } from "../js/previous-store.js";
import { getRecordedWeatherForLaunch } from "../js/weather.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Overridable so the test harness can point the script at a scratch directory
// and drop the polite delays. The workflow sets none of these.
const OUT_DIR = process.env.USMC_DATA_DIR
  ? resolve(process.env.USMC_DATA_DIR)
  : resolve(ROOT, "data");
const REQUEST_GAP_MS = Number(process.env.USMC_REQUEST_GAP_MS ?? WORKFLOW_REQUEST_GAP_MS);
const RETRY_BASE_MS = Number(process.env.USMC_RETRY_BASE_MS ?? WORKFLOW_RETRY_BASE_MS);

const OUT_LAUNCHES = resolve(OUT_DIR, "launches.json");
const OUT_PREVIOUS = resolve(OUT_DIR, "previous.json");

const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

function log(message) {
  console.log(`[fetch-data] ${message}`);
}

// Every call this run makes, so the cost of the schedule is a published number
// rather than a guess. Retries count: they are real requests against the same
// allowance.
const usage = { total: 0, byFeed: {}, retries: 0 };

function countRequest(url, { retry = false } = {}) {
  usage.total += 1;
  if (retry) usage.retries += 1;
  const feed = url.includes("/previous/")
    ? "previous"
    : url.includes("mission__agency__ids")
      ? "nasa"
      : "providers";
  usage.byFeed[feed] = (usage.byFeed[feed] || 0) + 1;
}

// One request, with retries. A 429 or a 5xx on a CI runner is worth waiting out;
// publishing a partial list would leave every visitor with it for half an hour.
async function request(url, attempt = 0) {
  countRequest(url, { retry: attempt > 0 });
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": "US-Space-Mission-Control data refresh (github.com/DawsonCodes)" }
    });

    if (response.status === 429 || response.status >= 500) {
      throw new Error(`Launch API returned ${response.status}`);
    }
    if (!response.ok) {
      // A 4xx that is not rate limiting means the query itself is wrong, so
      // retrying it would just fail the same way.
      const error = new Error(`Launch API returned ${response.status}`);
      error.fatal = true;
      throw error;
    }
    return await response.json();
  } catch (error) {
    if (error.fatal || attempt >= WORKFLOW_RETRIES) throw error;
    if (usage.total >= WORKFLOW_REQUEST_CEILING) {
      log(`${error.message}. Not retrying: this run has used its ${WORKFLOW_REQUEST_CEILING} requests.`);
      throw error;
    }
    const wait = RETRY_BASE_MS * 2 ** attempt;
    log(`${error.message}. Retrying in ${wait / 1000}s (attempt ${attempt + 1}/${WORKFLOW_RETRIES}).`);
    await sleep(wait);
    return request(url, attempt + 1);
  }
}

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
    // Planned requests only. Counting retries here meant a few failed attempts
    // used up the pages, and the run published a short list over a full one.
    if (usage.total - usage.retries + reserve >= WORKFLOW_REQUEST_BUDGET) {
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
// Returns an empty list when the feed fails: that leaves the published file
// alone, and is no reason to hold back the upcoming list this run did get.
async function buildPrevious() {
  let feed;
  try {
    // Never paged. The query is already ordered newest-first and limited to the
    // window we keep, but LL2 reports `count` as every completed launch it knows
    // about, over a thousand, so paging it burnt most of the run budget walking
    // backwards through history we throw away.
    feed = await fetchAll(API_PREVIOUS, "previous", { reserve: 0, maxPages: 1 });
  } catch (error) {
    console.log(`::warning::Completed launches were not refreshed this run: ${error.message}`);
    return [];
  }
  if (feed.results.length === 0) return [];
  const merged = mergePreviousLaunches(
    (await readPublished(OUT_PREVIOUS)).launches,
    feed.results.map(simplifyLaunch)
  );
  return attachRecordedWeather(merged);
}

async function main() {
  const generatedAt = new Date().toISOString();

  // Sequential rather than concurrent: there is no deadline here, and one
  // caller at a time is the polite way to sweep an API that rate limits.
  // Two first pages still to come after this one: NASA and previous.
  const providers = await fetchAll(API_PROVIDERS, "providers", { reserve: 2 });
  await sleep(REQUEST_GAP_MS);
  const nasa = await fetchAll(API_NASA, "nasa", { reserve: 1 });

  const launches = dedupeMerge(
    providers.results.map(simplifyLaunch),
    nasa.results.map(simplifyLaunch)
  );

  if (launches.length === 0) {
    // Never publish an empty list over a good one; a bad run should leave the
    // last good snapshot in place.
    throw new Error("Refusing to publish an empty upcoming-launch snapshot");
  }

  // Never publish a one-feed result either. If the provider feed comes back
  // empty while NASA does not, what would ship is every NASA mission and
  // nothing else, and every visitor would see a NASA-only dashboard for the
  // next half hour. Failing the run leaves the last good snapshot in place,
  // which is strictly better.
  if (providers.results.length === 0) {
    throw new Error(
      "Refusing to publish: the provider feed returned nothing, which would ship a NASA-only list"
    );
  }

  // Nor a list with pages missing over a complete one. Launches leave the list a
  // few at a time; losing some because a page came back empty is not that.
  const truncated = !providers.complete || !nasa.complete;
  const published = await readPublished(OUT_LAUNCHES);
  if (truncated && !published.truncated && launches.length < published.launches.length) {
    throw new Error(
      `Refusing to publish an incomplete list of ${launches.length} over a complete one of ${published.launches.length}`
    );
  }

  await sleep(REQUEST_GAP_MS);
  const previous = await buildPrevious();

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
    counts: { providers: providers.count, nasa: nasa.count, published: launches.length },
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
    changedLaunches || changedPrevious
      ? "Snapshot updated."
      : "No changes; nothing to publish."
  );
}

main().catch((error) => {
  console.error(`[fetch-data] ${error.message}`);
  process.exit(1);
});
