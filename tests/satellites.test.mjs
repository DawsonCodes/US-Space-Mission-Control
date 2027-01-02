// The satellite files: groups, names, search, packing, and the script that collects
// them, run against a stand-in for CelesTrak.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { GROUP_INDEX, groupOf, HIGHLIGHTS, operatorOf, orbitOf, ownerName, packSatellites, POPULAR, SATELLITE_GROUPS, satelliteName, searchSatellites, unpackSatellites } from "../js/satellite-data.js";
import { buildSatellites, foldDocked, parseCsv, serialize, toSatellite } from "../scripts/satellite-store.mjs";
import { positionAt } from "../js/orbit.js";

let failures = 0;
const check = async (label, fn) => {
  try { await fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};

const EPOCH = Date.UTC(2027, 0, 2);
const satellite = (id, name, over = {}) => ({
  id, name, group: "other", owner: "US", launched: 10000, epoch: EPOCH + id * 1000,
  inclination: 51.6312, node: 120.1234, perigee: 40.5, anomaly: 200.25, eccentricity: 0.0006123, motion: 15.49123456, drag: 0.00012, ...over
});

await check("the families everybody knows land in their group", () => {
  const cases = {
    "STARLINK-1008": "starlink", "ONEWEB-0012": "internet", "KUIPER-00096": "internet", "GPS BIIF-3  (PRN 24)": "navigation",
    "NOAA 20 (JPSS-1)": "earth", "FLOCK 4BE-32": "earth", HST: "science", "USA 326": "military", "IRIDIUM 106": "comms", "SWISSCUBE": "other"
  };
  for (const [name, group] of Object.entries(cases)) assert.equal(groupOf({ id: 1, name, period: 100 }), group, name);
  assert.equal(groupOf({ id: 7, name: "SES-18", period: 1436 }, { gnss: new Set([7]) }), "comms", "a broadcaster carrying a navigation signal");
  assert.equal(groupOf({ id: 7, name: "SOMETHING NEW", period: 100 }, { weather: new Set([7]) }), "earth");
});

await check("names read like names", () => {
  assert.equal(satelliteName("ISS (ZARYA)"), "International Space Station");
  assert.equal(satelliteName("STARLINK-30421"), "Starlink 30421");
  assert.equal(satelliteName("KUIPER-00096"), "Amazon Leo 96");
  assert.equal(satelliteName("LANDSAT 9"), "Landsat 9");
  assert.equal(satelliteName("CREW DRAGON 13"), "Crew Dragon 13");
  assert.equal(satelliteName("GOES 19"), "GOES 19");
  assert.equal(operatorOf({ name: "STARLINK-1", group: "starlink", owner: "US" }), "SpaceX");
  assert.equal(ownerName("PRC"), "China");
  assert.equal(ownerName("??"), "Not listed");
});

await check("packing keeps every number to the precision it needs", () => {
  const list = [satellite(300, "B", { docked: ["SOYUZ-MS 29"] }), satellite(5, "A", { launched: null, owner: "PRC", group: "science" })];
  const [a, b] = unpackSatellites(JSON.parse(serialize(list, { updated: "2027-01-02T00:00:00Z", precision: "fine" })));
  assert.deepEqual([a.id, a.name, a.group, a.owner, a.launched], [5, "A", "science", "PRC", null]);
  assert.deepEqual([b.id, b.docked], [300, ["SOYUZ-MS 29"]]);
  assert.equal(b.launched.toISOString().slice(0, 10), "1997-05-19");
  for (const key of ["inclination", "node", "perigee", "anomaly"]) assert.ok(Math.abs(b[key] - list[0][key]) < 6e-5, key);
  assert.ok(Math.abs(b.motion - list[0].motion) < 6e-9);
  assert.equal(b.epoch, list[0].epoch);
  assert.throws(() => unpackSatellites({ schema: 99, id: [] }), /known format/);
  assert.ok(packSatellites(list, { updated: "" }).name.length === 2);
});

await check("the smaller precision moves a satellite by less than a dot", () => {
  const s = satellite(44000, "STARLINK-1", { motion: 15.06391234 });
  const [fine] = unpackSatellites(JSON.parse(serialize([s], { updated: "", precision: "fine" })));
  const [coarse] = unpackSatellites(JSON.parse(serialize([s], { updated: "", precision: "coarse" })));
  const later = EPOCH + 4 * 86400000;
  const a = positionAt(orbitOf(fine), later);
  const b = positionAt(orbitOf(coarse), later);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 3, "more than 3 km apart after four days");
});

