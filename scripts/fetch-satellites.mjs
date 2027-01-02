// Collects the orbits of every active satellite for the Earth page.
//
// Run by .github/workflows/refresh-data.yml after the launches. CelesTrak asks people
// to download a list no more often than it changes, so this looks at how old the
// published files are first and usually has nothing to do. A failure here keeps the
// files that are already published: an orbit a few days old still looks right.
//
// Plain Node 22, no dependencies, no API key. Run it locally with:
//   node scripts/fetch-satellites.mjs

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { log, sleep } from "./launch-library.mjs";
import { buildSatellites, parseCsv, serialize } from "./satellite-store.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(process.env.USMC_DATA_DIR ? resolve(process.env.USMC_DATA_DIR) : resolve(ROOT, "data"), "satellites");
const SOURCE = process.env.USMC_CELESTRAK || "https://celestrak.org";
const GAP_MS = Number(process.env.USMC_REQUEST_GAP_MS ?? 1500);

const HOUR = 3600000;
// The networks are most of the satellites and change slowly enough to be collected less
// often, which keeps the repository small.
const FILES = [
  { key: "main", path: resolve(OUT, "main.json"), every: 20 * HOUR, precision: "fine", least: 1500 },
  { key: "networks", path: resolve(OUT, "networks.json"), every: 92 * HOUR, precision: "coarse", least: 5000 }
];
const GROUPS = ["stations", "gnss", "weather", "resource", "science", "military", "geo"];

async function text(path) {
  const response = await fetch(`${SOURCE}${path}`, { headers: { "User-Agent": "launch-data-refresh" }, signal: AbortSignal.timeout(60000) });
  const body = await response.text();
  if (!response.ok || !/NORAD_CAT_ID/.test(body.slice(0, 400))) throw new Error(`${path}: ${response.status} ${body.slice(0, 120)}`);
  await sleep(GAP_MS);
  return parseCsv(body);
}

async function age(path) {
  try {
    return Date.now() - Date.parse(JSON.parse(await readFile(path, "utf8")).updated);
  } catch {
    return Infinity;
  }
}

async function main() {
  const due = [];
  for (const file of FILES) if (!((await age(file.path)) < file.every)) due.push(file);
  if (due.length === 0) return log("satellites: published files are recent, nothing to fetch");

  const active = await text("/NORAD/elements/gp.php?GROUP=active&FORMAT=csv");
  const catalog = await text("/satcat/records.php?GROUP=active&FORMAT=csv");
  const groups = {};
  for (const group of GROUPS) groups[group] = await text(`/NORAD/elements/gp.php?GROUP=${group}&FORMAT=csv`);

  const time = Date.now();
  const built = buildSatellites({ active, catalog, groups }, time);
  await mkdir(OUT, { recursive: true });
  for (const { key, path, precision, least } of due) {
    const list = built[key];
    if (list.length < least) {
      log(`satellites: only ${list.length} for ${key}.json, keeping the published file`);
      continue;
    }
    await writeFile(path, serialize(list, { updated: new Date(time).toISOString(), precision }));
    log(`satellites: ${list.length} in ${key}.json`);
  }
}

// The launches matter more than this, so a problem here never fails the run.
main().catch((error) => log(`satellites: kept the published files (${error.message})`));
