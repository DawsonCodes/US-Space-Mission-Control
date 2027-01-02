// Composition root: imports every module, owns the controller actions (favorites,
// loading, filters, reveal, overlays, weather orchestration, organization tabs),
// wires DOM events, and boots the app.

import {
  DEFAULT_VISIBLE,
  LOAD_MORE_STEP,
  AUTO_REFRESH_MS,
  API_FALLBACK_MIN_AGE_MS,
  SCHEDULE_MINUTES,
  SCHEDULE_GRACE_MS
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
import { applyFilters, withoutFlown } from "./filters.js";
import {
  loadLaunches as loadLaunchData,
  fetchPreviousLaunches,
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
import { setupStarfield } from "./starfield.js";
import { openOverlay, closeOverlay, isOverlayOpen } from "./modal.js";
import { keepFocus } from "./focus.js";
import { isApproximateNet } from "./net-precision.js";
import { getWeatherForLaunch, getRecordedWeatherForLaunch } from "./weather.js";
import { setRecordedWeather } from "./previous-store.js";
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
  updateResetState,
  syncSearchClear,
  syncGridFavorite,
  setLoadingState,
  renderHero,
  renderResults,
  renderOverview,
  renderOrgControls,
  renderCoverageNote,
  renderDrawer,
  renderSavedCount,
  buildDetailsContent,
  buildAboutContent,
  buildPreviousContent,
  buildPreviousDetail,
  buildWeatherHtml,
  favoriteButtonInner,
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

function refreshHero() {
  renderHero();
  paintHeroWeather();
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

function syncModalFavorite(id) {
  if (state.selectedLaunchId !== id) return;
  const btn = els.detailsContent.querySelector(`[data-favorite-id=${JSON.stringify(id)}]`);
  if (!btn) return;
  const fav = isFavorite(id);
  btn.classList.toggle("is-active", fav);
  btn.setAttribute("aria-pressed", String(fav));
  btn.innerHTML = favoriteButtonInner(fav);
}

// Shared reduced-motion probe for the JS-driven animation hooks.
function prefersReducedMotionUI() {
  try {
    return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  } catch {
    return false;
  }
}

// ANIM-16 — confetti burst from the star on every button bound to this mission.
// The button itself no longer jumps; the celebration is the particles.
const CONFETTI_BITS = 10;

function burstConfetti(id) {
  if (prefersReducedMotionUI()) return;
  try {
    document.querySelectorAll(`[data-favorite-id=${JSON.stringify(id)}]`).forEach((btn) => {
      const star = btn.querySelector?.(".fav-star");
      if (!star || typeof document.createElement !== "function") return;

      // The button clips its hover sheen, so open it up for the burst only.
      btn.classList?.add("is-bursting");

      for (let i = 0; i < CONFETTI_BITS; i += 1) {
        const bit = document.createElement("i");
        bit.className = "confetti-bit";
        // Even spread with a little jitter so it never looks mechanical.
        const angle = (i / CONFETTI_BITS) * Math.PI * 2 + Math.random() * 0.5;
        const distance = 16 + Math.random() * 14;
        bit.style.setProperty("--dx", `${Math.cos(angle) * distance}px`);
        bit.style.setProperty("--dy", `${Math.sin(angle) * distance}px`);
        bit.style.setProperty("--spin", `${Math.round(Math.random() * 240 - 120)}deg`);
        bit.style.setProperty("--delay", `${Math.round(Math.random() * 60)}ms`);
        bit.dataset.tone = String(i % 4); // gold / green / white / gold-dim
        star.appendChild(bit);
      }

      window.setTimeout(() => {
        btn.classList?.remove("is-bursting");
        star.querySelectorAll?.(".confetti-bit").forEach((b) => b.remove());
      }, 760);
    });
  } catch {
    /* decorative only — never break saving */
  }
}

function afterFavoriteChange(id) {
  saveFavorites();
  refreshHero();
  syncGridFavorite(id);
  renderOverview();
  renderOrgControls();
  renderDrawer();
  renderSavedCount();
  syncModalFavorite(id);
}

function addFavorite(launch) {
  if (!launch || !launch.id || isFavorite(launch.id)) return;
  state.favorites.unshift(launch);
  afterFavoriteChange(launch.id);
  burstConfetti(launch.id); // ANIM-16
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
  before.forEach((launch) => syncModalFavorite(launch.id));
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
      <strong>Couldn't load live launches</strong>
      <span>The launch data didn't load. It will retry automatically.</span>
      <button class="btn btn-primary" data-retry type="button">Retry</button>
    </div>
  `;
  els.resultsMeta.textContent = "Live data unavailable.";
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
// The snapshot is republished twice an hour, so the page re-reads it on that
// cadence instead of asking the user to press Refresh. It also checks when a
// backgrounded tab comes back, which is the case that used to show hours-old
// data until someone noticed.

let autoRefreshTimer = null;
let windowTicker = null;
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

function markRefreshed() {
  lastRefreshAt = Date.now();
  setRefreshWindow();
}

// When the data on screen was actually published. For the snapshot this is the
// workflow run time, which is identical for everyone, so the countdown reads
// the same in every tab and survives a reload. It falls back to this browser's
// last check only when there is no published stamp to anchor to.
function publishedAt() {
  const stamp = Number(state.lastUpdated);
  return Number.isFinite(stamp) && stamp > 0 ? stamp : 0;
}

// Whole minutes, rounded so the reading never sits on "0 minutes" while there
// is still time on the clock. Only used for the countdown, which is bounded by
// the schedule and never exceeds half an hour. The age is a different problem:
// a file that has not changed in six hours was reading "344 minutes ago", so
// that one goes through cacheAgeLabel and rolls up into hours and days.
function minutesLabel(ms) {
  const minutes = Math.max(1, Math.round(ms / 60000));
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

// The rolling window, in words. This replaced the Refresh button: there is
// nothing to press, so the UI's job is to show where the cycle stands.
function setRefreshWindow({ checking = false } = {}) {
  const el = els.refreshWindowText;
  if (!el) return;

  if (inDebugMode()) {
    els.refreshWindow?.setAttribute("data-state", "paused");
    el.textContent = "Debug data. Automatic updates paused.";
    return;
  }
  if (checking) {
    els.refreshWindow?.setAttribute("data-state", "checking");
    el.textContent = "Checking for new launch data…";
    return;
  }
  const published = publishedAt();
  if (!published && !lastRefreshAt) {
    els.refreshWindow?.setAttribute("data-state", "checking");
    el.textContent = "Loading launch data…";
    return;
  }

  // Two separate facts, and they were being conflated. The AGE comes from when
  // the data was published, which is honest and identical for everyone. The
  // COUNTDOWN comes from the workflow's own schedule, not from the age: a run
  // that finds nothing changed publishes nothing, so the age keeps growing while
  // the next check is still minutes away. Deriving the countdown from the age
  // meant it stuck on "due now" until something happened to change.
  const anchor = published || lastRefreshAt;
  const since = Math.max(0, Date.now() - anchor);
  const until = msUntilNextScheduledCheck();

  els.refreshWindow?.setAttribute("data-state", "idle");
  // "Last change" rather than "Updated": the file only moves when a launch does,
  // so a quiet day made a site that checks every half hour look abandoned.
  const age = `Last change ${cacheAgeLabel(since)}`;
  el.textContent = `${age}. Next check in ${minutesLabel(until)}.`;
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
        syncPreviousWindow();
      }
      scheduleNext();
    }, msUntilNextScheduledCheck());
  };
  scheduleNext();

  // Keep the countdown honest between refreshes without re-rendering anything.
  if (windowTicker) window.clearInterval(windowTicker);
  windowTicker = window.setInterval(() => setRefreshWindow(), 30000);

  // Completed launches ride the same cycle. The workflow republishes
  // data/previous.json every half hour whether or not anybody is looking, and
  // this keeps the stored window in step with it, so opening the panel shows
  // current data instead of fetching on demand.
  syncPreviousWindow();

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    setRefreshWindow();
    if (inDebugMode()) return;
    if (Date.now() - lastRefreshAt < AUTO_REFRESH_MS) return;
    refreshData({ background: true, auto: true, allowApi: apiWorthSpending() });
  });

  setRefreshWindow();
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

  // No notification for loading: the header readout and the skeletons say so.
  setRefreshWindow({ checking: true });

  try {
    const result = await loadLaunchData({ signal: controller.signal, allowApi });
    if (state.activeRequest !== controller) return; // superseded by a newer refresh
    lastDataAt = Date.now();
    markRefreshed();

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
      markRefreshed();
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
          ? `Showing cached launch data from ${cacheAgeLabel(cache.ageMs)}. ${rateLimitMessage(error)}`
          : `Showing cached launch data from ${cacheAgeLabel(cache.ageMs)} because the live refresh failed.`,
        "warning"
      );
    } else if (error?.rateLimited) {
      // Retrying is guaranteed to fail and would extend the cooldown, so stop.
      setStatus(rateLimitMessage(error), "error");
      if (state.launches.length === 0) renderLoadError();
      signalBootReady();
    } else if (!background && attempt === 0) {
      // No usable cache on first load: retry exactly once after a short delay.
      setStatus("Launch data didn't load. Retrying shortly…", "loading");
      window.setTimeout(() => {
        if (!state.usingDemo && state.launches.length === 0) {
          refreshData({ background: false, attempt: 1 });
        }
      }, STARTUP_RETRY_DELAY_MS);
    } else {
      setStatus("Couldn't load launch data. It will try again automatically.", "error");
      if (state.launches.length === 0) renderLoadError();
      signalBootReady();
    }
  } finally {
    if (state.activeRequest === controller) {
      state.activeRequest = null;
      setRefreshWindow();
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
        entrance: "fade"
      });
      setStatus("Debug data off. Showing real launch data again.", "debug");
    } else {
      // Nothing was loaded before debug was switched on, so there is nothing to
      // restore; go through the normal path, which prefers the saved data.
      startInitialLoad();
    }
    setRefreshWindow();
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
      `Debug data: ${result.launches.length} launches from the development mirror. That dataset can be out of date.`,
      "debug"
    );
  } catch {
    renderManifest(getDemoLaunches(), false, "demo", Date.now(), { entrance: "stagger" });
    setStatus(
      `Debug data: the development mirror is unreachable, so ${state.launches.length} bundled sample missions are shown.`,
      "debug"
    );
  } finally {
    // In a finally block: leaving this set would pause automatic updating for
    // the rest of the session, which is a far worse failure than a debug load
    // that did not work.
    debugPending = false;
  }

  setRefreshWindow();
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
  renderResults({ entrance: "fade" });
  updateHeroSpotlight();
  updateResetState();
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
  renderResults({ entrance: "fade" }); // quick container fade, no per-card replay
  renderOverview();
  renderOrgControls();
  updateHeroSpotlight();
  updateResetState(); // don't rewrite inputs (keeps the search caret in place)
}

function resetFilters() {
  state.keyword = "";
  state.activeOrg = "all";
  state.missionType = "all";
  state.flightType = "all";
  state.dateRange = "all";
  state.launchSite = "all";
  state.orbit = "all";
  state.sortMode = "soonest";
  state.visibleCount = DEFAULT_VISIBLE;
  applyFilters();
  renderResults({ entrance: "fade" });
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
      setStatus("Load some launches first so I have something to pick.", "warning");
    } else {
      setStatus("No matching missions available. Try changing or resetting your filters.", "warning");
    }
    return;
  }

  const pick = pool[Math.floor(Math.random() * pool.length)];

  const card = document.querySelector(`[data-launch-id=${JSON.stringify(pick.id)}]`);
  if (card) {
    card.classList.remove("is-flash");
    // Reflow so the animation can retrigger on repeated picks.
    void card.offsetWidth;
    card.classList.add("is-flash");
  }

  openDetails(pick.id, els.btnRandom);
}

function openAbout(opener) {
  els.aboutContent.innerHTML = buildAboutContent();
  els.aboutModal.setAttribute("aria-labelledby", "aboutTitle");
  openOverlay(els.aboutModal, { returnFocusTo: opener || els.btnAbout });
}

function openLegend(opener) {
  els.legendModal.setAttribute("aria-labelledby", "legendTitle");
  openOverlay(els.legendModal, { returnFocusTo: opener || els.btnLegend });
}

// ----- Previous launches (lazy) -------------------------------------------
// The list is fetched the first time the panel is opened and then cached, so a
// normal visit never spends an LL2 request on it.
let previousRequest = null;
let previousWeatherRequest = null;
// The window currently on screen, so the detail view and its recorded weather
// can be resolved without another fetch.
let previousLaunches = [];

async function loadPreviousInto({ force = false } = {}) {
  if (!els.previousContent) return;
  els.previousContent.innerHTML = buildPreviousContent([], { state: "loading" });

  if (previousRequest) previousRequest.abort();
  const controller = new AbortController();
  previousRequest = controller;

  try {
    const launches = await fetchPreviousLaunches({ signal: controller.signal, force });
    if (previousRequest !== controller) return; // superseded
    previousLaunches = launches;
    els.previousContent.innerHTML = buildPreviousContent(launches);
  } catch (error) {
    if (error?.name === "AbortError" && controller.signal.aborted) return;
    els.previousContent.innerHTML = buildPreviousContent([], {
      state: "error",
      message: error?.rateLimited
        ? rateLimitMessage(error)
        : "Couldn't load previous launches. The launch API may be busy. Try again in a moment.",
      retry: !error?.rateLimited
    });
  } finally {
    if (previousRequest === controller) previousRequest = null;
  }
}

// Recorded conditions are fetched at most once per launch, then written into
// the rolling store alongside it. Reopening a launch, or coming back to it in a
// later visit, costs no request at all; when the launch ages out of the window
// its snapshot is discarded with it.
async function loadRecordedWeather(launch) {
  const mount = () => els.previousContent?.querySelector("[data-previous-weather]");
  // Normally already published with the launch, so nothing is fetched at all.
  // The lookup below only runs for a launch the workflow has not covered yet.
  if (launch.weather) return;

  if (previousWeatherRequest) previousWeatherRequest.abort();
  const controller = new AbortController();
  previousWeatherRequest = controller;

  try {
    const result = await getRecordedWeatherForLaunch(launch, { signal: controller.signal });
    if (previousWeatherRequest !== controller) return; // superseded
    const node = mount();
    if (node) node.innerHTML = buildWeatherHtml(result, { recorded: true });

    // Only a real reading is worth keeping; a transient failure should retry.
    if (result.status !== "error") {
      launch.weather = result;
      previousLaunches = setRecordedWeather(launch.id, result);
    }
  } catch (error) {
    if (error?.name === "AbortError") return;
    const node = mount();
    if (node) node.innerHTML = buildWeatherHtml({ status: "error" }, { recorded: true });
  } finally {
    if (previousWeatherRequest === controller) previousWeatherRequest = null;
  }
}

// The element that actually scrolls is the panel, not the content inside it.
function previousPanel() {
  return els.previousContent?.closest?.("[data-overlay-panel]") || null;
}

// Where the list was, so Back returns to the same place in it.
let previousListScroll = 0;
let previousShownId = null;

function showPreviousDetail(id) {
  if (!els.previousContent) return;
  const launch = previousLaunches.find((l) => l.id === id);
  const panel = previousPanel();
  if (panel && !previousShownId) previousListScroll = panel.scrollTop;
  previousShownId = id;
  els.previousContent.innerHTML = buildPreviousDetail(launch, { weather: launch?.weather });
  if (panel) panel.scrollTop = 0;
  els.previousContent.querySelector?.("[data-previous-back]")?.focus?.({ preventScroll: true });
  if (launch) loadRecordedWeather(launch);
}

function showPreviousList() {
  if (!els.previousContent) return;
  if (previousWeatherRequest) {
    previousWeatherRequest.abort();
    previousWeatherRequest = null;
  }
  els.previousContent.innerHTML = buildPreviousContent(previousLaunches);
  const from = previousShownId;
  previousShownId = null;
  const panel = previousPanel();
  if (panel) panel.scrollTop = previousListScroll;
  if (from) {
    els.previousContent
      .querySelector?.(`[data-previous-id=${JSON.stringify(from)}]`)
      ?.focus?.({ preventScroll: true });
  }
}

// Pull the published completed-launch file into the rolling store. Reading it
// is a static same-origin request, so this is free and safe to do on the cycle
// rather than waiting for someone to open the panel.
async function syncPreviousWindow() {
  if (inDebugMode()) return;
  try {
    // Background sync: read the published file, never spend an API request.
    previousLaunches = await fetchPreviousLaunches({ allowApi: false });
    // If the panel happens to be open on its list view, keep it in step.
    if (isOverlayOpen(els.previousModal) && !els.previousContent?.querySelector?.("[data-previous-back]")) {
      keepFocus(els.previousContent, () => {
        els.previousContent.innerHTML = buildPreviousContent(previousLaunches);
      });
    }
  } catch {
    // Nothing published yet and nothing stored: the panel will say so if opened.
  }
}

function openPrevious(opener, { showId = null } = {}) {
  if (!els.previousModal || !els.previousContent) return;
  previousShownId = null;
  previousListScroll = 0;
  els.previousModal.setAttribute("aria-labelledby", "previousTitle");
  openOverlay(els.previousModal, {
    returnFocusTo: opener || menuButton(),
    onClose: () => {
      if (previousRequest) {
        previousRequest.abort();
        previousRequest = null;
      }
      if (previousWeatherRequest) {
        previousWeatherRequest.abort();
        previousWeatherRequest = null;
      }
    }
  });
  if (showId) showPreviousDetail(showId);
  else loadPreviousInto();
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
    setStatus("This launch has no confirmed date yet, so it can't be added to a calendar.", "warning");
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
    setStatus("Couldn't generate the calendar file in this browser.", "error");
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
  else setStatus(`This browser can't copy for you. The link is ${url}`, "info");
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

  // A shared link outlives the launch it points at. Once it has flown it is in
  // Previous launches, which is where the link should now lead.
  try {
    previousLaunches = await fetchPreviousLaunches({ allowApi: false });
  } catch {
    /* nothing published or stored; fall through to the message */
  }
  if (parseMissionId(window.location.search) !== id) return; // moved on meanwhile
  history.replaceState({}, "", stripMissionParam(window.location.href));
  if (previousLaunches.some((launch) => launch.id === id)) {
    openPrevious(null, { showId: id });
    setStatus("That mission has already flown. Here is how it went.", "info");
  } else {
    setStatus("That shared mission is no longer listed by Launch Library.", "warning");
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

function setupImageFallback() {
  document.addEventListener(
    "error",
    (event) => {
      const img = event.target;
      if (!(img instanceof HTMLImageElement)) return;
      // The detail views caption their picture, so the whole figure goes: a
      // caption crediting an image that never loaded is worse than none.
      const figure = img.closest(".details-media");
      if (figure) {
        const empty = document.createElement("div");
        empty.className = "details-media is-empty";
        empty.setAttribute("aria-hidden", "true");
        empty.textContent = "No mission image available";
        figure.replaceWith(empty);
        return;
      }
      const media = img.closest(".launch-card-media");
      if (!media) return;
      media.querySelector("img")?.remove();
      if (!media.querySelector(".media-fallback")) {
        const fallback = document.createElement("div");
        fallback.className = "media-fallback";
        fallback.textContent = "No mission image available";
        media.prepend(fallback);
      }
    },
    true
  );
}

// Native-select arrow state. Focus alone must NOT rotate the arrow (the CSS
// :focus-within rotation was removed); only an explicitly-open popup does, via
// the .is-open class. Because browsers don't expose a reliable "popup closed"
// event, we reset on change/blur/Escape/Alt+ArrowUp and on any outside click.
const selectWraps = [];

function closeAllSelectArrows(except) {
  selectWraps.forEach((wrap) => {
    if (wrap !== except) wrap.classList.remove("is-open");
  });
}

function setupSelectArrows() {
  document.querySelectorAll(".select-wrap").forEach((wrap) => {
    const select = wrap.querySelector("select");
    if (!select) return;
    selectWraps.push(wrap);
    const close = () => wrap.classList.remove("is-open");

    select.addEventListener("pointerdown", () => {
      const willOpen = !wrap.classList.contains("is-open");
      closeAllSelectArrows(wrap);
      wrap.classList.toggle("is-open", willOpen);
    });
    select.addEventListener("keydown", (event) => {
      if (event.key === "Escape" || event.key === "Tab") close();
      else if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) close();
      else if ([" ", "Enter", "ArrowDown", "ArrowUp"].includes(event.key)) wrap.classList.add("is-open");
    });
    select.addEventListener("change", close); // a choice closes the popup
    select.addEventListener("blur", close);
  });

  // Any click outside an open select resets the arrow.
  document.addEventListener("pointerdown", (event) => {
    if (!event.target.closest(".select-wrap")) closeAllSelectArrows(null);
  });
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

  let revealTimer = null;
  const setOpen = (open, { animate = false } = {}) => {
    els.insightsToggle.setAttribute("aria-expanded", String(open));
    els.insightsBody.hidden = !open;
    // ANIM-13: only cascade the chips when the section is actually opened —
    // NOT on every re-render (renderOverview rebuilds this markup on each
    // keystroke, which previously replayed the stagger constantly).
    if (revealTimer) window.clearTimeout(revealTimer);
    els.insightsBody.classList?.remove("is-revealing");
    if (open && animate) {
      void els.insightsBody.offsetWidth;
      els.insightsBody.classList?.add("is-revealing");
      revealTimer = window.setTimeout(() => els.insightsBody.classList?.remove("is-revealing"), 600);
    }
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
  if (els.btnPrevious)
    els.btnPrevious.addEventListener("click", () => {
      closeMoreMenu();
      openPrevious(menuButton());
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
      renderResults({ entrance: "fade" });
      renderOverview();
      updateHeroSpotlight();
      updateInputsFromState();
      els.keyword.focus();
    });
  }
  els.missionType.addEventListener("change", (e) => {
    state.missionType = e.target.value;
    onFilterChange();
  });
  if (els.flightType) {
    els.flightType.addEventListener("change", (e) => {
      state.flightType = e.target.value;
      onFilterChange();
    });
  }
  if (els.dateRange) {
    els.dateRange.addEventListener("change", (e) => {
      state.dateRange = e.target.value;
      onFilterChange();
    });
  }
  if (els.launchSite) {
    els.launchSite.addEventListener("change", (e) => {
      state.launchSite = e.target.value;
      onFilterChange();
    });
  }
  if (els.orbit) {
    els.orbit.addEventListener("change", (e) => {
      state.orbit = e.target.value;
      onFilterChange();
    });
  }
  els.sortMode.addEventListener("change", (e) => {
    state.sortMode = e.target.value;
    onFilterChange();
  });
  els.dateMode.addEventListener("change", (e) => {
    state.dateMode = e.target.value;
    savePreferences();
    // Time-mode change must NOT reset pagination — only reformat dates.
    renderAll();
    paintHeroWeather();
    if (state.selectedLaunchId) {
      const launch = findLaunch(state.selectedLaunchId);
      if (launch) paintDetails(launch);
    }
  });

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

    const previousRetry = event.target.closest("[data-previous-retry]");
    if (previousRetry) {
      loadPreviousInto({ force: true });
      return;
    }

    const previousDetails = event.target.closest("[data-previous-id]");
    if (previousDetails) {
      showPreviousDetail(previousDetails.getAttribute("data-previous-id"));
      return;
    }

    if (event.target.closest("[data-previous-back]")) {
      showPreviousList();
      return;
    }

    // "Clear all" affordance inside the active-filter summary.
    const clearFiltersBtn = event.target.closest("[data-clear-filters]");
    if (clearFiltersBtn) {
      resetFilters();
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
        // ANIM-17: if the click came from the saved drawer, let the card collapse
        // before the list re-renders; elsewhere remove immediately.
        const savedCard = favBtn.closest?.(".saved-card");
        if (savedCard && !prefersReducedMotionUI()) {
          savedCard.classList.add("is-removing");
          window.setTimeout(() => removeFavorite(id), 200);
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
  setupSelectArrows();
  setupOrgTabs();
  setupProviders();
  setupMoreMenu();
  setupInsights();
  setupSearchHint(els.keyword);
  window.addEventListener("popstate", onPopState);
  startCountdownTicker();
  setupStarfield();
  startInitialLoad();
  setupAutoRefresh();
  syncDebugToggle();
}

init();