await check("spacecraft docked at a station are named on it, not drawn twice", () => {
  const iss = satellite(25544, "ISS (ZARYA)", { group: "station", epoch: EPOCH });
  const same = (id, name) => satellite(id, name, { group: "station", epoch: EPOCH });
  const list = foldDocked(
    [iss, same(1, "SOYUZ-MS 29"), same(2, "ISS (NAUKA)"), same(3, "ISS DEB"), satellite(4, "DRAGON ALONE", { group: "station", anomaly: 20, epoch: EPOCH })],
    EPOCH
  );
  assert.deepEqual(list.map((s) => s.name), ["ISS (ZARYA)", "DRAGON ALONE"]);
  assert.deepEqual(list[0].docked, ["SOYUZ-MS 29"]);
});

await check("the start of a name beats the middle of one", () => {
  const list = [satellite(1, "LEMUR-2-HUBBLE-4"), satellite(2, "HST"), satellite(3, "HUBBLE 6"), satellite(25544, "ISS (ZARYA)", { group: "station" })];
  assert.deepEqual(searchSatellites(list, "hubble").map((s) => s.id).sort(), [1, 2, 3]);
  assert.equal(searchSatellites(list, "hubble").at(-1).id, 1);
  assert.equal(searchSatellites(list, "iss")[0].id, 25544);
  assert.equal(searchSatellites(list, "25544")[0].id, 25544);
  assert.deepEqual(searchSatellites(list, "  "), []);
});

await check("a row that makes no sense is left out", () => {
  const row = { OBJECT_NAME: "X", NORAD_CAT_ID: "12", EPOCH: "2027-01-02T00:00:00.000000", INCLINATION: "50", RA_OF_ASC_NODE: "1", ARG_OF_PERICENTER: "2", MEAN_ANOMALY: "3", ECCENTRICITY: ".001", MEAN_MOTION: "15", BSTAR: "0" };
  assert.ok(toSatellite(row, new Map()));
  assert.equal(toSatellite({ ...row, MEAN_MOTION: "" }, new Map()), null);
  assert.equal(toSatellite({ ...row, EPOCH: "soon" }, new Map()), null);
});

