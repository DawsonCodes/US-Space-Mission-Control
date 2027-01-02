// The satellites: what the published files hold, which group each one is in, what to
// call it and how to find it. No page and no drawing in here, so the script that
// collects the files uses it as well.

import { createOrbit, DAY_MS } from "./orbit.js";

export const SATELLITE_SCHEMA = 1;

// ---- Groups ------------------------------------------------------------------

// The order is the order of the list on the page, and the number in the files.
export const SATELLITE_GROUPS = [
  { key: "station", label: "Space stations", color: "#ffffff", size: 9 },
  { key: "starlink", label: "Starlink", color: "#5b8def", size: 2.1 },
  { key: "internet", label: "Other internet", color: "#2bc4c4", size: 2.5 },
  { key: "navigation", label: "Navigation", color: "#5ed36a", size: 4.2 },
  { key: "comms", label: "Communications", color: "#f0a13a", size: 3 },
  { key: "earth", label: "Earth and weather", color: "#c9e265", size: 3 },
  { key: "science", label: "Science", color: "#f27ad0", size: 4.6 },
  { key: "military", label: "Military", color: "#f0605f", size: 3 },
  { key: "other", label: "Other", color: "#a7afbd", size: 2.5 }
];

export const GROUP_INDEX = Object.fromEntries(SATELLITE_GROUPS.map((g, i) => [g.key, i]));

const STARLINK = /^STARLINK/;
const INTERNET = /^(ONEWEB|KUIPER|LEO[- ]?\d|QIANFAN|HULIANWANG|RASSVET|SPACEMOBILE|BLUEBIRD|BLUEWALKER|LYNK)/;
const STATION = /^(ISS|CSS|POISK|SOYUZ|PROGRESS|SHENZHOU|TIANZHOU|CREW DRAGON|CARGO DRAGON|DRAGON C|CYGNUS|HTV|STARLINER|DREAM CHASER|HAVEN)/;
const NAVIGATION = /^(NAVSTAR|GPS |BEIDOU|GALILEO|GSAT0|CENTISPACE|IRNSS|NVS-|QZS)/;
const SCIENCE = /^(HST|CXO|XMM|FGRST|SWIFT|NUSTAR|TESS|IXPE|XRISM|SPHEREX|EUCLID|IRIS|SDO|HINODE|CHEOPS|EINSTEIN PROBE|SVOM|ASTROSAT|HXMT|DAMPE|SMILE|PUNCH|THEMIS|MMS \d|SWARM|PROBA|LAGEOS|LARES|TIMED|PSYCHE|EZIE|STARLING|AGILE|INTEGRAL|CLUSTER|TRACERS|CSES|ASO-S|KUAFU|XPOSAT)/;
const EARTH =
  /^(FLOCK|SKYSAT|PELICAN|TANAGER|LEMUR|GAOFEN|JILIN|ICEYE|CAPELLA|UMBRA|YAOGAN|TIANHUI|SUPERVIEW|PIESAT|TIANMU|YUNYAO|YUNHAI|GLOBAL-|BRO-|NUSAT|GHGSAT|IRIDE|HAWK|STRIX|QPS|GRUS|TOMORROW|GNOMES|HAIYANG|FORMOSAT|KANOPUS|ZHUHAI|OVS|FOREST|FIRESAT|WILDFIRE|LANDSAT|SENTINEL|TERRA |AQUA|AURA|WORLDVIEW|LEGION|PLEIADES|SPOT|KOMPSAT|ARIRANG|NEONSAT|KORSAT|CARTOSAT|RISAT|EOS-|RCM|RADARSAT|SAOCOM|COSMO-|CSG|PAZ|TERRASAR|TANDEM|ALOS|GOSAT|RESURS|METEOR|ELEKTRO|ARKTIKA|METOP|NOAA|JPSS|SUOMI|GOES|HIMAWARI|FENGYUN|INSAT|CYGFM|NINGXIA|GEESAT|BALKAN|ZORKIY|SITRO|HJ-|HUANJING|ZIYUAN|CBERS|AMAZONIA|DMC|TAIJING|AETHER|PRISMA|ENMAP|SMAP|ICESAT|GRACE|SWOT|NISAR|PACE|BIOMASS|EARTHCARE|CRYOSAT|MICROCARB|MERLIN|FLEX)/;
