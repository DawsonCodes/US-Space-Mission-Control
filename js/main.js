// Composition root: imports every module, owns the controller actions (favorites,
// loading, filters, reveal, overlays, weather orchestration, organization tabs),
// wires DOM events, and boots the app.

import {
  DEFAULT_VISIBLE,
  LOAD_MORE_STEP,
  AUTO_REFRESH_MS,
  API_FALLBACK_MIN_AGE_MS,
  SCHEDULE_MINUTES,
  SCHEDULE_GRACE_MS,
  HISTORY_LIST
} from "./config.js";
import { state } from "./state.js";
import { getDemoLaunches } from "./demo-data.js";
import {
  migrateLegacyStorage,
  loadPreferences,
  loadFavorites,
  saveFavorites,
  savePreferences,
  isFavorite,
  getLaunchCache,
  isUsableCache,
  clearLaunchCache,
  cacheAgeLabel
} from "./storage.js";
import { applyFilters, dropDeadFilters, matchesKeyword, resetFilterState, withoutFlown } from "./filters.js";
import { menuFor } from "./filter-options.js";
import { setupMenus } from "./menu.js";
import { prefersReducedMotion, replay, rollNumber, slideToggle } from "./motion.js";
import {
  loadLaunches as loadLaunchData,
  fetchDevLaunches
} from "./api.js";
import { ORG, orgTags } from "./organizations.js";
import { applyOrgColors } from "./org-theme.js";
import { countryFromKey, orgName, providerOf, providerTotals } from "./providers.js";
import { buildDirectoryHtml, filterByText } from "./provider-view.js";
import { buildColorCustomizerContent, wireColorCustomizer } from "./customize.js";
import { setupSearchHint } from "./search-hint.js";
import { setupBoot, signalBootReady, onBootRevealed } from "./boot.js";
import { buildICS, icsFilename } from "./calendar.js";
import { buildMissionUrl, parseMissionId, stripMissionParam } from "./deeplink.js";
import { launchKey } from "./history-data.js";
import { formatCompactDate } from "./utils.js";
import { setupImageFallback } from "./images.js";
import { setupStarfield } from "./starfield.js";
import { openOverlay, closeOverlay, isOverlayOpen } from "./modal.js";
import { keepFocus } from "./focus.js";
import { isApproximateNet } from "./net-precision.js";
import { getWeatherForLaunch } from "./weather.js";
import {
  els,
  setStatus,
  dismissStatus,
  clearLoadStatus,
  runStatusAction,
  holdStatusCountdown,
  releaseStatusCountdown,
  setupStatusBanner,
  updateInputsFromState,
  syncSearchClear,
  syncSaveButtons,
  playSaved,
  setLoadingState,
  renderHero,
  renderResults,
  renderOverview,
  renderOrgControls,
  renderDrawer,
  renderSavedCount,
  buildDetailsContent,
  aboutStatusHtml,
  buildAboutContent,
  dataSourceLabel,
  renderWeatherInto,
  updateCountdownNodes,
  refreshFooterMeta,
  renderAll
} from "./render.js";

// Last weather result for the hero, so re-rendering the hero (e.g. after a
// favorite toggle) can repaint weather without a flicker or refetch.
let heroWeather = null;

// ----- Hero weather -------------------------------------------------------

function heroWeatherMount() {
  return els.nextLaunchCard.querySelector("[data-weather]");
}

function paintHeroWeather() {
  renderWeatherInto(heroWeatherMount(), heroWeather, { compact: true });
}

async function loadHeroWeather() {
  const launch = state.nextLaunch;
  if (!launch) return;
  heroWeather = { status: "loading" };
  paintHeroWeather();
  let result;
  try {
    result = await getWeatherForLaunch(launch);
  } catch {
    result = { status: "error" };
  }
  // The featured mission can change while this is in flight. A slow answer for
  // the old one must not land under the new one's name.
  if (state.nextLaunch?.id !== launch.id || state.nextLaunch?.net !== launch.net) return;
  heroWeather = result;
  paintHeroWeather();
}

// The featured mission reflects the active organization + filters. Only refetch
// weather when the featured launch actually changes.
function updateHeroSpotlight() {
  const next = state.filteredLaunches[0] || null;
  const changed = (next?.id || null) !== (state.nextLaunch?.id || null);
  state.nextLaunch = next;
  renderHero();
  if (changed) {
    heroWeather = null;
    loadHeroWeather();
  } else {
    paintHeroWeather();
  }
}

// ----- Favorites ----------------------------------------------------------

function afterFavoriteChange(id) {
  saveFavorites();
  syncSaveButtons(id);
  renderOverview();
  renderOrgControls();
  renderDrawer();
  renderSavedCount();
}

function addFavorite(launch) {
  if (!launch || !launch.id || isFavorite(launch.id)) return;
  state.favorites.unshift(launch);
  afterFavoriteChange(launch.id);
  playSaved(launch.id);
  setStatus(`Saved ${shortName(launch)}`, "success");
}

// "Falcon 9 Block 5 | USSF-494" is most of a line before it says which mission.
function shortName(launch) {
  const name = String(launch?.name || "");
  return name.split("|").pop().trim() || name || "mission";
}

// Put back what a removal took away, keeping anything saved since.
function restoreFavorites(before) {
  const ids = new Set(before.map((launch) => launch.id));
  state.favorites = [...state.favorites.filter((launch) => !ids.has(launch.id)), ...before];
  saveFavorites();
  renderAll(); // rebuilds the hero, so its weather has to go back in afterwards
  paintHeroWeather();
  before.forEach((launch) => syncSaveButtons(launch.id));
}

