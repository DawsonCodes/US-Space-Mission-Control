// Single shared, mutable application state object.
// Modules import this and read/write fields directly, mirroring the original
// single-file design while keeping the data in one well-known place.

import { DEFAULT_VISIBLE } from "./config.js";

export const state = {
  launches: [],
  filteredLaunches: [],
  favorites: [],
  nextLaunch: null,
  usingDemo: false,
  dataSource: "none",
  lastUpdated: null,
  // True when an LL2 feed reported more records than it returned (coverage note).
  truncated: false,
  // What the scheduled workflow spent producing the data on screen, as reported
  // by the published snapshot. Null when the data did not come from one.
  apiUsage: null,
  // Time display mode: local | utc | site (launch-site timezone).
  dateMode: "local",
  // Whose launches are shown: "all", a provider key such as "spacex", or a
  // country key such as "country-fr". See providers.js.
  activeOrg: "all",
  // Whether the tabs and overview tiles list providers or countries.
  groupBy: "provider",
  missionType: "all",
  // Flight-type filter (all | orbital | suborbital). "unknown" launches are
  // never matched by the explicit orbital/suborbital filters.
  flightType: "all",
  // Date-range filter (all | 24h | 7d | 30d | year).
  dateRange: "all",
  // Launch-site filter (all | cape-canaveral | kennedy | vandenberg | wallops |
  // rocketlab-lc1 | other).
  launchSite: "all",
  // Orbit filter (all | leo | sso | gto | geo | meo | polar | lunar |
  // interplanetary | suborbital | unknown).
  orbit: "all",
  sortMode: "soonest",
  // Whether the Mission insights strip is expanded. Null means "not chosen
  // yet", which falls back to the screen-size default; once the user collapses
  // or expands it, that choice is theirs and is remembered on this device.
  insightsOpen: null,
  keyword: "",
  // Progressive reveal: how many of the filtered launches are currently shown.
  visibleCount: DEFAULT_VISIBLE,
  // Mission currently open in the details modal (id), if any.
  selectedLaunchId: null,
  activeRequest: null,
  activeWeatherRequest: null,
  countdownTimer: null
};