const COMMS =
  /^(IRIDIUM|GLOBALSTAR|ORBCOMM|GONETS|KINEIS|TIANQI|MERIDIAN|O3B|INTELSAT|EUTELSAT|SES|ASTRA|GALAXY|INMARSAT|TDRS|MOLNIYA|SATELIOT|FOSSASAT|ASTROCAST|APRIZESAT|CONNECTA|SWARM-|SPACEBEE|TIANTONG|CHINASAT|ZHONGXING|APSTAR|EXPRESS|YAMAL|TURKSAT|ARABSAT|HOTBIRD|VIASAT|ECHOSTAR|DIRECTV|JCSAT|SKYNET|LUCH|CMS-|GSAT|TIANLIAN|EDRS)/;
const MILITARY =
  /^(USA \d|NROL|COSMOS|PRAETORIAN|SDA[-_]|SBIRS|MILSTAR|AEHF|WGS|MUOS|UFO |DSP|NOSS|SILENTBARKER|VICTUS|TJS|SHIYAN|SHIJIAN|SJ-|CHUANGXIN|CSO|HELIOS 2|SAR-LUPE|SARAH|OFEQ|XHAN|IGS|KIRAMEKI|BLACKJACK|X-37|OTV|GSSAP)/;

// `lists` are the sets of catalog numbers CelesTrak publishes for a few groups. A
// name settles the big families, the lists the rest.
export function groupOf({ id, name, period }, lists = {}) {
  const has = (list) => Boolean(lists[list]?.has(id));
  if (STARLINK.test(name)) return "starlink";
  if (INTERNET.test(name)) return "internet";
  if (STATION.test(name) && (has("stations") || !lists.stations)) return "station";
  if (has("gnss") && !/INMARSAT|SES|GSAT-|LUCH|ASTRA|EUTELSAT|GALAXY|ANIK|INTELSAT/.test(name)) return "navigation";
  if (NAVIGATION.test(name)) return "navigation";
  if (has("science") || SCIENCE.test(name)) return "science";
  if (has("weather") || has("resource") || EARTH.test(name)) return "earth";
  if (has("military") || MILITARY.test(name)) return "military";
  if (has("geo") || COMMS.test(name) || (period > 1300 && period < 1600)) return "comms";
  return "other";
}

// ---- Names -------------------------------------------------------------------

const KNOWN = {
  "ISS (ZARYA)": "International Space Station",
  "CSS (TIANHE)": "Tiangong Space Station",
  HST: "Hubble Space Telescope",
  CXO: "Chandra X-ray Observatory",
  "XMM-NEWTON": "XMM-Newton",
  "FGRST (GLAST)": "Fermi Gamma-ray Telescope",
  SWIFT: "Swift Observatory",
  NUSTAR: "NuSTAR",
  "SPHEREX (MIDEX 9)": "SPHEREx",
  SDO: "Solar Dynamics Observatory"
};
const SHORT = new Map([["CREW", "Crew"], ["CARGO", "Cargo"], ["SPOT", "Spot"], ["AURA", "Aura"], ["AQUA", "Aqua"], ["IRIS", "IRIS"]]);
const KEEP = new Set(["ICEYE", "XRISM", "CYGFM", "MODIS", "TDRSS", "SBIRS", "IRNSS", "INSAT", "JCSAT", "GOSAT", "THEOS", "GLONASS"]);

// The catalog is in capitals. Words long enough to be words get normal case, and short
// ones are left alone because most of them are initials.
export function satelliteName(raw) {
  if (KNOWN[raw]) return KNOWN[raw];
  const family = /^(STARLINK|ONEWEB|KUIPER)-0*(\d+)(.*)$/.exec(raw);
  if (family) {
    const [, kind, number, rest] = family;
    return `${{ STARLINK: "Starlink", ONEWEB: "OneWeb", KUIPER: "Amazon Leo" }[kind]} ${number}${rest.replace(/\s*\[.*$/, "")}`;
  }
  return raw
    .replace(/\s+/g, " ")
    .replace(/[A-Z]{4,}/g, (word) =>
      SHORT.get(word) || (word.length < 5 || KEEP.has(word) ? word : word[0] + word.slice(1).toLowerCase())
    );
}

// Offered before anything is typed in the search box, in this order.
export const POPULAR = [25544, 48274, 20580, 25867, 49260];