function removeFavorite(id) {
  const before = state.favorites;
  const removed = state.favorites.find((launch) => launch.id === id);
  state.favorites = state.favorites.filter((launch) => launch.id !== id);
  if (!removed) return;
  afterFavoriteChange(id);
  setStatus(`Removed ${shortName(removed)}`, "removed", {
    action: { label: "Undo", run: () => restoreFavorites(before) }
  });
}

function clearFavorites() {
  if (state.favorites.length === 0) {
    setStatus("No saved missions to clear.", "warning");
    return;
  }
  const before = state.favorites;
  state.favorites = [];
  saveFavorites();
  renderAll();
  paintHeroWeather();
  setStatus(`Cleared ${before.length} saved mission${before.length === 1 ? "" : "s"}`, "removed", {
    action: { label: "Undo", run: () => restoreFavorites(before) }
  });
}

// ----- Data loading -------------------------------------------------------

function renderLoadError() {
  els.results.innerHTML = `
    <div class="empty-state">
      <strong>Launch data didn't load</strong>
      <span>It will retry automatically.</span>
      <button class="btn btn-primary" data-retry type="button">Retry</button>
    </div>
  `;
  els.resultsMeta.textContent = "No launches loaded.";
  els.btnLoadMore.hidden = true;
  els.btnShowAll.hidden = true;
}

// Cheap equality for an automatic refresh: same launches, same order, and no
// field that shows on screen has moved. Lets a scheduled tick that found
// nothing new leave the page completely alone, rather than re-rendering and
// flashing a status banner every half hour.
function isSameManifest(next, current) {
  if (!Array.isArray(next) || !Array.isArray(current)) return false;
  if (next.length !== current.length) return false;
  return next.every((launch, i) => {
    const other = current[i];
    return (
      other &&
      launch.id === other.id &&
      launch.net === other.net &&
      launch.netPrecision === other.netPrecision &&
      launch.padName === other.padName &&
      launch.statusName === other.statusName &&
      launch.name === other.name &&
      launch.probability === other.probability &&
      launch.webcast === other.webcast
    );
  });
}

// A saved mission is a copy, taken when the star was pressed, so a launch that
// slipped kept its old date in the drawer for good. Each load brings the copies
// up to date; one that is no longer published keeps what it last knew.
function syncFavorites() {
  const byId = new Map(state.launches.map((launch) => [launch.id, launch]));
  let changed = false;
  state.favorites = state.favorites.map((saved) => {
    const current = byId.get(saved?.id);
    if (!current || JSON.stringify(current) === JSON.stringify(saved)) return saved;
    changed = true;
    return current;
  });
  if (changed) saveFavorites();
}

// Keep an open details view in step with the data behind it, without closing
// it, moving focus, or fetching anything when nothing about the launch moved.
let detailsShown = "";

function syncOpenDetails() {
  if (!state.selectedLaunchId || !isOverlayOpen(els.detailsModal)) return;
  const launch = findLaunch(state.selectedLaunchId);
  if (!launch || JSON.stringify(launch) === detailsShown) return;
  paintDetails(launch);
}

function paintDetails(launch) {
  detailsShown = JSON.stringify(launch);
  keepFocus(els.detailsContent, () => {
    els.detailsContent.innerHTML = buildDetailsContent(launch);
  });
  loadDetailsWeather(launch);
}

// Apply a normalized manifest to state + the UI. `source` is live | cache |
// demo; `dataTime` is when the data was actually fetched (cache uses its saved
// time so "last refresh" stays honest). On a background replacement we preserve
// pagination so the user's revealed cards don't collapse (no layout jump).
function renderManifest(launches, truncated, source, dataTime, { preservePagination = false, entrance = "none" } = {}) {
  // Also applied here so the saved-copy and debug paths get the same rule.
  state.launches = withoutFlown(launches);
  // A remembered provider nobody has heard of any more would filter out everything.
  state.launches.forEach(providerOf);
  if (!orgName(state.activeOrg)) state.activeOrg = ORG.ALL;
  dropDeadFilters();
  state.truncated = Boolean(truncated);
  state.usingDemo = source === "demo";
  state.dataSource = source;
  state.lastUpdated = dataTime || Date.now();
  // Debug data is knowingly out of date; it must not overwrite a real saved one.
  if (!state.usingDemo) syncFavorites();
  if (!preservePagination) state.visibleCount = DEFAULT_VISIBLE;
  applyFilters();
  state.visibleCount = Math.min(state.visibleCount, Math.max(DEFAULT_VISIBLE, state.filteredLaunches.length));
  const next = state.filteredLaunches[0] || null;
  // A new time is a new forecast, even for the same mission.
  const heroChanged = next?.id !== state.nextLaunch?.id || next?.net !== state.nextLaunch?.net;
  state.nextLaunch = next;
  renderAll({ resultsEntrance: entrance });
  syncOpenDetails();
  signalBootReady(); // ANIM-01: first paint is up — the boot hand-off may proceed
  if (heroChanged) {
    heroWeather = null;
    loadHeroWeather();
  } else {
    paintHeroWeather();
  }
}

// Initial load. Cached data paints first so there is never an empty dashboard,
// then the snapshot is read. Reading it is a static request to our own origin,
// and the browser revalidates rather than re-downloading, so when the workflow
// has published nothing new the server answers 304 and no data crosses the wire.
function startInitialLoad() {
  const cache = getLaunchCache();
  if (isUsableCache(cache)) {
    lastDataAt = cache.savedAt;
    renderManifest(cache.launches, cache.truncated, "cache", cache.publishedAt || cache.savedAt, { entrance: "none" });
    // Reading the published snapshot is free, so that always happens. Falling
    // back to the API is not, so it is withheld unless what we are showing has
    // genuinely aged: reloading with recent data must never cost a request.
    refreshData({ background: true, allowApi: cache.ageMs > API_FALLBACK_MIN_AGE_MS });
  } else {
    if (cache && cache.freshness === "expired") {
      clearLaunchCache();
    }
    setLoadingState();
    // Nothing to show at all, so the API is worth one attempt.
    refreshData({ background: false });
  }
}

