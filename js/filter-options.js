// What each menu offers, and what its button says. Options come from the launches
// on the schedule, so a new rocket or spaceport appears by itself, and each one
// carries how many launches it would leave on screen. No DOM access.

import { state } from "./state.js";
import { countOptions } from "./filters.js";
import { countryName, orgColor, providerOf } from "./providers.js";
import {
  classifyMissionType,
  flightType,
  launchSiteCategory,
  launchSiteName,
  MISSION_TYPE_LABELS,
  normalizeStatus,
  ORBIT_LABELS,
  orbitCategory,
  rocketKey,
  rocketName,
  SCIENCE_LABELS,
  scienceField
} from "./organizations.js";

const year = () => new Date().getFullYear();

const STATUS = {
  go: ["Go for Launch", "var(--success)"],
  tbc: ["To Be Confirmed", "var(--warning)"],
  tbd: ["To Be Determined", "var(--muted)"],
  hold: ["Hold", "var(--danger)"],
  inflight: ["In flight", "var(--accent)"]
};

// The values found on the schedule, busiest first, each with the launch it was
// first seen on.
function found(keyOf) {
  const seen = new Map();
  for (const launch of state.launches) {
    const value = keyOf(launch);
    if (!value) continue;
    const entry = seen.get(value);
    if (entry) entry.total += 1;
    else seen.set(value, { value, launch, total: 1 });
  }
  return [...seen.values()].sort((a, b) => b.total - a.total);
}

const last = (entries, value) => [...entries.filter((e) => e.value !== value), ...entries.filter((e) => e.value === value)];

const MENUS = {
  missionType: {
    label: "Type",
    all: "All types",
    options() {
      const science = found((l) => (classifyMissionType(l) === "science" ? scienceField(l) : ""));
      return [
        ...last(found(classifyMissionType), "other").map(({ value }) => ({ value, label: MISSION_TYPE_LABELS[value] })),
        ...science.map(({ value }) => ({ value, label: SCIENCE_LABELS[value], group: "Science" }))
      ];
    }
  },
  rocket: {
    label: "Rocket",
    all: "All rockets",
    options: () =>
      last(found(rocketKey), "unknown").map(({ value, launch }) => ({
        value,
        label: rocketName(launch) || "Not listed",
        color: orgColor(providerOf(launch)?.key || "all"),
        // Typing the provider finds its rockets.
        search: providerOf(launch)?.name || ""
      }))
  },
  dateRange: {
    label: "Date",
    all: "Any date",
    options: () => [
      { value: "24h", label: "Next 24 hours" },
      { value: "7d", label: "Next 7 days" },
      { value: "30d", label: "Next 30 days" },
      { value: "90d", label: "Next 90 days" },
      { value: "year", label: String(year()), group: "Year" },
      { value: "year1", label: String(year() + 1), group: "Year" },
      { value: "year2", label: String(year() + 2), group: "Year" },
      { value: "later", label: `${year() + 3} or later`, group: "Year" },
      { value: "timed", label: "Launch time set", group: "How certain" },
      { value: "undated", label: "No year set", group: "How certain" }
    ]
  },
  launchSite: {
    label: "Launch site",
    all: "All sites",
    options() {
      const sites = last(found(launchSiteCategory), "other").map(({ value, launch, total }) => ({
        value,
        total,
        label: launchSiteName(launch),
        group: value === "other" ? "" : countryName(launch.padCountry) || "Elsewhere"
      }));
      // Countries in order of how much flies from them, each with its own sites.
      const totals = new Map();
      for (const s of sites) totals.set(s.group, (totals.get(s.group) || 0) + s.total);
      return sites.sort(
        (a, b) =>
          (a.value === "other") - (b.value === "other") ||
          totals.get(b.group) - totals.get(a.group) ||
          a.group.localeCompare(b.group) ||
          b.total - a.total
      );
    }
  },
  orbit: {
    label: "Orbit",
    all: "All orbits",
    options: () => [
      ...["orbital", "suborbital"]
        .filter((value) => state.launches.some((l) => flightType(l) === value))
        .map((value) => ({ value, label: value === "orbital" ? "Orbital" : "Suborbital" })),
      ...last(last(found(orbitCategory), "other"), "unknown")
        .filter(({ value }) => value !== "suborbital")
        .map(({ value }) => ({ value, label: ORBIT_LABELS[value], group: "Orbit" }))
    ]
  },
  status: {
    label: "Status",
    all: "Any status",
    options: () =>
      Object.keys(STATUS)
        .filter((key) => state.launches.some((l) => normalizeStatus(l).key === key))
        .map((value) => ({ value, label: STATUS[value][0], color: STATUS[value][1] }))
  }
};

const SORTS = [
  { value: "soonest", label: "Soonest first" },
  { value: "latest", label: "Latest first" },
  { value: "name", label: "Mission name" },
  { value: "provider", label: "Provider name" },
  { value: "probability", label: "Launch probability" },
  { value: "updated", label: "Recently updated" }
];

// Launch Library gives a probability for very few launches, and often for none.
// Sorting by it then changes nothing, so it is only offered when it would.
export function syncSortOptions() {
  const usable = state.launches.some((l) => typeof l.probability === "number" && l.probability >= 0);
  if (!usable && state.sortMode === "probability") state.sortMode = "soonest";
  return usable ? SORTS : SORTS.filter((s) => s.value !== "probability");
}

const clock = (timeZone) =>
  new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", ...(timeZone ? { timeZone } : {}) }).format(new Date());

const TIMES = () => [
  { value: "local", label: "Your time", note: clock() },
  { value: "utc", label: "UTC", note: clock("UTC") },
  { value: "site", label: "Launch site time" }
];

// Everything the menu needs to draw itself.
export function menuFor(key) {
  if (key === "sortMode") return { label: "Sort by", value: state.sortMode, options: syncSortOptions() };
  if (key === "dateMode") return { label: "Show times in", value: state.dateMode, options: TIMES() };

  const menu = MENUS[key];
  if (!menu) return null;
  const options = [{ value: "all", label: menu.all }, ...menu.options()];
  const counts = countOptions(key, options.map((o) => o.value));
  return {
    label: menu.label,
    value: state[key],
    options: options.map((o) => ({ ...o, count: counts.get(o.value) }))
  };
}

// What the button says while the menu is closed.
export function menuValueLabel(key) {
  if (key === "sortMode") return SORTS.find((s) => s.value === state.sortMode)?.label || SORTS[0].label;
  if (key === "dateMode") return TIMES().find((t) => t.value === state.dateMode)?.label || "Your time";
  const menu = MENUS[key];
  if (!menu) return "";
  if (state[key] === "all") return menu.all;
  return menu.options().find((o) => o.value === state[key])?.label || menu.all;
}
