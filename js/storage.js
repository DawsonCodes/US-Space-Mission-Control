// Persistence layer: preferences and favorites in localStorage, and the live
// API response cache in sessionStorage. Every parse is guarded so corrupt
// storage never crashes the app. This module is intentionally render-free.

import {
  STORAGE_KEYS,
  LEGACY_STORAGE_KEYS,
  MANIFEST_CACHE_SCHEMA,
  CACHE_FRESH_MS,
  CACHE_STALE_MS
} from "./config.js";
import { state } from "./state.js";

// Which provider and country keys exist depends on the launches, which have not
// loaded yet, so only the shape is checked here. main.js drops a key that turns
// out to mean nothing.
const ORG_KEY = /^[a-z0-9-]{1,40}$/;
const GROUP_VALUES = new Set(["provider", "country"]);
const DATE_MODE_VALUES = new Set(["local", "utc", "site"]);
const DATE_RANGE_VALUES = new Set([
  "all", "24h", "7d", "30d", "90d", "year", "year1", "year2", "later", "timed", "undated"
]);
const ORBIT_VALUES = new Set([
  "all", "orbital", "leo", "sso", "gto", "geo", "meo", "polar", "lunar", "interplanetary", "suborbital", "other", "unknown"
]);
const STATUS_VALUES = new Set(["all", "go", "tbc", "tbd", "hold", "inflight"]);
const SORT_VALUES = new Set(["soonest", "latest", "name", "provider", "probability", "updated"]);
// Rockets, sites and mission types depend on the launches, like providers do.
const MENU_KEY = /^[a-z0-9-]{1,60}$/;

// One-time migration from the old spacex-mission-control-* keys to the renamed
// us-space-mission-control-* keys. Runs before load; only copies forward when
// valid old data exists and the new key is not already set. Malformed legacy
// data is ignored safely and the new keys remain the source of truth.
export function migrateLegacyStorage() {
  try {
    // The Previous launches panel kept its list here until v4.0.0.
    localStorage.removeItem(STORAGE_KEYS.previous);
  } catch {
    // storage is unavailable
  }

  try {
    if (!localStorage.getItem(STORAGE_KEYS.favorites)) {
      const oldFav = localStorage.getItem(LEGACY_STORAGE_KEYS.favorites);
      if (oldFav) {
        const parsed = JSON.parse(oldFav);
        if (Array.isArray(parsed)) {
          localStorage.setItem(STORAGE_KEYS.favorites, JSON.stringify(parsed));
        }
      }
    }
  } catch {
    // ignore malformed legacy favorites
  }

  try {
    if (!localStorage.getItem(STORAGE_KEYS.prefs)) {
      const oldPrefs = localStorage.getItem(LEGACY_STORAGE_KEYS.prefs);
      if (oldPrefs) {
        const parsed = JSON.parse(oldPrefs);
        if (parsed && typeof parsed === "object") {
          localStorage.setItem(STORAGE_KEYS.prefs, JSON.stringify(parsed));
        }
      }
    }
  } catch {
    // ignore malformed legacy prefs
  }
}

export function loadPreferences() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.prefs);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return;

    if (DATE_MODE_VALUES.has(parsed.dateMode)) state.dateMode = parsed.dateMode;
    for (const key of ["missionType", "rocket", "launchSite"]) {
      if (typeof parsed[key] === "string" && MENU_KEY.test(parsed[key])) state[key] = parsed[key];
    }
    if (SORT_VALUES.has(parsed.sortMode)) state.sortMode = parsed.sortMode;
    state.keyword = typeof parsed.keyword === "string" ? parsed.keyword : state.keyword;
    if (ORG_KEY.test(parsed.activeOrg || "")) state.activeOrg = parsed.activeOrg;
    if (GROUP_VALUES.has(parsed.groupBy)) state.groupBy = parsed.groupBy;
    if (DATE_RANGE_VALUES.has(parsed.dateRange)) state.dateRange = parsed.dateRange;
    if (ORBIT_VALUES.has(parsed.orbit)) state.orbit = parsed.orbit;
    // Orbital and suborbital had a menu of their own before v4.0.0.
    if (state.orbit === "all" && ["orbital", "suborbital"].includes(parsed.flightType)) state.orbit = parsed.flightType;
    if (STATUS_VALUES.has(parsed.status)) state.status = parsed.status;
    if (typeof parsed.insightsOpen === "boolean") state.insightsOpen = parsed.insightsOpen;
  } catch {
    // ignore bad local storage
  }
}

