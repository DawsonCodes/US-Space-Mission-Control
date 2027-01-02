// Pure normalization of Launch Library 2 payloads into the app's launch shape.
//
// This module deliberately touches no browser API. The dashboard imports it
// through js/api.js, and the scheduled data workflow imports it directly under
// plain Node, so a launch is normalized exactly the same way in both places.

import { isPublicMissionUrl } from "./utils.js";

// Coerce a Launch Library latitude/longitude (often a numeric string) into a
// finite number, or null when missing/invalid. Checked before converting: null and
// "" both become 0, which is a place in the sea off Ghana.
function toCoord(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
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

// Two-letter country codes. An agency lists one per member, so ESA has dozens
// and most companies have one; a few records have none.
function countryCodes(value) {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.map((c) => c?.alpha_2_code).filter((code) => /^[A-Z]{2}$/.test(code || ""));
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
    providerAbbrev: lsp?.abbrev || "",
    providerCountries: countryCodes(lsp?.country),
    // Mission agencies (NASA overlay, etc.).
    agencies,
    rocket: config?.full_name || config?.name || "",
    rocketFamily,
    orbitName: orbit?.name || "",
    orbitAbbrev: orbit?.abbrev || "",
    padName: raw?.pad?.name || "",
    location: raw?.pad?.location?.name || "",
    // Where it lifts off, which is often not the provider's own country: Rocket
    // Lab is American and flies mostly from New Zealand.
    padCountry: countryCodes(raw?.pad?.country)[0] || "",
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

// The feed is paged by offset, so a launch that moves between two requests can
// turn up on both pages. Keep one of each, soonest first.
export function dedupeLaunches(launches) {
  const byId = new Map();
  for (const launch of launches) {
    if (launch?.id && !byId.has(launch.id)) byId.set(launch.id, launch);
  }
  return Array.from(byId.values()).sort((x, y) => new Date(x.net) - new Date(y.net));
}
