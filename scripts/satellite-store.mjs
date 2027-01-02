// Turns CelesTrak's published lists into the two files the Earth page reads. Nothing
// in here talks to the network; fetch-satellites.mjs does that.

import { groupOf, packSatellites } from "../js/satellite-data.js";
import { createOrbit, DAY_MS, positionAt } from "../js/orbit.js";

// The plain CSV CelesTrak serves: no quotes and no commas inside a value.
export function parseCsv(text) {
  const [head, ...lines] = String(text).trim().split(/\r?\n/);
  const keys = head.split(",");
  return lines.map((line) => {
    const cells = line.split(",");
    return Object.fromEntries(keys.map((key, i) => [key, cells[i] ?? ""]));
  });
}

const parseTime = (text) => Date.parse(/Z$/.test(text) ? text : `${text}Z`);

export function toSatellite(row, catalog) {
  const id = Number(row.NORAD_CAT_ID);
  const known = catalog.get(id);
  const launched = Date.parse(known?.LAUNCH_DATE || "");
  const satellite = {
    id,
    name: row.OBJECT_NAME.trim(),
    owner: known?.OWNER || "TBD",
    launched: Number.isNaN(launched) ? null : Math.round(launched / DAY_MS),
    epoch: parseTime(row.EPOCH),
    inclination: Number(row.INCLINATION),
    node: Number(row.RA_OF_ASC_NODE),
    perigee: Number(row.ARG_OF_PERICENTER),
    anomaly: Number(row.MEAN_ANOMALY),
    eccentricity: Number(row.ECCENTRICITY),
    motion: Number(row.MEAN_MOTION),
    drag: Number(row.BSTAR) || 0
  };
  const numbers = [id, satellite.epoch, satellite.inclination, satellite.node, satellite.perigee, satellite.anomaly, satellite.eccentricity, satellite.motion];
  return numbers.every(Number.isFinite) && id > 0 && satellite.motion > 0 && satellite.eccentricity < 1 ? satellite : null;
}

// Parts of the two stations that are listed on their own.
const MODULES = /^(POISK|ISS \((?!ZARYA)|CSS \((?!TIANHE)|ISS DEB)/;
const STATION_IDS = [25544, 48274];
const DOCKED_KM = 60;

// A docked spacecraft has the station's orbit, so it would be a second dot on top of
// it. Its name goes on the station instead.
export function foldDocked(satellites, time) {
  const at = (s) => positionAt(createOrbit(s), time);
  const stations = satellites.filter((s) => STATION_IDS.includes(s.id)).map((s) => ({ ...s, docked: [], at: at(s) }));
  const kept = [];
  for (const s of satellites) {
    if (STATION_IDS.includes(s.id)) continue;
    if (MODULES.test(s.name)) continue;
    if (s.group === "station") {
      const p = at(s);
      const host = stations.find((h) => Math.hypot(h.at.x - p.x, h.at.y - p.y, h.at.z - p.z) < DOCKED_KM);
      if (host) {
        host.docked.push(s.name);
        continue;
      }
    }
    kept.push(s);
  }
  return [...stations.map(({ at: _, ...s }) => s), ...kept];
}

// The GNSS list uses the names people know. Russia's are listed as Cosmos there too.
function navigationName(row) {
  const glonass = /^(COSMOS \d+) \((\d+)\)$/.exec(row.OBJECT_NAME.trim());
  return glonass ? `GLONASS ${glonass[2]} (${glonass[1]})` : row.OBJECT_NAME.trim().replace(/\s+/g, " ");
}

const NETWORKS = /^(STARLINK|ONEWEB|KUIPER|QIANFAN|HULIANWANG)/;

// Everything on the page, in two lists: the big internet networks, which are 13,000 of
// the 17,000 satellites and only need to look right, and all the others.
export function buildSatellites({ active, catalog, groups }, time) {
  const byId = new Map(catalog.map((row) => [Number(row.NORAD_CAT_ID), row]));
  const lists = Object.fromEntries(Object.entries(groups).map(([key, rows]) => [key, new Set(rows.map((r) => Number(r.NORAD_CAT_ID)))]));
  const navigation = new Map((groups.gnss || []).map((row) => [Number(row.NORAD_CAT_ID), navigationName(row)]));
  const seen = new Set();
  const satellites = [];
  for (const row of active) {
    const satellite = toSatellite(row, byId);
    if (!satellite || seen.has(satellite.id)) continue;
    seen.add(satellite.id);
    satellite.name = navigation.get(satellite.id) || satellite.name;
    satellite.group = groupOf({ ...satellite, period: 1440 / satellite.motion }, lists);
    satellites.push(satellite);
  }
  const all = foldDocked(satellites, time);
  return { main: all.filter((s) => !NETWORKS.test(s.name)), networks: all.filter((s) => NETWORKS.test(s.name)) };
}

// One satellite a line would be 17,000 lines of diff a day, so a column is a line.
export function serialize(list, { updated, precision }) {
  const file = packSatellites(list, { updated, precision });
  return `{\n${Object.entries(file).map(([key, value]) => `${JSON.stringify(key)}:${JSON.stringify(value)}`).join(",\n")}\n}\n`;
}