await check("the published files are complete and every group has a color", () => {
  const all = ["main", "networks"].flatMap((name) => unpackSatellites(JSON.parse(readFileSync(`data/satellites/${name}.json`, "utf8"))));
  assert.ok(all.length > 12000, `only ${all.length}`);
  assert.equal(new Set(all.map((s) => s.id)).size, all.length, "a satellite is listed twice");
  const ids = new Set(all.map((s) => s.id));
  for (const id of [25544, 48274, 20580]) assert.ok(ids.has(id), `${id} is missing`);
  for (const id of POPULAR) assert.ok(HIGHLIGHTS[id], `${id} has no description`);
  for (const group of SATELLITE_GROUPS) assert.match(group.color, /^#[0-9a-f]{6}$/);
  assert.equal(GROUP_INDEX.station, 0);
  const now = all[0].epoch;
  for (const s of all.slice(0, 400)) assert.ok(Number.isFinite(positionAt(orbitOf(s), now).x), s.name);
});

// ---- The script itself ------------------------------------------------------------

const HEAD = "OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT";
const line = (id, name) => `${name},2020-001A,2027-01-02T00:00:00.000000,15.1,.0002,53.05,${id % 360},90,${(id * 7) % 360},0,U,${id},999,1,.0001,0,0`;
const rows = [line(25544, "ISS (ZARYA)")];
for (let i = 0; i < 1600; i += 1) rows.push(line(30000 + i, `THING ${i}`));
for (let i = 0; i < 5200; i += 1) rows.push(line(50000 + i, `STARLINK-${i}`));
const active = [HEAD, ...rows].join("\r\n");
const catalog = ["OBJECT_NAME,OBJECT_ID,NORAD_CAT_ID,OBJECT_TYPE,OPS_STATUS_CODE,OWNER,LAUNCH_DATE", "ISS (ZARYA),1998-067A,25544,PAY,+,ISS,1998-11-20"].join("\r\n");

let asked = [];
let broken = false;
const server = createServer((request, response) => {
  asked.push(request.url);
  if (broken) {
    response.writeHead(403);
    return response.end("blocked");
  }
  return response.end(request.url.startsWith("/satcat") ? catalog : /GROUP=(active|stations)/.test(request.url) ? active : `${HEAD}\r\n`);
});
await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
const dir = await mkdtemp(join(tmpdir(), "satellites-"));
const run = () =>
  new Promise((resolve, reject) => {
    execFile(process.execPath, ["scripts/fetch-satellites.mjs"], {
      env: { ...process.env, USMC_DATA_DIR: dir, USMC_REQUEST_GAP_MS: "0", USMC_CELESTRAK: `http://127.0.0.1:${server.address().port}` }
    }, (error, out) => (error ? reject(error) : resolve(out)));
  });
const read = (name) => readFile(join(dir, "satellites", `${name}.json`), "utf8");

await check("the script writes both files, and then leaves CelesTrak alone", async () => {
  await run();
  const main = unpackSatellites(JSON.parse(await read("main")));
  assert.equal(main.length, 1601);
  assert.equal(main.find((s) => s.id === 25544).launched.getUTCFullYear(), 1998);
  assert.equal(JSON.parse(await read("networks")).id.length, 5200);
  assert.equal(asked.length, 9);
  asked = [];
  assert.match(await run(), /nothing to fetch/);
  assert.equal(asked.length, 0);
});

await check("only the file that is old is replaced, and a failure replaces nothing", async () => {
  const path = join(dir, "satellites", "main.json");
  const old = { ...JSON.parse(await read("main")), updated: new Date(Date.now() - 26 * 3600000).toISOString() };
  await mkdir(join(dir, "satellites"), { recursive: true });
  await writeFile(path, JSON.stringify(old));
  const networks = await read("networks");
  broken = true;
  assert.match(await run(), /kept the published files/);
  assert.equal(JSON.parse(await read("main")).updated, old.updated);
  broken = false;
  await run();
  assert.notEqual(JSON.parse(await read("main")).updated, old.updated);
  assert.equal(await read("networks"), networks);
});

server.close();
await rm(dir, { recursive: true, force: true });

await check("the workflow cannot lose the launches over the satellites", () => {
  const workflow = readFileSync(".github/workflows/refresh-data.yml", "utf8");
  const step = /- name: Fetch satellite orbits[\s\S]*?run: node scripts\/fetch-satellites\.mjs/.exec(workflow)?.[0] || "";
  assert.match(step, /continue-on-error: true/);
  assert.ok(workflow.indexOf("fetch-data.mjs") < workflow.indexOf("fetch-satellites.mjs"));
});

await check("nothing else is built from the lists by mistake", () => {
  const built = buildSatellites({ active: parseCsv(active), catalog: parseCsv(catalog), groups: {} }, EPOCH);
  assert.equal(built.main.length + built.networks.length, rows.length);
});

if (failures > 0) { console.error(`\n${failures} satellite check(s) failed.`); process.exit(1); }
console.log("\nSatellite checks passed.");
