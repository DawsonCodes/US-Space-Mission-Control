// Pure normalization of Launch Library 2 payloads into the app's launch shape,
// plus the conservative field-level merge used to combine the two feeds.
//
// This module deliberately touches no browser API. The dashboard imports it
// through js/api.js, and the scheduled data workflow imports it directly under
// plain Node, so a launch is normalized exactly the same way in both places.

import { isPublicMissionUrl } from "./utils.js";

// Coerce a Launch Library latitude/longitude (often a numeric string) into a
// finite number, or null when missing/invalid.
function toCoord(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

// Pick the first candidate that validates as a genuine public mission page.
function firstPublicUrl(candidates) {
  for (const candidate of candidates) {
    const valid = isPublicMissionUrl(candidate);
    if (valid) return valid;
  }
  return "";
}

// LL2 2.3.0 exposes some fields as objects ({ id, name }) that were plain
// strings in older versions; read either shape safely.
function nameOf(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  return value.name || "";
}

export function simplifyLaunch(raw) {
  const lsp = raw?.launch_service_provider || {};
  const mission = raw?.mission || {};
  const config = raw?.rocket?.configuration || {};
  const orbit = mission?.orbit || {};

  const agencies = Array.isArray(mission?.agencies)
    ? mission.agencies.map((a) => ({
        id: a?.id ?? null,
        name: a?.name || "",
        type: nameOf(a?.type),
        abbrev: a?.abbrev || ""
      }))
    : [];

  const families = Array.isArray(config?.families) ? config.families : [];
  const rocketFamily = nameOf(families[0]) || nameOf(config?.family) || "";

  const missionImage =
    raw?.image?.image_url || raw?.image_url || (typeof raw?.image === "string" ? raw.image : "") || "";
  const missionThumb = raw?.image?.thumbnail_url || "";
  const rocketImage = config?.image_url || "";
  const providerImage = lsp?.image_url || lsp?.logo_url || "";

  // LL2's launch `image` is nearly always the ROCKET CONFIGURATION photo, so a
  // hundred Falcon 9 flights all resolve to the same picture. These are the
  // genuinely per-mission assets it also publishes. Field shapes vary between
  // records, so each is read defensively and anything missing is simply absent.
  const patches = Array.isArray(raw?.mission_patches) ? raw.mission_patches : [];
  const patchImage = patches.map((p) => p?.image_url).find(Boolean) || "";
  const padImage =
    raw?.pad?.image_url || raw?.pad?.image?.image_url || raw?.pad?.map_image || "";
  const programImage = Array.isArray(raw?.program)
    ? raw.program.map((p) => p?.image_url).find(Boolean) || ""
    : raw?.program?.image_url || "";

  const missionName = mission?.name || "";
  const missionType = mission?.type || "";

  return {
    id: raw?.id || crypto.randomUUID?.() || `launch-${Math.random().toString(36).slice(2)}`,
    name: raw?.name || missionName || "Unknown mission",
    net: raw?.net || raw?.date_utc || "",
    lastUpdated: raw?.last_updated || "",
    missionName,
    missionType,
    program: nameOf(Array.isArray(raw?.program) ? raw.program[0] : raw?.program),
    details: mission?.description || raw?.details || "",
    statusName: nameOf(raw?.status) || (raw?.upcoming ? "Upcoming" : "Completed"),
    statusId: raw?.status?.id ?? null,
    statusAbbrev: raw?.status?.abbrev || "",
    // LL2 says how much of the NET it actually means: Minute, Hour, Day,
    // Month, Quarter, Year. Without it a month placeholder is
    // indistinguishable from a launch genuinely scheduled for midnight.
    netPrecision: raw?.net_precision?.name || raw?.net_precision?.abbrev || "",
    // Why a launch failed. LL2 exposes this as `failreason` on the launch, but
    // older/other shapes nest it; take the first non-empty candidate. Never the
    // status description: that is the same boilerplate for every launch with
    // that status, and it was being shown as the published cause of a failure.
    failReason:
      raw?.failreason ||
      raw?.fail_reason ||
      raw?.failure?.reason ||
      "",
    probability: typeof raw?.probability === "number" ? raw.probability : null,
    // Provider (launch service provider). `provider` kept for back-compat.
    provider: lsp?.name || "",
    providerName: lsp?.name || "",
    providerId: lsp?.id ?? null,
    providerType: nameOf(lsp?.type),
    // Mission agencies (NASA overlay, etc.).
    agencies,
    rocket: config?.full_name || config?.name || "",
    rocketFamily,
    orbitName: orbit?.name || "",
    orbitAbbrev: orbit?.abbrev || "",
    padName: raw?.pad?.name || "",
    location: raw?.pad?.location?.name || "",
    padLat: toCoord(raw?.pad?.latitude),
    padLon: toCoord(raw?.pad?.longitude),
    // IANA timezone for the launch site, used by the "Launch-site time" mode.
    tzId: raw?.pad?.location?.timezone_name || "",
    image: missionImage,
    missionImage,
    missionThumb,
    patchImage,
    padImage,
    programImage,
    rocketImage,
    providerImage,
    imageCredit: raw?.image?.credit || "",
    webcast: raw?.vid_urls?.[0]?.url || raw?.video_url || raw?.links?.webcast || "",
    // Validated public-facing mission page only — never the LL2 API self URL.
    official: firstPublicUrl([
      raw?.info_urls?.[0]?.url,
      raw?.mission?.info_urls?.[0]?.url,
      raw?.info_url,
      raw?.links?.article
    ]),
    // The pad article used to win, and a pad has one whenever the pad is
    // known, so the launch-level branches were dead and every mission's
    // "Wiki" link went to a launch complex instead of the mission. Dozens of
    // unrelated Vandenberg flights all pointed at the same SLC-4E page.
    wikipedia: raw?.wiki_url || raw?.links?.wikipedia || raw?.pad?.wiki_url || "",
    upcoming: true
  };
}

// ---- Conservative field-level merge --------------------------------------
// `a` is the provider-feed record (authoritative on ties for determinism);
// `b` is the NASA-feed record. Non-empty values win; richer text/timestamps are
// preserved; agencies are unioned by id (or normalized name).

function nonEmpty(a, b) {
  const empty = a === null || a === undefined || a === "";
  return empty ? b : a;
}

function richerText(a, b) {
  const al = a ? String(a).length : 0;
  const bl = b ? String(b).length : 0;
  return bl > al ? b : a; // ties keep `a`
}

function moreRecent(a, b) {
  const ta = a ? new Date(a).getTime() : NaN;
  const tb = b ? new Date(b).getTime() : NaN;
  if (Number.isNaN(ta)) return b || a;
  if (Number.isNaN(tb)) return a;
  return tb > ta ? b : a;
}

function unionAgencies(a = [], b = []) {
  const out = [];
  const seen = new Set();
  for (const ag of [...(a || []), ...(b || [])]) {
    if (!ag) continue;
    const key = ag.id !== null && ag.id !== undefined ? `id:${ag.id}` : `name:${String(ag.name || "").toLowerCase()}`;
    if (!key || key === "name:") continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ag);
  }
  return out;
}

