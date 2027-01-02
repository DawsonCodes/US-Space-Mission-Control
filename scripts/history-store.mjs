// Every completed launch, kept as one file per year under data/history/.
//
//   index.json   which years exist, how many launches each has, and how far the
//                collection has got
//   1957.json    that year's launches, oldest first, one per line so a commit
//                that adds a launch is a one-line change
//   all.json     the few facts about every launch that the history page lists and
//                filters by. See js/history-data.js
//
// Launches are added and corrected, never dropped. They go in two ways. Each
// refresh files the newest launches it has already fetched, which costs nothing.
// And when those do not reach back to where the collection left off, because it
// is still being built or the schedule stopped for a few weeks, the gap is read
// from Launch Library oldest first.

import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { FEED_PAGE_SIZE, HISTORY_SCHEMA, historyUrl } from "../js/config.js";
import { packHistory } from "../js/history-data.js";
import { simplifyLaunch } from "../js/normalize.js";
import { launchOutcome } from "../js/organizations.js";

// The start of the record: Launch Library's first entry is Sputnik 1.
const BEGINNING = "1957-01-01T00:00:00Z";

// What a past launch is worth remembering by. The names match the app's own
// launch shape, so the same code can classify, badge and describe both.
const FIELDS = [
  "id", "name", "net", "netPrecision", "missionType", "details",
  "statusId", "failReason",
  "providerId", "providerName", "providerAbbrev", "providerCountries", "agencies",
  "rocket", "rocketFamily", "orbitName", "orbitAbbrev",
  "padName", "location", "padCountry", "padLat", "padLon", "tzId",
  "image", "imageCredit", "webcast", "official"
];

const isEmpty = (value) =>
  value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0);

export function toHistoryRow(launch) {
  const row = {};
  for (const field of FIELDS) {
    if (!isEmpty(launch[field])) row[field] = launch[field];
  }
  return row;
}

// Launch Library lists a launch as previous once its time has passed, including
// one that was scrubbed and has not been given a new date yet. Only a launch
// with an outcome has happened.
function belongsInHistory(launch) {
  return Boolean(launch?.id) && launchOutcome(launch) !== "unknown" && Number.isFinite(Date.parse(launch.net));
}

const yearOf = (launch) => new Date(launch.net).getUTCFullYear();
const byDate = (a, b) => Date.parse(a.net) - Date.parse(b.net) || (a.id < b.id ? -1 : 1);

export async function readHistory(dir) {
  const rows = new Map();
  let index = {};
  let files = [];
  try {
    files = await readdir(dir);
  } catch {
    /* nothing collected yet */
  }
  for (const file of files) {
    if (file !== "index.json" && !/^\d{4}\.json$/.test(file)) continue;
    // Deliberately not caught. Treating a damaged year as an empty one would
    // write a handful of launches over the hundreds that were in it.
    const json = JSON.parse(await readFile(join(dir, file), "utf8"));
    if (file === "index.json") index = json;
    else for (const row of json.launches) rows.set(row.id, row);
  }
  return {
    rows,
    through: index.through || BEGINNING,
    complete: Boolean(index.complete),
    collectedAt: index.collectedAt || ""
  };
}

// A later record replaces an earlier one: outcomes and causes get corrected.
export function addLaunches(history, launches) {
  for (const launch of launches) {
    if (belongsInHistory(launch)) history.rows.set(launch.id, toHistoryRow(launch));
  }
}

// File the newest launches, then close any gap between them and what is already
// stored, in at most `maxRequests` requests. `through` only moves over ground
// that has been covered, so stopping early anywhere is safe.
export async function catchUp(history, { recent = [], maxRequests = 0, request, onPage = () => {} }) {
  addLaunches(history, recent);
  const dates = recent.map((l) => l.net).filter((net) => Number.isFinite(Date.parse(net)));
  dates.sort((a, b) => Date.parse(a) - Date.parse(b));

  const reaches = dates.length > 0 && Date.parse(dates[0]) <= Date.parse(history.through);
  if (reaches) {
    if (Date.parse(dates.at(-1)) > Date.parse(history.through)) history.through = dates.at(-1);
    history.complete = true;
    return history;
  }

  history.complete = false;
  for (let i = 0; i < maxRequests; i += 1) {
    const page = await request(historyUrl(history.through));
    const launches = (Array.isArray(page?.results) ? page.results : []).map(simplifyLaunch);
    // The launch at `through` is always there, so nothing at all is a bad answer
    // rather than the end of the list.
    if (launches.length === 0) throw new Error("Launch Library returned an empty page of history");
    addLaunches(history, launches);

    const last = launches.at(-1).net;
    const moved = Date.parse(last) > Date.parse(history.through);
    if (moved) history.through = last;
    history.complete = launches.length < FEED_PAGE_SIZE;
    await onPage(history);
    if (history.complete || !moved) break;
  }
  return history;
}

// Write only what differs, so a run that learned nothing changes no files.
async function writeIfChanged(path, body) {
  const current = await readFile(path, "utf8").catch(() => null);
  if (current === body) return false;
  await writeFile(path, body, "utf8");
  return true;
}

export async function writeHistory(dir, history) {
  if (history.rows.size === 0) return [];
  const years = new Map();
  for (const row of history.rows.values()) {
    const year = yearOf(row);
    if (!years.has(year)) years.set(year, []);
    years.get(year).push(row);
  }

  await mkdir(dir, { recursive: true });
  const written = [];
  const counts = [...years].sort(([a], [b]) => a - b);
  for (const [year, rows] of counts) {
    const lines = rows.sort(byDate).map((row) => JSON.stringify(row)).join(",\n");
    const body = `{"schema":${HISTORY_SCHEMA},"year":${year},"launches":[\n${lines}\n]}\n`;
    if (await writeIfChanged(join(dir, `${year}.json`), body)) written.push(`${year}.json`);
  }

  const index = {
    schema: HISTORY_SCHEMA,
    complete: history.complete,
    through: history.through,
    // When a run last used spare requests on this. Gone once it is complete.
    ...(history.collectedAt && !history.complete ? { collectedAt: history.collectedAt } : {}),
    total: history.rows.size,
    years: Object.fromEntries(counts.map(([year, rows]) => [year, rows.length]))
  };
  if (await writeIfChanged(join(dir, "index.json"), `${JSON.stringify(index, null, 2)}\n`)) written.push("index.json");
  if (await writeIfChanged(join(dir, "all.json"), packHistory(counts.flatMap(([, rows]) => rows), history))) written.push("all.json");
  return written;
}