// And worth a sentence.
export const HIGHLIGHTS = {
  25544: "A crewed laboratory run by the United States, Russia, Europe, Japan and Canada. People have lived on it since November 2000.",
  48274: "China's crewed space station, finished in 2022.",
  20580: "A telescope above the atmosphere, launched in 1990.",
  25867: "NASA's X-ray telescope, on a long oval orbit that goes a third of the way to the Moon.",
  49260: "Photographs the Earth's land. Together with Landsat 8 it covers all of it every eight days.",
  60133: "Watches the weather over the Americas from one spot above the equator.",
  54754: "Maps the height of oceans, rivers and lakes."
};

// ---- Owners ------------------------------------------------------------------

const OWNERS = {
  US: "United States", PRC: "China", UK: "United Kingdom", CIS: "Russia", JPN: "Japan", TBD: "Not listed", IT: "Italy",
  IND: "India", SKOR: "South Korea", GER: "Germany", FR: "France", ESA: "European Space Agency", SPN: "Spain", CA: "Canada",
  TURK: "Turkey", SES: "SES", ITSO: "Intelsat", O3B: "SES", FIN: "Finland", AUS: "Australia", ARGN: "Argentina", ROC: "Taiwan",
  EUTE: "Eutelsat", GLOB: "Globalstar", GREC: "Greece", UAE: "United Arab Emirates", NOR: "Norway", ISRA: "Israel", ORB: "Orbcomm",
  SAUD: "Saudi Arabia", POL: "Poland", BRAZ: "Brazil", IM: "Inmarsat", SING: "Singapore", POR: "Portugal", IRAN: "Iran",
  LUXE: "Luxembourg", EGYP: "Egypt", BEL: "Belgium", AB: "Arabsat", INDO: "Indonesia", THAI: "Thailand", MALA: "Malaysia",
  MEX: "Mexico", SWED: "Sweden", SWTZ: "Switzerland", DEN: "Denmark", NETH: "Netherlands", CZCH: "Czechia", HUN: "Hungary",
  LTU: "Lithuania", BUL: "Bulgaria", KAZ: "Kazakhstan", AZER: "Azerbaijan", ALG: "Algeria", MA: "Morocco", NIG: "Nigeria",
  SAFR: "South Africa", KEN: "Kenya", PAKI: "Pakistan", BGD: "Bangladesh", VTNM: "Vietnam", RP: "Philippines", NZ: "New Zealand",
  CHLE: "Chile", PER: "Peru", COL: "Colombia", VENZ: "Venezuela", BOL: "Bolivia", ECU: "Ecuador", URY: "Uruguay", PARA: "Paraguay",
  EUME: "EUMETSAT", ISS: "International", AC: "AsiaSat", NATO: "NATO", EST: "Estonia", SVN: "Slovenia", UKR: "Ukraine",
  BELA: "Belarus", OMN: "Oman", QAT: "Qatar", KWT: "Kuwait", JOR: "Jordan", IRAQ: "Iraq", BHR: "Bahrain", LAOS: "Laos",
  TMMC: "Turkmenistan", TUN: "Tunisia", ETH: "Ethiopia", ANG: "Angola", RWA: "Rwanda", GHA: "Ghana", MCO: "Monaco",
  LATV: "Latvia", MNG: "Mongolia", NPL: "Nepal", SRI: "Sri Lanka", BHUT: "Bhutan", NKOR: "North Korea", ZWE: "Zimbabwe",
  UGA: "Uganda", SDN: "Sudan", DJI: "Djibouti", SEN: "Senegal", ABS: "ABS", NICO: "New ICO", PERU: "Peru", SLB: "Solomon Islands", MNE: "Montenegro", CRI: "Costa Rica", GUAT: "Guatemala", ASRA: "Austria",
  IRL: "Ireland", VAT: "Vatican City", FRIT: "France and Italy", CHBZ: "China and Brazil", USBZ: "United States and Brazil",
  STCT: "Singapore and Taiwan", GRSA: "Greece and Saudi Arabia", SGJP: "Singapore and Japan", RASC: "RascomStar", HRV: "Croatia",
  SVK: "Slovakia", ROM: "Romania", ARM: "Armenia", MDA: "Moldova", MYA: "Myanmar", BWA: "Botswana", MUS: "Mauritius", MLI: "Mali"
};

export const ownerName = (code) => OWNERS[code] || "Not listed";