// ----- Automatic refresh --------------------------------------------------
// The page reads the published file again every half hour, just after the times the
// workflow is scheduled for, and when a backgrounded tab comes back. GitHub starts
// the workflow when it has room, often hours later, so this says when to look and
// never when new data is due.

let autoRefreshTimer = null;
let aboutTicker = null;
let lastRefreshAt = 0;
// When this browser last received a complete list, from any source.
let lastDataAt = 0;

// The API fallback costs budget, so it is only worth spending when there is
// nothing on screen, or what is on screen has aged past the point where showing
// it is doing the reader a disservice. Reloading never qualifies on its own.
function apiWorthSpending() {
  if (state.launches.length === 0) return true;
  // Measured from when data last arrived here, not from when it was published.
  // The published file is often a day old on a healthy site, so measuring that
  // meant one failed read of it was enough to send every open tab to the API.
  return Date.now() - lastDataAt > API_FALLBACK_MIN_AGE_MS;
}

// When the data on screen was published. For the published file that is the same
// for everyone. Zero when nothing says.
function publishedAt() {
  const stamp = Number(state.lastUpdated);
  return Number.isFinite(stamp) && stamp > 0 ? stamp : 0;
}

// Updating is automatic on a rolling window: a timer while the tab is open, plus
// a check when a backgrounded tab comes back, which is the case that used to
// leave hours-old data on screen until someone pressed Refresh.
// When the next scheduled publish should be readable, in wall-clock terms.
// Everyone computes the same answer from the clock alone, so two tabs agree and
// a reload does not shift it.
export function msUntilNextScheduledCheck(now = Date.now()) {
  const d = new Date(now);
  let best = Infinity;
  // Today's remaining boundaries, plus the first of the next hour, so the last
  // slot of an hour rolls over correctly.
  for (const minute of [...SCHEDULE_MINUTES, 60 + SCHEDULE_MINUTES[0]]) {
    const at = new Date(d);
    // UTC, because cron is. Local minutes only coincide in whole-hour zones;
    // in Kathmandu (+5:45) or Adelaide (+9:30) the boundaries landed at the
    // wrong minute of the hour.
    at.setUTCMinutes(minute, 0, 0);
    const delta = at.getTime() + SCHEDULE_GRACE_MS - now;
    if (delta > 0 && delta < best) best = delta;
  }
  // Never busier than a minute, and never longer than the cycle itself.
  return Math.min(Math.max(best, 60000), AUTO_REFRESH_MS);
}

function setupAutoRefresh() {
  // A self-rescheduling timeout rather than a fixed interval, so each check
  // lands just after the workflow's next publish instead of drifting away from
  // it by however long ago this tab was opened.
  const scheduleNext = () => {
    if (autoRefreshTimer) window.clearTimeout(autoRefreshTimer);
    autoRefreshTimer = window.setTimeout(() => {
      if (!inDebugMode()) {
        refreshData({ background: true, auto: true, allowApi: apiWorthSpending() });
      }
      scheduleNext();
    }, msUntilNextScheduledCheck());
  };
  scheduleNext();

  // "3 minutes ago" in About this data has to keep up while it is open.
  if (aboutTicker) window.clearInterval(aboutTicker);
  aboutTicker = window.setInterval(syncAboutStatus, 30000);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    syncAboutStatus();
    if (inDebugMode()) return;
    if (Date.now() - lastRefreshAt < AUTO_REFRESH_MS) return;
    refreshData({ background: true, auto: true, allowApi: apiWorthSpending() });
  });
}

// Short conservative delay before a single automatic retry when the very first
// (uncached) load fails transiently. Never retries endlessly.
const STARTUP_RETRY_DELAY_MS = 2500;

// Minutes until an LL2 cooldown expires, rounded up so "0 minutes" is never
// shown to someone who still has to wait.
function cooldownLabel(until) {
  const minutes = Math.max(1, Math.ceil((until - Date.now()) / 60000));
  return minutes === 1 ? "about a minute" : `about ${minutes} minutes`;
}

function rateLimitMessage(error) {
  return `Launch Library is rate limiting this browser. It allows about 15 requests an hour. Try again in ${cooldownLabel(error.until || Date.now())}.`;
}

