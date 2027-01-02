// Keyword matching, sorting, and the combined filter pipeline that produces the
// list of launches currently shown in the results grid.

import { state } from "./state.js";
import { hasFlown, netPrecisionKind, netWindowEnd, precisionRank } from "./net-precision.js";
import {
  matchesMissionType,
  matchesOrg,
  flightType,
  normalizeStatus,
  orbitCategory,
  launchSiteCategory,
  rocketKey,
  rocketName,
  stateName
} from "./organizations.js";
import { countryName, providerOf } from "./providers.js";
import { savePreferences } from "./storage.js";
import { plainText, searchMatcher } from "./utils.js";

const DAY_MS = 1000 * 60 * 60 * 24;

// Drops launches whose date is long enough past that they can only be left over
// from a stale file. See hasFlown for what "long enough" means for a launch
// whose day is known but whose time is not.
export function withoutFlown(launches, now = Date.now()) {
  if (!Array.isArray(launches)) return [];
  return launches.filter((launch) => !hasFlown(launch, now));
}

// How vague a date may be and still belong in a range. A launch known only as
// "2027" is stamped 31 December, so without this every one of them counted as
// "in the next 30 days" each December.
const NEAR_TERM_KINDS = new Set(["time", "day"]);
const MONTH_KINDS = new Set(["time", "day", "week", "month"]);
const QUARTER_KINDS = new Set([...MONTH_KINDS, "quarter"]);

// Date-range filter against the launch NET. Missing/invalid dates only ever
// match "All upcoming", since a stricter range logically excludes an unknown
// date.
export function matchesDateRange(launch, range) {
  if (range === "all") return true;
  const t = new Date(launch?.net).getTime();
  if (!Number.isFinite(t)) return false;
  const now = Date.now();
  const kind = netPrecisionKind(launch);
  // The end of the launch's own window, so a launch due today still counts.
  const within = (days) => netWindowEnd(launch) >= now && t <= now + days * DAY_MS;
  // Known only to the decade is not known to the year, whatever the stamp says.
  const year = kind === "decade" ? null : kind === "time" ? new Date(t).getFullYear() : new Date(t).getUTCFullYear();
  const thisYear = new Date(now).getFullYear();
  switch (range) {
    case "24h":
      return NEAR_TERM_KINDS.has(kind) && within(1);
    case "7d":
      return NEAR_TERM_KINDS.has(kind) && within(7);
    case "30d":
      return MONTH_KINDS.has(kind) && within(30);
    case "90d":
      return QUARTER_KINDS.has(kind) && within(90);
    case "year":
      return year === thisYear;
    case "year1":
      return year === thisYear + 1;
    case "year2":
      return year === thisYear + 2;
    case "later":
      return year !== null && year > thisYear + 2;
    case "timed":
      return kind === "time";
    case "undated":
      return year === null;
    default:
      return true;
  }
}

export function matchesLaunchSite(launch, site) {
  if (site === "all") return true;
  return launchSiteCategory(launch) === site;
}

// "orbital" and "suborbital" come from the rocket when the orbit is not listed,
// which is the only sign that some test flights never reach one.
export function matchesOrbit(launch, orbit) {
  if (orbit === "all") return true;
  if (orbit === "orbital" || orbit === "suborbital") return flightType(launch) === orbit;
  return orbitCategory(launch) === orbit;
}

const matchesRocket = (launch, rocket) => rocket === "all" || rocketKey(launch) === rocket;
const matchesStatus = (launch, status) => status === "all" || normalizeStatus(launch).key === status;

// Every menu in the filter bar: the state field it sets, and its rule.
const RULES = {
  missionType: matchesMissionType,
  rocket: matchesRocket,
  dateRange: matchesDateRange,
  launchSite: matchesLaunchSite,
  orbit: matchesOrbit,
  status: matchesStatus
};
export const FILTER_KEYS = Object.keys(RULES);

// The words can be in any order, so "spacex florida" finds what it says. In the
// description they have to be together, as a long one mentions almost anything.
// The texts are put together once for each launch, not for every letter typed.
const searchable = new WeakMap();

