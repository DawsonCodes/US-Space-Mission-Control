// Who launches rockets: a short name, a home country and a colour for each
// provider, keyed by Launch Library's own id.
//
// The list below covers everyone flying now and the biggest of the past. A
// provider that is not on it, a new company or one that stopped decades ago, still gets a name and a country from
// its launch record and a colour worked out from its id, so nothing has to be
// added here before it appears on the dashboard.

// id, key, short name, home country, colour, and the full name where it differs.
// The colours are spaced apart in OKLab, widest for whoever flies most.
const LIST = [
  [121, "spacex", "SpaceX", "US", "#5aa0ff"],
  [124, "ula", "ULA", "US", "#b69bff", "United Launch Alliance"],
  [147, "rocket-lab", "Rocket Lab", "US", "#51d8a8"],
  [115, "arianespace", "Arianespace", "FR", "#1de4f4"],
  [141, "blue-origin", "Blue Origin", "US", "#ffcf5c"],
  [44, "nasa", "NASA", "US", "#ff7a90", "National Aeronautics and Space Administration"],
  [159, "avio", "Avio", "IT", "#9bcb33"],
  [265, "firefly", "Firefly", "US", "#ff8a4c", "Firefly Aerospace"],
  [31, "isro", "ISRO", "IN", "#c68206", "Indian Space Research Organization"],
  [98, "mhi", "MHI", "JP", "#dba8ad", "Mitsubishi Heavy Industries"],
  [1046, "isar", "Isar Aerospace", "DE", "#a473ee"],
  [88, "casc", "CASC", "CN", "#eb5a67", "China Aerospace Science and Technology Corporation"],
  [266, "relativity", "Relativity Space", "US", "#fd86e3"],
  [63, "roscosmos", "Roscosmos", "RU", "#92bbea", "Russian Federal Space Agency"],
  [37, "jaxa", "JAXA", "JP", "#829bce", "Japan Aerospace Exploration Agency"],
  [1066, "hyimpulse", "HyImpulse", "DE", "#d7d209"],
  [1051, "pld-space", "PLD Space", "ES", "#e66700", "Payload Aerospace S.L."],
  [41, "kari", "KARI", "KR", "#22bef3", "Korea Aerospace Research Institute"],
  [1103, "maiaspace", "MaiaSpace", "FR", "#2fbda7"],
  [27, "esa", "ESA", "EU", "#b1daf8", "European Space Agency"],
  [1040, "cas-space", "CAS Space", "CN", "#c87974"],
  [194, "expace", "ExPace", "CN", "#f9c7b9"],
  [272, "china-rocket", "China Rocket", "CN", "#fa96a3", "China Rocket Co. Ltd."],
  [193, "russian-space-forces", "Russian Space Forces", "RU", "#65d467"],
  [1083, "space-one", "Space One", "JP", "#e175d9"],
  [285, "astra", "Astra", "US", "#ee87bd", "Astra Space"],
  [1048, "stoke", "Stoke Space", "US", "#efa464"],
  [188, "gilmour", "Gilmour Space", "AU", "#dab33a", "Gilmour Space Technologies"],
  [1099, "skyroot", "Skyroot", "IN", "#e194f9", "Skyroot Aerospace"],
  [257, "northrop-grumman", "Northrop Grumman", "US", "#4d98d7", "Northrop Grumman Space Systems"],
  [1098, "innospace", "Innospace", "KR", "#5fc9db"],
  [1080, "orienspace", "Orienspace", "CN", "#da8f72", "Orienspace Technology"],
  [1002, "interstellar", "Interstellar", "JP", "#da8a9b", "Interstellar Technologies"],
  [1042, "skyrora", "Skyrora", "GB", "#aba6de"],
  [274, "i-space", "i-Space", "CN", "#f87966"],
  [1045, "rfa", "RFA", "DE", "#78bb2f", "Rocket Factory Augsburg"],
  [1079, "add", "ADD", "KR", "#81bab8", "Agency for Defense Development"],
  [1102, "deep-blue", "Deep Blue", "CN", "#24abd0", "Deep Blue Aerospace"],
  [1100, "latitude", "Latitude", "FR", "#8d8cfb"],
  [1024, "virgin-galactic", "Virgin Galactic", "US", "#ca7ff5"],
  [46, "cnes", "CNES", "FR", "#c2c5fe", "National Center of Space Research"],
  [1033, "orbex", "Orbex", "GB", "#1eeea6"],
  // Nothing scheduled any more, but most of the launch history.
  [66, "soviet", "Soviet Space Program", "RU", "#cb4cd9"],
  [161, "us-air-force", "US Air Force", "US", "#eb52a6", "United States Air Force"],
  [96, "khrunichev", "Khrunichev", "RU", "#abeb81", "Khrunichev State Research and Production Space Center"],
  [100, "orbital-sciences", "Orbital Sciences", "US", "#c76d9f", "Orbital Sciences Corporation"],
  [118, "ils", "ILS", "US", "#81ebcb", "International Launch Services"]
];

const LISTED = LIST.map(([id, key, name, country, color, full = name]) =>
  Object.freeze({ id, key, name, full, country, color })
);