// Fetch fresh live data. `background` keeps current/cached content visible while
// refreshing; otherwise skeletons are already showing. A new refresh aborts any
// in-flight one (no duplicate loads); a superseded request resolves silently.
// `attempt` guards the one-time uncached-startup retry.
async function refreshData({ background = false, auto = false, attempt = 0, allowApi = true } = {}) {
  if (state.activeRequest) state.activeRequest.abort();
  const controller = new AbortController();
  state.activeRequest = controller;

  try {
    const result = await loadLaunchData({ signal: controller.signal, allowApi });
    if (state.activeRequest !== controller) return; // superseded by a newer refresh
    lastDataAt = Date.now();
    lastRefreshAt = Date.now();

    const { truncated, source, generatedAt, apiUsage } = result;
    // Filtered here, once, so every comparison below sees the same list that
    // renderManifest will show. Filtering only the on-screen side would make
    // the unchanged-check fail forever and re-render the page every tick.
    const launches = withoutFlown(result.launches);
    state.apiUsage = apiUsage || null;

    // An automatic tick that found nothing new should not disturb the page:
    // no re-render, no status banner, no scroll or pagination reset.
    const unchanged = auto && isSameManifest(launches, state.launches);
    if (unchanged) {
      clearLoadStatus();
      return;
    }

    const replacing = state.launches.length > 0 && state.dataSource !== "none";
    renderManifest(launches, truncated, source, generatedAt, {
      preservePagination: replacing,
      entrance: replacing ? "fade" : "stagger"
    });

    if (auto) {
      // The list changed while someone was looking at it, so say why it moved.
      setStatus("Launch list updated", "info");
    } else {
      clearLoadStatus();
    }
    openMissionFromUrl();
  } catch (error) {
    // A request we deliberately aborted because a newer one started: ignore.
    if (error?.name === "AbortError" && controller.signal.aborted) return;

    // No published snapshot yet, and we withheld the API because there is
    // already something usable on screen. That is the intended outcome, not a
    // failure. Settle the wording rather than dismissing: dismissing here was
    // wiping the "Showing saved launch data" banner a few hundred milliseconds
    // after it appeared, which is why it seemed to flash and vanish on reload.
    if (error?.noSnapshot) {
      lastRefreshAt = Date.now();
      const cached = getLaunchCache();
      if (isUsableCache(cached)) {
        setStatus(`Showing saved launch data from ${cacheAgeLabel(cached.ageMs)}.`, "warning");
      }
      return;
    }

    const cache = getLaunchCache();
    if (isUsableCache(cache)) {
      // Stale-but-usable cache stays visible with an honest, non-destructive note.
      if (state.dataSource !== "cache" || state.launches.length === 0) {
        renderManifest(cache.launches, cache.truncated, "cache", cache.publishedAt || cache.savedAt, { entrance: "none" });
      }
      setStatus(
        error?.rateLimited
          ? `Showing saved launch data from ${cacheAgeLabel(cache.ageMs)}. ${rateLimitMessage(error)}`
          : `Showing saved launch data from ${cacheAgeLabel(cache.ageMs)} because the update failed.`,
        "warning"
      );
    } else if (error?.rateLimited) {
      // Retrying is guaranteed to fail and would extend the cooldown, so stop.
      setStatus(rateLimitMessage(error), "error");
      if (state.launches.length === 0) renderLoadError();
      signalBootReady();
    } else if (!background && attempt === 0) {
      // No usable cache on first load: retry exactly once after a short delay.
      setStatus("Launch data didn't load. Retrying…", "loading");
      window.setTimeout(() => {
        if (!state.usingDemo && state.launches.length === 0) {
          refreshData({ background: false, attempt: 1 });
        }
      }, STARTUP_RETRY_DELAY_MS);
    } else {
      setStatus("Launch data didn't load. It will retry automatically.", "error");
      if (state.launches.length === 0) renderLoadError();
      signalBootReady();
    }
  } finally {
    if (state.activeRequest === controller) {
      state.activeRequest = null;
      syncAboutStatus();
    }
  }
}

// Debug only. Lives in the footer rather than the More menu because it is not a
// feature: it swaps the real launch data for the bundled sample missions so the
// whole UI can be exercised offline. Toggling it off returns to real data.
// The real manifest, held in memory while debug data is on, so switching back
// is instant and costs nothing. Toggling debug must never spend a request.
let realManifest = null;

// True from the moment Debug is pressed until its data has painted. state.usingDemo
// only flips inside renderManifest, so during the wait every "are we in debug
// mode?" check would answer no: an automatic tick could fire, and its live
// result could land on top of the debug render and silently drop the user back
// out. This closes that window from both sides.
let debugPending = false;

function inDebugMode() {
  return state.usingDemo || debugPending;
}

function toggleDebugData() {
  if (state.usingDemo) {
    if (realManifest) {
      renderManifest(realManifest.launches, realManifest.truncated, realManifest.source, realManifest.dataTime, {
        entrance: "move"
      });
      setStatus("Debug data off.", "debug");
    } else {
      // Nothing was loaded before debug was switched on, so there is nothing to
      // restore; go through the normal path, which prefers the saved data.
      startInitialLoad();
    }
    syncDebugToggle();
    return;
  }

  if (!state.usingDemo && state.launches.length > 0) {
    realManifest = {
      launches: state.launches,
      truncated: state.truncated,
      source: state.dataSource,
      dataTime: state.lastUpdated
    };
  }
  useDebugData();
  syncDebugToggle();
}

// The busy flag was passed by useDebugData but this function took no arguments,
// so the button kept its idle label and aria-pressed="false" for the whole
// mirror round trip: it read as broken and invited a second press.
function syncDebugToggle({ busy = false } = {}) {
  const btn = els.btnUseDemo;
  if (!btn) return;
  const on = state.usingDemo || busy;
  btn.classList.toggle("is-active", on);
  btn.classList.toggle("is-busy", busy);
  btn.setAttribute("aria-pressed", String(on));
  btn.textContent = busy
    ? "Loading debug data…"
    : state.usingDemo
      ? "Debug data on"
      : "Debug data";
}