export function mergeLaunch(a, b) {
  return {
    ...b,
    ...a, // scalar fields default to the provider feed
    net: nonEmpty(a.net, b.net),
    netPrecision: nonEmpty(a.netPrecision, b.netPrecision),
    name: nonEmpty(a.name, b.name),
    missionName: nonEmpty(a.missionName, b.missionName),
    missionType: nonEmpty(a.missionType, b.missionType),
    statusName: nonEmpty(a.statusName, b.statusName),
    statusId: a.statusId ?? b.statusId,
    statusAbbrev: nonEmpty(a.statusAbbrev, b.statusAbbrev),
    failReason: richerText(a.failReason, b.failReason),
    probability: a.probability ?? b.probability,
    provider: nonEmpty(a.provider, b.provider),
    providerName: nonEmpty(a.providerName, b.providerName),
    providerId: a.providerId ?? b.providerId,
    providerType: nonEmpty(a.providerType, b.providerType),
    rocket: richerText(a.rocket, b.rocket),
    rocketFamily: nonEmpty(a.rocketFamily, b.rocketFamily),
    orbitName: nonEmpty(a.orbitName, b.orbitName),
    orbitAbbrev: nonEmpty(a.orbitAbbrev, b.orbitAbbrev),
    padName: nonEmpty(a.padName, b.padName),
    location: nonEmpty(a.location, b.location),
    padLat: a.padLat ?? b.padLat,
    padLon: a.padLon ?? b.padLon,
    tzId: nonEmpty(a.tzId, b.tzId),
    program: richerText(a.program, b.program),
    details: richerText(a.details, b.details),
    image: nonEmpty(a.image, b.image),
    missionImage: nonEmpty(a.missionImage, b.missionImage),
    missionThumb: nonEmpty(a.missionThumb, b.missionThumb),
    patchImage: nonEmpty(a.patchImage, b.patchImage),
    padImage: nonEmpty(a.padImage, b.padImage),
    programImage: nonEmpty(a.programImage, b.programImage),
    rocketImage: nonEmpty(a.rocketImage, b.rocketImage),
    providerImage: nonEmpty(a.providerImage, b.providerImage),
    webcast: nonEmpty(a.webcast, b.webcast),
    official: nonEmpty(a.official, b.official),
    wikipedia: nonEmpty(a.wikipedia, b.wikipedia),
    lastUpdated: moreRecent(a.lastUpdated, b.lastUpdated),
    agencies: unionAgencies(a.agencies, b.agencies)
  };
}

// Merge any number of already-normalized launch lists, de-duplicating by stable
// launch id. Earlier lists win ties (pass the provider feed first).
export function dedupeMerge(...lists) {
  const map = new Map();
  for (const list of lists) {
    for (const launch of list) {
      if (!launch || !launch.id) continue;
      const existing = map.get(launch.id);
      map.set(launch.id, existing ? mergeLaunch(existing, launch) : launch);
    }
  }
  return Array.from(map.values()).sort((x, y) => new Date(x.net) - new Date(y.net));
}
