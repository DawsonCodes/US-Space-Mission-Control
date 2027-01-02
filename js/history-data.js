// The launch history in one file.
//
// data/history/ keeps every detail of every launch, a few megabytes in all. The
// history page lists, filters and counts launches by eight facts about each, so
// those are also written to all.json with the repeated names stored once. That is
// under a tenth of the size, and one request instead of seventy.
//
// The refresh script packs the file and the page unpacks it, both with this
// module. No DOM access.

import { HISTORY_SCHEMA, NASA_AGENCY_ID } from "./config.js";
import { netPrecisionKind } from "./net-precision.js";
import { isNASA, knownRocket, launchOutcome, launchSiteName, orgTags } from "./organizations.js";
import { countryName, providerOf } from "./providers.js";

export const RESULTS = ["success", "partial", "failure"];

// The first two blocks of a launch id. Enough to tell every launch apart, and to
// find the full record in its year's file.
export const launchKey = (launch) => String(launch.id).slice(0, 13);

// Launch Library names a launch "Rocket | Mission". The rocket is stored anyway.
const missionName = (name) => String(name || "").split(" | ").slice(1).join(" | ") || String(name || "");

// Names seen so far, in the order they turned up, so adding a launch at the end
// does not renumber the ones before it.
function dictionary() {
  const at = new Map();
  const list = [];
  return {
    list,
    add(entry) {
      const id = JSON.stringify(entry);
      if (!at.has(id)) at.set(id, list.push(entry) - 1);
      return at.get(id);
    }
  };
}

// `rows` are launches as they are stored in the year files, oldest first.
export function packHistory(rows, { complete = false, through = "" } = {}) {
  const providers = dictionary();
  const rockets = dictionary();
  const sites = dictionary();

  const launches = rows.map((row) => {
    const packed = [
      launchKey(row),
      missionName(row.name),
      Math.round(Date.parse(row.net) / 1000),
      providers.add([Number(row.providerId) || 0, row.providerName || "", row.providerAbbrev || "", row.providerCountries || []]),
      rockets.add([row.rocket || "", row.rocketFamily || ""]),
      sites.add(row.location || ""),
      RESULTS.indexOf(launchOutcome(row)),
      // Most launches need neither of these, so they are left off the end.
      isNASA(row) ? 1 : 0,
      netPrecisionKind(row) === "time" ? 0 : row.netPrecision
    ];
    while (packed.at(-1) === 0 && packed.length > 7) packed.pop();
    return packed;
  });

  const line = (list) => `[\n${list.map((entry) => JSON.stringify(entry)).join(",\n")}\n]`;
  // One launch to a line, so a commit that adds one is a one-line change.
  return (
    `{"schema":${HISTORY_SCHEMA},"complete":${Boolean(complete)},"through":${JSON.stringify(through)},\n` +
    `"providers":${line(providers.list)},\n"rockets":${line(rockets.list)},\n"sites":${line(sites.list)},\n` +
    `"launches":${line(launches)}}\n`
  );
}

// ---- Rockets ---------------------------------------------------------------
// There are hundreds of variants in the record. People look for a Titan or a
// Soyuz, not a Titan 34B or a Soyuz-U-PVB.
const LINES = [
  [/^falcon 1\b/i, () => "Falcon 1"],
  [/^delta (ii|iii|iv)\b/i, (m) => `Delta ${m[1].toUpperCase()}`],
  [/^saturn (i|ib|v)\b/i, (m) => `Saturn ${m[1].toUpperCase()}`],
  [/^ariane (\d)/i, (m) => `Ariane ${m[1]}`],
  [/^long march (\d+)/i, (m) => `Long March ${m[1]}`],
  [/^(h-i{1,2}[ab]?)\b/i, (m) => m[1].toUpperCase()],
  [/^juno[ -]?(ii?)\b/i, (m) => `Juno ${m[1].toUpperCase()}`],
  [/^mu-|^m-[v\d]/i, () => "Mu"],
  [/x-15$/i, () => "X-15"]
];

export function rocketLine(rocket, family = "") {
  const name = String(rocket || "").trim();
  if (!name || /^unknown/i.test(name)) return "";
  for (const [pattern, label] of LINES) {
    const match = pattern.exec(name);
    if (match) return label(match);
  }
  const known = knownRocket(name);
  if (known) return known;
  // "Proton / UR-500" and "Thor" are families their rockets are named after.
  // "R-7" is not a name anyone uses for a Molniya.
  const names = String(family || "").split(" / ").map((part) => part.trim()).filter(Boolean);
  if (names.some((part) => name.toLowerCase().includes(part.toLowerCase()))) return names[0];
  // Otherwise the words before the variant: "Feng Bao 1", "Molniya-M 2BL".
  const words = /^[a-z][a-z']{2,}(?:[ -][a-z]{2,})*/i.exec(name);
  return words ? words[0] : name;
}

// ---- Words ---------------------------------------------------------------------

export const number = new Intl.NumberFormat("en-US");
export const monthFormat = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
export const launchCount = (n) => `${number.format(n)} ${n === 1 ? "launch" : "launches"}`;

// The abbreviation Launch Library gives an organization that closed decades ago
// means little now, so its name is written out where it fits.
export function providerLabel(provider) {
  if (!provider) return "Provider not listed";
  return provider.key.startsWith("p-") && provider.full.length <= 34 ? provider.full : provider.name;
}

// A whole percentage that only says 100 when nothing failed, and 0 when nothing worked.
export function successRate(success, count) {
  if (!count || !success) return 0;
  return success === count ? 100 : Math.min(99, Math.max(1, Math.round((success / count) * 100)));
}

// ---- Unpacking ---------------------------------------------------------------

const slug = (text) =>
  String(text).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Launch Library files Soviet launches under Russia.
export const historyCountry = (code) => (code === "RU" ? "Russia and Soviet Union" : countryName(code));

export const plainText = (text) => String(text).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function unpackHistory(json) {
  if (json?.schema !== HISTORY_SCHEMA || !Array.isArray(json.launches)) throw new Error("Unreadable launch history");

  // Worked out once for each name instead of once for each launch.
  const providers = json.providers.map(([id, name, abbrev, countries]) =>
    providerOf({ providerId: id, providerName: name, providerAbbrev: abbrev, providerCountries: countries })
  );
  const rockets = json.rockets.map(([name, family]) => {
    const line = rocketLine(name, family);
    return { name, line: line || "Not listed", key: slug(line) || "unknown" };
  });
  const sites = json.sites.map((location) => launchSiteName({ location }));

  return {
    complete: Boolean(json.complete),
    through: json.through || "",
    launches: json.launches.map(([key, mission, seconds, p, r, s, result, nasa = 0, netPrecision = ""]) => {
      const provider = providers[p];
      const rocket = rockets[r];
      const time = seconds * 1000;
      const net = new Date(time).toISOString();
      const country = provider?.country || "";
      return {
        key,
        mission,
        net,
        time,
        netPrecision,
        year: net.slice(0, 4),
        provider,
        country,
        // A NASA mission counts under NASA and under whoever flew it.
        tags: orgTags({ providerId: provider?.id, providerName: provider?.full, agencies: nasa ? [{ id: NASA_AGENCY_ID }] : [] }),
        rocket: rocket.name,
        rocketLine: rocket.line,
        rocketKey: rocket.key,
        site: sites[s],
        result: RESULTS[result] || "unknown",
        text: plainText(
          [mission, rocket.name, rocket.line, provider?.name, provider?.full, historyCountry(country), sites[s], json.sites[s], nasa ? "NASA" : ""].join(" ")
        )
      };
    })
  };
}