// Debug data now comes from The Space Devs' development mirror, which they run
// for exactly this purpose and which is not meaningfully rate limited. It
// carries real missions rather than the handful of bundled samples, at the cost
// of being a cached dataset that can be days out of date. The bundled set stays
// as the offline fallback, so the switch still works with no network at all.
//
// Neither source is ever written to the launch cache: renderManifest only does
// that for a live source, so debug data cannot contaminate the real dashboard.
async function useDebugData() {
  if (state.activeRequest) {
    state.activeRequest.abort();
    state.activeRequest = null;
  }

  // Claim debug mode before awaiting anything, so a scheduled tick during the
  // wait cannot race in and repaint over the result.
  debugPending = true;
  // Paint the pressed state immediately too: the label used to change only once
  // the mirror answered, so a slow response read as a dead button.
  syncDebugToggle({ busy: true });
  setStatus("Loading debug data from the development mirror\u2026", "debug");

  try {
    const result = await fetchDevLaunches({});
    renderManifest(result.launches, result.truncated, "demo", result.generatedAt, { entrance: "stagger" });
    setStatus(
      `Debug data: ${result.launches.length} launches from the development mirror. It can be out of date.`,
      "debug"
    );
  } catch {
    renderManifest(getDemoLaunches(), false, "demo", Date.now(), { entrance: "stagger" });
    setStatus(
      `Debug data: ${state.launches.length} sample missions. The development mirror is unreachable.`,
      "debug"
    );
  } finally {
    // In a finally block: leaving this set would pause automatic updating for
    // the rest of the session, which is a far worse failure than a debug load
    // that did not work.
    debugPending = false;
  }

  syncDebugToggle();
  openMissionFromUrl();
}

// ----- Organization tabs / tiles ------------------------------------------

function setActiveOrg(org) {
  state.activeOrg = org;
  // A country picked from the full list belongs under the Countries tabs.
  if (org !== ORG.ALL) state.groupBy = countryFromKey(org) ? "country" : "provider";
  state.visibleCount = DEFAULT_VISIBLE;
  applyFilters();
  renderOverview();
  renderOrgControls();
  renderResults({ entrance: "move" });
  updateHeroSpotlight();
  savePreferences();
}

// Switch the tabs and tiles between providers and countries. A choice made in the
// other list would have no tab here, so it goes back to every launch.
function setGroupBy(group) {
  if (group === state.groupBy) return;
  state.groupBy = group;
  setActiveOrg(ORG.ALL);
}

function toggleOrg(org) {
  // Clicking the already-active organization returns to All launches.
  setActiveOrg(state.activeOrg === org ? ORG.ALL : org);
}

// ----- Filters & reveal ---------------------------------------------------

function onFilterChange() {
  state.visibleCount = DEFAULT_VISIBLE; // reset reveal whenever the result set changes
  applyFilters();
  renderResults({ entrance: "move" });
  renderOverview();
  renderOrgControls();
  updateHeroSpotlight();
  // The search box is left alone, which keeps its caret where it is.
}

// One choice from one of the menus.
function setFilter(key, value) {
  if (state[key] === value) return;
  state[key] = value;
  if (key !== "dateMode") {
    onFilterChange();
    return;
  }
  // How times are written changes nothing about which launches are shown, so the
  // cards already revealed stay revealed.
  savePreferences();
  renderAll();
  paintHeroWeather();
  const open = state.selectedLaunchId && findLaunch(state.selectedLaunchId);
  if (open) paintDetails(open);
}

function resetFilters() {
  resetFilterState();
  state.visibleCount = DEFAULT_VISIBLE;
  applyFilters();
  renderResults({ entrance: "move" });
  renderOverview();
  renderOrgControls();
  updateHeroSpotlight();
  updateInputsFromState();
  setStatus("Filters reset", "success");
  // The button that did this has just been disabled or removed along with the
  // filters, so hand focus to the count it changed.
  if (document.activeElement === document.body) els.resultsMeta.focus?.({ preventScroll: true });
}

// Random honors every active filter by picking from the full filtered manifest,
// never just the visible page, and opens what it picked. The list underneath is
// left alone: revealing down to the pick could put 300 cards on the page for a
// mission that was about to be covered by its own details view.
function randomMission() {
  const pool = state.filteredLaunches;
  if (pool.length === 0) {
    if (state.launches.length === 0) {
      setStatus("No launches have loaded yet.", "warning");
    } else {
      setStatus("No missions match your filters.", "warning");
    }
    return;
  }

  const pick = pool[Math.floor(Math.random() * pool.length)];

  const card = document.querySelector(`[data-launch-id=${JSON.stringify(pick.id)}]`);
  if (card) {
    replay(card, "is-flash");
  }

  openDetails(pick.id, els.btnRandom);
}

function openAbout(opener) {
  els.aboutContent.innerHTML = buildAboutContent(aboutStatus());
  els.aboutModal.setAttribute("aria-labelledby", "aboutTitle");
  openOverlay(els.aboutModal, { returnFocusTo: opener || els.btnAbout });
  els.aboutContent.querySelectorAll(".about-figure strong").forEach((el) => rollNumber(el, 0, Number(el.textContent), 700));
}

// Where the data stands: when it last changed and which copy this is.
function aboutStatus() {
  const source = ["Loaded from", dataSourceLabel()];
  if (inDebugMode()) return { tone: "debug", facts: [source, ["Automatic updates", "Paused"]] };
  const published = publishedAt();
  return {
    tone: state.dataSource === "snapshot" || state.dataSource === "live" ? "ok" : "saved",
    facts: [
      ["Last change", published ? cacheAgeLabel(Math.max(0, Date.now() - published)) : "Not loaded yet"],
      ...(published ? [["Updated", formatCompactDate(published)]] : []),
      source
    ]
  };
}

function syncAboutStatus() {
  if (!els.aboutModal?.classList.contains("is-open")) return;
  const strip = els.aboutContent.querySelector("[data-about-status]");
  if (strip) strip.innerHTML = aboutStatusHtml(aboutStatus());
}

function openLegend(opener) {
  els.legendModal.setAttribute("aria-labelledby", "legendTitle");
  openOverlay(els.legendModal, { returnFocusTo: opener || els.btnLegend });
}

let colorCustomizerWired = false;
const colorableProviders = () => providerTotals(state.launches, orgTags);