// Families whose operator says more than the country it is registered in.
export function operatorOf({ name, group, owner }) {
  if (group === "starlink") return "SpaceX";
  if (/^ONEWEB/.test(name)) return "Eutelsat OneWeb";
  if (/^KUIPER/.test(name)) return "Amazon";
  return ownerName(owner);
}

// ---- The published files ---------------------------------------------------------

// Whole numbers in columns. It compresses to about a third of the published lists.
// `fine` is for the file that is read for exact positions.
const SCALES = {
  fine: { i: 1e4, n: 1e4, p: 1e4, a: 1e4, e: 1e7, m: 1e8, d: 1e8 },
  coarse: { i: 1e3, n: 1e3, p: 1e3, a: 1e3, e: 1e6, m: 1e7, d: 1e7 }
};
const COLUMNS = { i: "inclination", n: "node", p: "perigee", a: "anomaly", e: "eccentricity", m: "motion", d: "drag" };
const FIRST_DAY = Date.UTC(1957, 9, 4) / DAY_MS;

export function packSatellites(list, { updated, precision = "fine" }) {
  const rows = [...list].sort((a, b) => a.id - b.id);
  const base = Math.floor(Math.min(...rows.map((s) => s.epoch)) / 1000);
  const scale = SCALES[precision];
  const owners = [...new Set(rows.map((s) => s.owner))].sort();
  const file = {
    schema: SATELLITE_SCHEMA,
    updated,
    base,
    scale,
    owners,
    name: rows.map((s) => s.name),
    id: rows.map((s, i) => s.id - (i ? rows[i - 1].id : 0)),
    group: rows.map((s) => GROUP_INDEX[s.group]),
    owner: rows.map((s) => owners.indexOf(s.owner)),
    launched: rows.map((s) => (s.launched === null ? -1 : s.launched - FIRST_DAY)),
    t: rows.map((s) => Math.round(s.epoch / 1000) - base)
  };
  for (const [key, field] of Object.entries(COLUMNS)) file[key] = rows.map((s) => Math.round(s[field] * scale[key]));
  const docked = Object.fromEntries(rows.filter((s) => s.docked?.length).map((s) => [s.id, s.docked]));
  if (Object.keys(docked).length) file.docked = docked;
  return file;
}

export function unpackSatellites(file) {
  if (Number(file?.schema) !== SATELLITE_SCHEMA || !Array.isArray(file.id)) throw new Error("Satellite file is not in a known format");
  let id = 0;
  return file.id.map((step, i) => {
    id += step;
    const launched = file.launched[i];
    const satellite = {
      id,
      name: file.name[i],
      group: SATELLITE_GROUPS[file.group[i]]?.key || "other",
      owner: file.owners[file.owner[i]],
      launched: launched < 0 ? null : new Date((launched + FIRST_DAY) * DAY_MS),
      docked: file.docked?.[id] || [],
      epoch: (file.base + file.t[i]) * 1000
    };
    for (const [key, field] of Object.entries(COLUMNS)) satellite[field] = file[key][i] / file.scale[key];
    return satellite;
  });
}

// Worked out the first time it is needed and kept.
export function orbitOf(satellite) {
  satellite.orbit ||= createOrbit(satellite);
  return satellite.orbit;
}

// ---- Search --------------------------------------------------------------------

const plain = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const ALIASES = { 25544: "iss zarya", 48274: "css tianhe chinese", 20580: "hst", 25867: "cxo", 25994: "terra eos am" };

// Best matches first: the start of a name, then the start of a word, then anywhere.
// A number on its own is a catalog number.
export function searchSatellites(satellites, query, limit = 30) {
  const q = plain(query);
  if (!q) return [];
  const found = [];
  for (const s of satellites) {
    s.search ||= `${plain(satelliteName(s.name))}|${plain(s.name)}|${ALIASES[s.id] || ""}|${s.id}`;
    const at = s.search.indexOf(q);
    if (at < 0) continue;
    const before = at === 0 ? "|" : s.search[at - 1];
    const end = s.search[at + q.length] || "|";
    const start = before === "|" ? 0 : before === " " ? 1 : 2;
    found.push([start * 2 + (end === "|" || end === " " ? 0 : 1), GROUP_INDEX[s.group], s.id, s]);
  }
  return found
    .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
    .slice(0, limit)
    .map((row) => row[3]);
}