export function savePreferences() {
  const prefs = {
    dateMode: state.dateMode,
    missionType: state.missionType,
    sortMode: state.sortMode,
    keyword: state.keyword,
    activeOrg: state.activeOrg,
    groupBy: state.groupBy,
    rocket: state.rocket,
    dateRange: state.dateRange,
    launchSite: state.launchSite,
    orbit: state.orbit,
    status: state.status,
    insightsOpen: state.insightsOpen
  };

  // Guarded like every other write in this module. init() calls applyFilters(),
  // which ends in savePreferences(), so an unguarded throw here took out every
  // line after it: renderAll, the event wiring and the data load. A visitor with
  // site data blocked, or a full origin quota, got a permanently blank dashboard
  // with no error. Preferences failing to persist is a degraded session; a dead
  // dashboard is not.
  try {
    localStorage.setItem(STORAGE_KEYS.prefs, JSON.stringify(prefs));
  } catch {
    /* storage unavailable: this session simply does not remember its settings */
  }
}

export function loadFavorites() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.favorites);
    const parsed = raw ? JSON.parse(raw) : [];
    state.favorites = Array.isArray(parsed) ? parsed : [];
  } catch {
    state.favorites = [];
  }
}

export function saveFavorites() {
  try {
    localStorage.setItem(STORAGE_KEYS.favorites, JSON.stringify(state.favorites));
  } catch {
    /* same rule: saving a mission may fail, but it must not break the page */
  }
}

export function isFavorite(id) {
  return state.favorites.some((launch) => launch.id === id);
}

// ---- Cache-first manifest cache (localStorage, schema-versioned) ---------
// Stores the last successful normalized live manifest so a repeat visit can
// render instantly while a background refresh runs. Pure helpers below are
// unit-tested without touching storage.

// Classify an age in ms into the freshness model (fresh | stale | expired).
// Negative ages (clock skew) are treated as fresh rather than discarded.
export function classifyCacheAge(ageMs) {
  if (!Number.isFinite(ageMs) || ageMs < 0) return "fresh";
  if (ageMs < CACHE_FRESH_MS) return "fresh";
  if (ageMs < CACHE_STALE_MS) return "stale";
  return "expired";
}

// Human "N ago" wording for cache-age status messages.
export function cacheAgeLabel(ageMs) {
  const ms = Number.isFinite(ageMs) && ageMs > 0 ? ageMs : 0;
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

// Read + validate the cached manifest. Returns an info object:
//   { launches, truncated, savedAt, ageMs, freshness }
// or null when there is no cache, a schema mismatch, or malformed data (those
// are removed safely). Expired entries are returned with freshness "expired" so
// the loader can message + reload rather than silently presenting stale data.
export function getLaunchCache(now = Date.now()) {
  let raw;
  try {
    raw = localStorage.getItem(STORAGE_KEYS.manifest);
  } catch {
    return null;
  }
  if (!raw) return null;

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    clearLaunchCache();
    return null;
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    parsed.schema !== MANIFEST_CACHE_SCHEMA ||
    !parsed.payload ||
    !Array.isArray(parsed.payload.launches)
  ) {
    clearLaunchCache();
    return null;
  }

  const savedAt = Number(parsed.savedAt || 0);
  const ageMs = Math.max(0, now - savedAt);
  // When the data was published, as opposed to when this browser saved it. The
  // rolling-window countdown anchors to the publish time so it reads the same
  // in every tab, and the first paint of a reload comes from here, before the
  // snapshot has loaded.
  const publishedAt = Number(parsed.payload.generatedAt) || 0;
  return {
    launches: parsed.payload.launches,
    truncated: Boolean(parsed.payload.truncated),
    savedAt,
    publishedAt,
    ageMs,
    freshness: classifyCacheAge(ageMs)
  };
}

// A cache entry usable for immediate rendering (fresh or stale, never expired).
export function isUsableCache(info) {
  return Boolean(info) && (info.freshness === "fresh" || info.freshness === "stale");
}

// Persist a fresh normalized manifest. Guarded against quota / serialization
// failures so a full localStorage never breaks the app. Returns success.
export function saveLaunchCache(payload, now = Date.now()) {
  // An empty list is never worth keeping over a real one.
  if (!Array.isArray(payload?.launches) || payload.launches.length === 0) return false;
  try {
    const wrapper = { schema: MANIFEST_CACHE_SCHEMA, savedAt: now, payload };
    localStorage.setItem(STORAGE_KEYS.manifest, JSON.stringify(wrapper));
    return true;
  } catch {
    return false;
  }
}

export function clearLaunchCache() {
  try {
    localStorage.removeItem(STORAGE_KEYS.manifest);
  } catch {
    // ignore
  }
}