// Every provider, grouped by country, with a search box. Opened from the button
// beside the tabs and from the last tile in Mission overview.
function openProviders(opener) {
  els.providersContent.innerHTML = buildDirectoryHtml(state.launches, state.activeOrg);
  openOverlay(els.providersModal, { returnFocusTo: opener });
}

function setupProviders() {
  if (!els.providersModal || !els.providersContent) return;
  els.btnProviders?.addEventListener("click", (event) => openProviders(event.currentTarget));

  const choose = (key) => {
    closeOverlay();
    setActiveOrg(key);
  };
  const search = (value) => filterByText(els.providersContent, value, { item: ".directory-item", group: ".directory-group" });

  els.providersContent.addEventListener("click", (event) => {
    const item = event.target.closest("[data-org]");
    if (item) choose(item.getAttribute("data-org"));
  });
  els.providersContent.addEventListener("input", (event) => search(event.target.value));
  // Enter takes the first match, so typing "isro" and pressing it is enough.
  els.providersContent.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.target.id !== "providerSearch" || !event.target.value.trim()) return;
    event.preventDefault();
    const first = search(event.target.value);
    if (first) choose(first.getAttribute("data-org"));
  });
}

function openColorCustomizer(opener) {
  if (!els.orgColorsModal || !els.orgColorsContent) return;
  els.orgColorsContent.innerHTML = buildColorCustomizerContent(colorableProviders());
  if (!colorCustomizerWired) {
    // Live preview happens automatically (changing the :root tokens restyles
    // every badge/pill/tile); no dashboard re-render is required.
    wireColorCustomizer(els.orgColorsContent, colorableProviders);
    colorCustomizerWired = true;
  }
  els.orgColorsModal.setAttribute("aria-labelledby", "orgColorsTitle");
  openOverlay(els.orgColorsModal, { returnFocusTo: opener || els.btnCustomizeColors });
}

// ----- Calendar export & share links --------------------------------------

function downloadCalendar(id) {
  const launch = findLaunch(id);
  if (!launch) return;
  const ics = isApproximateNet(launch) ? null : buildICS(launch);
  if (!ics) {
    setStatus("This launch has no confirmed date, so it can't be added to a calendar.", "warning");
    return;
  }
  try {
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = icsFilename(launch);
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Revoke after the click has a chance to start the download.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus(`Calendar event downloaded for ${shortName(launch)}`, "success");
  } catch {
    setStatus("Couldn't create the calendar file.", "error");
  }
}

async function copyMissionLink(id) {
  const launch = findLaunch(id);
  if (!launch) return;
  const url = buildMissionUrl(window.location.href, id);
  let copied = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(url);
      copied = true;
    }
  } catch {
    copied = false;
  }
  if (!copied) {
    // Graceful fallback: a temporary textarea + execCommand for older browsers.
    try {
      const ta = document.createElement("textarea");
      ta.value = url;
      ta.setAttribute("readonly", "");
      ta.style.position = "absolute";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      copied = document.execCommand && document.execCommand("copy");
      ta.remove();
    } catch {
      copied = false;
    }
  }
  if (copied) setStatus("Mission link copied", "success");
  else setStatus(`Couldn't copy the link: ${url}`, "info");
}

// ----- Mission deep links (?mission=<id>) ---------------------------------

// Open the mission referenced by the current URL, if any, once data is loaded.
async function openMissionFromUrl() {
  const id = parseMissionId(window.location.search);
  if (!id) return;
  // Every load calls this. Opening again what is already open tore the view down
  // and rebuilt it under the reader, and left its weather stuck on loading.
  if (state.selectedLaunchId === id && isOverlayOpen(els.detailsModal)) return;
  if (findLaunch(id)) {
    openDetails(id, null, { fromUrl: true });
    return;
  }

  // A shared link outlives the launch it points at. Once it has flown it is on the
  // History page, which is where the link should lead.
  const flown = await isInHistory(id);
  if (parseMissionId(window.location.search) !== id) return; // moved on meanwhile
  if (flown) {
    window.location.replace(`history.html?launch=${encodeURIComponent(launchKey({ id }))}`);
    return;
  }
  history.replaceState({}, "", stripMissionParam(window.location.href));
  setStatus("This mission is no longer listed.", "warning");
}

async function isInHistory(id) {
  try {
    const response = await fetch(HISTORY_LIST, { cache: "no-cache" });
    const list = response.ok ? await response.json() : null;
    return Boolean(list?.launches?.some(([key]) => key === launchKey({ id })));
  } catch {
    return false;
  }
}

function onPopState() {
  const id = parseMissionId(window.location.search);
  if (id) {
    if (state.selectedLaunchId !== id) {
      const launch = findLaunch(id);
      if (launch) openDetails(id, null, { fromUrl: true });
    }
  } else if (isOverlayOpen(els.detailsModal)) {
    closeOverlay();
  }
}

// ----- Overlays -----------------------------------------------------------

function openSavedDrawer(opener) {
  renderDrawer();
  openOverlay(els.savedDrawer, { returnFocusTo: opener || els.btnSaved });
}

function findLaunch(id) {
  return (
    state.launches.find((l) => l.id === id) ||
    state.favorites.find((l) => l.id === id) ||
    null
  );
}

async function loadDetailsWeather(launch) {
  const mount = els.detailsContent.querySelector("[data-weather]");
  renderWeatherInto(mount, { status: "loading" });

  if (state.activeWeatherRequest) state.activeWeatherRequest.abort();
  const controller = new AbortController();
  state.activeWeatherRequest = controller;

  try {
    const result = await getWeatherForLaunch(launch, { signal: controller.signal });
    if (state.selectedLaunchId !== launch.id) return; // selection changed
    renderWeatherInto(els.detailsContent.querySelector("[data-weather]"), result);
  } catch (error) {
    if (error.name === "AbortError") return;
    renderWeatherInto(els.detailsContent.querySelector("[data-weather]"), { status: "error" });
  } finally {
    if (state.activeWeatherRequest === controller) state.activeWeatherRequest = null;
  }
}