function searchableText(launch) {
  if (!searchable.has(launch)) {
    const provider = providerOf(launch);
    searchable.set(launch, {
      facts: plainText([
        provider?.name,
        countryName(provider?.country),
        launch.name,
        launch.missionName,
        launch.location,
        stateName(launch.location),
        launch.padName,
        launch.rocket,
        rocketName(launch),
        launch.statusName,
        launch.providerName,
        ...(launch.agencies || []).map((a) => a?.name)
      ].filter(Boolean).join(" ")),
      details: plainText(launch.details || "")
    });
  }
  return searchable.get(launch);
}

function keywordMatcher(keyword) {
  const query = plainText(keyword).trim().replace(/\s+/g, " ");
  if (!query) return () => true;
  const matches = searchMatcher(query);
  return (launch) => {
    const { facts, details } = searchableText(launch);
    return matches(facts) || details.includes(query);
  };
}

export const matchesKeyword = (launch, keyword) => keywordMatcher(keyword)(launch);

export function compareLaunches(a, b) {
  switch (state.sortMode) {
    case "latest":
      return new Date(b.net) - new Date(a.net);
    case "name":
      return a.name.localeCompare(b.name);
    case "provider":
      return (
        (providerOf(a)?.name || "~").localeCompare(providerOf(b)?.name || "~") ||
        new Date(a.net) - new Date(b.net)
      );
    case "probability":
      // Null-safe: missing probabilities sort last.
      return (b.probability ?? -1) - (a.probability ?? -1);
    case "updated": {
      // Null-safe: missing/invalid timestamps sort last.
      const tb = b.lastUpdated ? new Date(b.lastUpdated).getTime() : 0;
      const ta = a.lastUpdated ? new Date(a.lastUpdated).getTime() : 0;
      return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
    }
    case "soonest":
    default:
      // Month, quarter and year placeholders can share a timestamp; the one that
      // is pinned down most closely comes first.
      return new Date(a.net) - new Date(b.net) || precisionRank(a) - precisionRank(b);
  }
}

// Everything but the provider or country, which the overview tiles leave out so
// that choosing one never collapses the others to zero. `except` skips one menu,
// for counting what its own options would show.
function passesNonOrgFilters(launch, except = "") {
  return (
    matchesKeyword(launch, state.keyword) &&
    FILTER_KEYS.every((key) => key === except || state[key] === "all" || RULES[key](launch, state[key]))
  );
}

// How many launches each value of one menu would leave on screen, with every
// other choice kept as it is.
export function countOptions(key, values) {
  const pool = state.launches.filter((l) => matchesOrg(l, state.activeOrg) && passesNonOrgFilters(l, key));
  return new Map(values.map((value) => [value, value === "all" ? pool.length : pool.filter((l) => RULES[key](l, value)).length]));
}

// A remembered choice that nothing on the schedule matches any more would empty
// the page for a reason the reader cannot see.
export function dropDeadFilters() {
  for (const key of FILTER_KEYS) {
    // The dates on offer are always the same ones, so none of them goes stale.
    if (key === "dateRange") continue;
    if (state[key] !== "all" && !state.launches.some((l) => RULES[key](l, state[key]))) state[key] = "all";
  }
}

export function resetFilterState() {
  state.keyword = "";
  state.activeOrg = "all";
  for (const key of FILTER_KEYS) state[key] = "all";
}

// The matching manifest after non-org filters but before the active-org filter.
export function baseManifest() {
  return state.launches.filter((l) => passesNonOrgFilters(l));
}

// Produces the FULL filtered + sorted list (org filter applied). The visible
// slice is applied at render time (state.visibleCount).
export function applyFilters() {
  state.filteredLaunches = state.launches
    .filter((l) => passesNonOrgFilters(l))
    .filter((launch) => matchesOrg(launch, state.activeOrg))
    .sort(compareLaunches);

  savePreferences();
}

// Search, provider or country, and each menu that is set. Sorting only changes
// the order, so it is not counted.
export function activeFilterCount() {
  return (
    (state.keyword.trim() ? 1 : 0) +
    (state.activeOrg !== "all" ? 1 : 0) +
    FILTER_KEYS.filter((key) => state[key] !== "all").length
  );
}