// Both grow as launches bring in providers that are not listed.
const byId = new Map(LISTED.map((p) => [p.id, p]));
const byKey = new Map(LISTED.map((p) => [p.key, p]));

// Launch Library names a multinational agency by listing every member state.
// Calling ESA "from" twenty-three countries helps nobody.
const MANY_COUNTRIES = 3;
const MULTINATIONAL = "EU";

// Longest name that still fits a badge on a phone-width card.
const MAX_NAME = 26;

function shortName(name, abbrev) {
  if (name.length <= MAX_NAME) return name;
  // Some carry their usual name in brackets at the end. For the rest the
  // published abbreviation is the one people know.
  return /\(([^)]+)\)$/.exec(name)?.[1] || abbrev || name;
}

// Stepping round the wheel by the golden angle keeps neighbouring ids apart.
function colorFromId(id) {
  const hue = (id * 137.508) % 360;
  const channel = (n) => {
    const k = (n + hue / 30) % 12;
    const value = 0.72 - 0.2 * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255).toString(16).padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

// The provider flying a launch, or null when nobody has been chosen yet.
export function providerOf(launch) {
  const id = Number(launch?.providerId) || 0;
  if (byId.has(id)) return byId.get(id);

  const name = String(launch?.providerName || launch?.provider || "").trim();
  if (!name || /^unknown$/i.test(name)) return null;

  // Sample data and very old saved missions carry a name and no id. With an id
  // the name is not consulted: it would only mistake one company for another.
  const lower = name.toLowerCase();
  const named = id ? null : LISTED.find(
    (p) => p.name === name || p.full.toLowerCase() === lower || (p.name.length > 4 && lower.includes(p.name.toLowerCase()))
  );
  if (named) return named;

  const countries = Array.isArray(launch.providerCountries) ? launch.providerCountries : [];
  const key = id ? `p-${id}` : `n-${lower.replace(/[^a-z0-9]+/g, "-").slice(0, 32)}`;
  const provider = Object.freeze({
    id,
    key,
    name: shortName(name, launch.providerAbbrev),
    full: name,
    country: countries.length > MANY_COUNTRIES ? MULTINATIONAL : countries[0] || "",
    color: colorFromId(id || lower.length * 7)
  });
  if (id) byId.set(id, provider);
  byKey.set(key, provider);
  return provider;
}

export const providerByKey = (key) => byKey.get(key) || null;

// ---- Countries -----------------------------------------------------------

const COUNTRY_KEY = /^country-([a-z]{2})$/;

let regionNames = null;

export function countryName(code) {
  if (!code) return "";
  if (code === MULTINATIONAL) return "Europe";
  try {
    regionNames ??= new Intl.DisplayNames(["en"], { type: "region" });
    return regionNames.of(code) || code;
  } catch {
    return code;
  }
}

export const countryKey = (code) => `country-${code.toLowerCase()}`;

// "country-fr" -> "FR", anything else -> "".
export const countryFromKey = (key) => COUNTRY_KEY.exec(key)?.[1].toUpperCase() || "";

// How many actual countries are in a list of totals, leaving out "Europe".
export const countCountries = (totals) =>
  totals.filter((t) => t.key !== countryKey(MULTINATIONAL)).length;

// ---- Names and colours by key ----------------------------------------------

// What to call a tab or filter, or "" for a key nothing is known about.
export function orgName(key) {
  if (key === "all") return "All launches";
  const code = countryFromKey(key);
  return code ? countryName(code) : byKey.get(key)?.name || "";
}

// The colour as CSS. A colour picked in the customizer is set on :root under the
// same name, so changing one restyles everything without rendering again.
export function orgColor(key) {
  const provider = byKey.get(key);
  return provider ? `var(--org-${key}, ${provider.color})` : "var(--org-all)";
}

// ---- Totals --------------------------------------------------------------

// Every provider with launches, busiest first. `tagsOf` says which keys a launch
// counts under, because a NASA mission belongs to NASA and to whoever flies it.
export function providerTotals(launches, tagsOf) {
  const totals = new Map();
  for (const launch of launches) {
    for (const key of tagsOf(launch)) totals.set(key, (totals.get(key) || 0) + 1);
  }
  return [...totals]
    .map(([key, count]) => ({ ...byKey.get(key), count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

// Every country with launches, busiest first, each with its own providers. Here
// a launch counts once, under whoever flies it, so these add up.
export function countryTotals(launches) {
  const totals = new Map();
  for (const launch of launches) {
    const provider = providerOf(launch);
    if (!provider?.country) continue;
    const entry = totals.get(provider.country) || { count: 0, providers: new Map() };
    entry.count += 1;
    entry.providers.set(provider.key, (entry.providers.get(provider.key) || 0) + 1);
    totals.set(provider.country, entry);
  }
  return [...totals]
    .map(([code, { count, providers }]) => ({
      key: countryKey(code),
      name: countryName(code),
      count,
      providers: [...providers]
        .map(([key, n]) => ({ ...byKey.get(key), count: n }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