function openDetails(id, opener, { fromUrl = false } = {}) {
  const launch = findLaunch(id);
  if (!launch) return;
  // Before anything else, so the previous view's own clean-up sees its own state.
  if (isOverlayOpen(els.detailsModal)) closeOverlay();
  state.selectedLaunchId = id;
  els.detailsModal.setAttribute("aria-labelledby", "detailsTitle");

  // Reflect the open mission in the URL (?mission=<id>) without reloading, so
  // the link is shareable and the Back button closes the modal. When opened
  // FROM the URL (deep link or popstate) we don't push a new entry.
  if (!fromUrl) {
    try {
      history.pushState({ mission: id }, "", buildMissionUrl(window.location.href, id));
    } catch {
      // history may be unavailable (e.g. file://) — degrade silently.
    }
  }

  const fromDrawer = opener ? els.savedDrawer.contains(opener) : false;
  openOverlay(els.detailsModal, {
    returnFocusTo: fromDrawer ? els.btnSaved : opener,
    onClose: () => {
      state.selectedLaunchId = null;
      if (state.activeWeatherRequest) {
        state.activeWeatherRequest.abort();
        state.activeWeatherRequest = null;
      }
      // Put the address back. An entry this view added is stepped back out of:
      // rewriting it instead left a copy of the page behind for every mission
      // opened, and Back then appeared to do nothing that many times.
      if (parseMissionId(window.location.search) !== id) return;
      try {
        if (history.state?.mission === id) history.back();
        else history.replaceState({}, "", stripMissionParam(window.location.href));
      } catch {
        /* ignore */
      }
    }
  });

  paintDetails(launch);
}

// ----- Timers & wiring ----------------------------------------------------

function startCountdownTicker() {
  if (state.countdownTimer) window.clearInterval(state.countdownTimer);
  state.countdownTimer = window.setInterval(() => {
    updateCountdownNodes();
    refreshFooterMeta();
  }, 1000);
}

// Organization tabs: roving-tabindex keyboard navigation.
function setupOrgTabs() {
  if (!els.orgTabs) return;
  // Asked each time: which tabs there are depends on the launches.
  const tabsNow = () => Array.from(els.orgTabs.querySelectorAll("[data-org]"));

  els.orgTabs.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-org]");
    if (!tab) return;
    setActiveOrg(tab.getAttribute("data-org"));
  });

  els.orgTabs.addEventListener("keydown", (event) => {
    const tabs = tabsNow();
    const current = tabs.indexOf(event.target.closest("[data-org]"));
    if (current < 0) return;
    let next = current;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (current + 1) % tabs.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (current - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    const key = tabs[next].getAttribute("data-org");
    setActiveOrg(key);
    tabsNow().find((tab) => tab.getAttribute("data-org") === key)?.focus();
  });
}

// Panels opened from the More menu hand focus back to the More button: the item
// that was pressed sits inside a menu that has closed, so it cannot take it.
function menuButton() {
  return els.moreMenu?.querySelector?.("summary") || null;
}

function closeMoreMenu() {
  if (els.moreMenu) els.moreMenu.open = false;
}

function setupMoreMenu() {
  if (!els.moreMenu) return;
  // Close the disclosure after any outside click.
  document.addEventListener("pointerdown", (event) => {
    if (els.moreMenu.open && !els.moreMenu.contains(event.target)) closeMoreMenu();
  });
  // Escape closes the menu and restores focus to the More button.
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !els.moreMenu.open) return;
    closeMoreMenu();
    els.moreMenu.querySelector("summary")?.focus();
  });
}

// Mission insights disclosure: accessible button with aria-expanded, defaulting
// to collapsed on small screens so mobile stays compact.
function setupInsights() {
  if (!els.insightsToggle || !els.insightsBody) return;

  const setOpen = (open, { animate = false } = {}) => {
    els.insightsToggle.setAttribute("aria-expanded", String(open));
    if (!animate) {
      els.insightsBody.hidden = !open;
      return;
    }
    // ANIM-13. The chips cascade only when the section is opened, not each time
    // they are rebuilt with new numbers.
    slideToggle(els.insightsBody, open);
    if (open) replay(els.insightsBody, "is-revealing", 700);
  };

  // A remembered choice wins over the screen-size default, so collapsing the
  // strip survives a reload instead of springing back open on every visit.
  const mobile = window.matchMedia && window.matchMedia("(max-width: 640px)").matches;
  setOpen(typeof state.insightsOpen === "boolean" ? state.insightsOpen : !mobile);

  els.insightsToggle.addEventListener("click", () => {
    const open = els.insightsToggle.getAttribute("aria-expanded") !== "true";
    setOpen(open, { animate: true });
    state.insightsOpen = open;
    savePreferences();
  });
}

function attachEventListeners() {
  if (els.btnUseDemo) els.btnUseDemo.addEventListener("click", () => toggleDebugData());
  if (els.btnAbout)
    els.btnAbout.addEventListener("click", () => {
      closeMoreMenu();
      openAbout(menuButton());
    });
  if (els.btnLegend)
    els.btnLegend.addEventListener("click", () => {
      closeMoreMenu();
      openLegend(menuButton());
    });
  if (els.btnCustomizeColors)
    els.btnCustomizeColors.addEventListener("click", (e) => openColorCustomizer(e.currentTarget));

  els.btnClearFilters.addEventListener("click", resetFilters);
  els.btnRandom.addEventListener("click", randomMission);
  els.btnSaved.addEventListener("click", (e) => openSavedDrawer(e.currentTarget));
  els.btnClearFavorites.addEventListener("click", clearFavorites);
  els.btnLoadMore.addEventListener("click", () => {
    // Increment by 10, clamped to the filtered total. Append only the new cards
    // so existing cards (and scroll position) stay stable; only new ones animate.
    state.visibleCount = Math.min(state.visibleCount + LOAD_MORE_STEP, state.filteredLaunches.length);
    renderResults({ append: true });
    renderOverview();
  });
  els.btnShowAll.addEventListener("click", () => {
    state.visibleCount = state.filteredLaunches.length;
    renderResults({ append: true });
    renderOverview();
  });

  els.keyword.addEventListener("input", (e) => {
    state.keyword = e.target.value;
    syncSearchClear();
    onFilterChange();
  });
  if (els.btnClearSearch) {
    els.btnClearSearch.addEventListener("click", () => {
      state.keyword = "";
      state.visibleCount = DEFAULT_VISIBLE;
      applyFilters();
      renderResults({ entrance: "move" });
      renderOverview();
      updateHeroSpotlight();
      updateInputsFromState();
      els.keyword.focus();
    });
  }
  // Delegated clicks for dynamically rendered controls.
  document.addEventListener("click", (event) => {
    if (event.target.closest("[data-status-action]")) {
      runStatusAction();
      return;
    }
    const statusClose = event.target.closest("[data-status-close]");
    if (statusClose) {
      dismissStatus();
      return;
    }

    const overlayClose = event.target.closest("[data-overlay-close]");
    if (overlayClose) {
      closeOverlay();
      return;
    }

    const retry = event.target.closest("[data-retry]");
    if (retry) {
      refreshData({ background: true });
      return;
    }

    if (event.target.closest("[data-clear-filters]")) {
      resetFilters();
      return;
    }

    // The × on one filter. It hides itself, so focus goes to the filter's button.
    const clearFilter = event.target.closest("[data-clear-filter]");
    if (clearFilter) {
      const key = clearFilter.getAttribute("data-clear-filter");
      setFilter(key, "all");
      document.querySelector(`[data-menu="${key}"]`)?.focus({ preventScroll: true });
      return;
    }

    const groupButton = event.target.closest("[data-group-by]");
    if (groupButton) {
      setGroupBy(groupButton.getAttribute("data-group-by"));
      return;
    }

    // Overview tiles: a provider or country toggles, and the last opens the list.
    const moreTile = event.target.closest('.overview-tile[data-action="providers"]');
    if (moreTile) {
      openProviders(moreTile);
      return;
    }
    const orgTile = event.target.closest(".overview-tile[data-org]");
    if (orgTile) {
      toggleOrg(orgTile.getAttribute("data-org"));
      return;
    }
    const calendarBtn = event.target.closest("[data-calendar-id]");
    if (calendarBtn) {
      downloadCalendar(calendarBtn.getAttribute("data-calendar-id"));
      return;
    }

    const shareBtn = event.target.closest("[data-share-id]");
    if (shareBtn) {
      copyMissionLink(shareBtn.getAttribute("data-share-id"));
      return;
    }

    const detailsBtn = event.target.closest("[data-details-id]");
    if (detailsBtn) {
      openDetails(detailsBtn.getAttribute("data-details-id"), detailsBtn);
      return;
    }

    const favBtn = event.target.closest("[data-favorite-id]");
    if (favBtn) {
      const id = favBtn.getAttribute("data-favorite-id");
      const launch = findLaunch(id);
      if (!launch) return;
      if (isFavorite(id)) {
        // ANIM-17. In the saved drawer the card slides out first, then the ones
        // below it move up. Anywhere else there is no card to take away.
        const savedCard = favBtn.closest?.(".saved-card");
        if (savedCard && !prefersReducedMotion()) {
          savedCard.classList.add("is-removing");
          window.setTimeout(() => removeFavorite(id), 180);
        } else {
          removeFavorite(id);
        }
      } else {
        addFavorite(launch);
      }
    }
  });
}

// ----- Boot --------------------------------------------------------------

function init() {
  // ANIM-01: startup title shimmer -> hand-off -> section reveal. Guarded so a
  // boot failure can never leave the dashboard hidden behind the overlay.
  // Hold before boot so any banner raised during startup keeps its full ten
  // seconds from the moment the dashboard is actually visible.
  holdStatusCountdown();
  try {
    setupBoot();
    onBootRevealed(releaseStatusCountdown);
  } catch {
    document.documentElement?.classList?.remove("is-booting");
    document.getElementById("bootScreen")?.remove?.();
    releaseStatusCountdown();
  }
  migrateLegacyStorage();
  applyOrgColors(); // apply saved/default organization accents before first paint
  loadPreferences();
  loadFavorites();
  updateInputsFromState();
  applyFilters();
  state.nextLaunch = state.filteredLaunches[0] || null;
  renderAll();
  attachEventListeners();
  setupStatusBanner();
  setupImageFallback();
  setupMenus(els.menu, els.menuScrim, { menuFor, onSelect: setFilter });
  setupOrgTabs();
  setupProviders();
  setupMoreMenu();
  setupInsights();
  setupSearchHint(els.keyword, els.searchHint, {
    finds: (term) => state.launches.length === 0 || state.launches.some((launch) => matchesKeyword(launch, term))
  });
  window.addEventListener("popstate", onPopState);
  startCountdownTicker();
  setupStarfield();
  startInitialLoad();
  setupAutoRefresh();
  syncDebugToggle();
}

init();
