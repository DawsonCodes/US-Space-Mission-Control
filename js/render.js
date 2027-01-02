// Rendering layer: owns the cached DOM references and every function that writes
// markup to the page (hero spotlight, mission-overview tiles, schedule cards,
// results counts, saved drawer, details modal, weather snippets, countdowns,
// status banner). It builds overlay *content* but never drives overlay
// mechanics (that lives in modal.js).

import { state } from "./state.js";
import {
  escapeHtml,
  safeUrl,
  formatNet,
  getCountdownText,
  getCountdownParts,
  validTimeZone
} from "./utils.js";
import { isFavorite } from "./storage.js";
import { apiUsageThisSession } from "./api.js";
import { activeFilterCount, baseManifest, matchesDateRange } from "./filters.js";
import { menuValueLabel } from "./filter-options.js";
import { fadeInPhotos, glide, keepPhotos, prefersReducedMotion, replay, revealOnScroll, rollNumber, slideHighlight, stretch } from "./motion.js";
import {
  daysUntilLabel,
  hasFlown,
  hasLaunchTime,
  netPeriodLabel,
  netPrecisionKind
} from "./net-precision.js";
import { keepFocus } from "./focus.js";
import { WEATHER_FORECAST_DAYS } from "./config.js";
import {
  orgTags,
  rocketKey,
  rocketVersion,
  classifyMissionType,
  flightType,
  normalizeStatus,
  statusBadgeClass
} from "./organizations.js";
import { countCountries, countryTotals, orgColor, providerTotals } from "./providers.js";
import { buildTabsHtml, buildTilesHtml, TILE_COUNT, totalsFor } from "./provider-view.js";
import { resolveLaunchImage, launchImageAlt } from "./images.js";
import {
  accentAttrs,
  buildWeatherHtml,
  detailDate,
  detailsMediaHtml,
  flightTypeBadgeHtml,
  missionTypeBadgeHtml,
  orgBadgesHtml,
  padMapSectionHtml,
  globeLinkHtml
} from "./launch-view.js";
import { createStatusTimer, statusDuration } from "./status-timer.js";

export const els = {
  status: document.getElementById("status"),
  keyword: document.getElementById("keyword"),
  searchHint: document.getElementById("searchHint"),
  filterCount: document.getElementById("filterCount"),
  menu: document.getElementById("menu"),
  menuScrim: document.getElementById("menuScrim"),
  results: document.getElementById("results"),
  resultsMeta: document.getElementById("resultsMeta"),
  upNext: document.getElementById("upNext"),
  coverageNote: document.getElementById("coverageNote"),
  overviewStats: document.getElementById("overviewStats"),
  overviewTiles: document.getElementById("overviewTiles"),
  overviewNote: document.getElementById("overviewNote"),
  insightsToggle: document.getElementById("insightsToggle"),
  insightsBody: document.getElementById("insightsBody"),
  insightsChips: document.getElementById("insightsChips"),
  orgTabs: document.getElementById("orgTabs"),
  btnProviders: document.getElementById("btnProviders"),
  providersModal: document.getElementById("providersModal"),
  providersContent: document.getElementById("providersContent"),
  btnCustomizeColors: document.getElementById("btnCustomizeColors"),
  orgColorsModal: document.getElementById("orgColorsModal"),
  orgColorsContent: document.getElementById("orgColorsContent"),
  moreMenu: document.getElementById("moreMenu"),
  nextLaunchCard: document.getElementById("nextLaunchCard"),
  footerMeta: document.getElementById("footerMeta"),
  btnUseDemo: document.getElementById("btnUseDemo"),
  btnAbout: document.getElementById("btnAbout"),
  btnLegend: document.getElementById("btnLegend"),
  aboutModal: document.getElementById("aboutModal"),
  aboutContent: document.getElementById("aboutContent"),
  legendModal: document.getElementById("legendModal"),
  btnClearFilters: document.getElementById("btnClearFilters"),
  btnRandom: document.getElementById("btnRandom"),
  btnSaved: document.getElementById("btnSaved"),
  savedCount: document.getElementById("savedCount"),
  btnLoadMore: document.getElementById("btnLoadMore"),
  btnShowAll: document.getElementById("btnShowAll"),
  savedDrawer: document.getElementById("savedDrawer"),
  drawerList: document.getElementById("drawerList"),
  drawerCount: document.getElementById("drawerCount"),
  btnClearFavorites: document.getElementById("btnClearFavorites"),
  detailsModal: document.getElementById("detailsModal"),
  detailsContent: document.getElementById("detailsContent"),
  btnClearSearch: document.getElementById("btnClearSearch")
};

// ----- Notifications ------------------------------------------------------
// One small message at a time, for things the page does not already show:
// something the reader just did, or something that went wrong. An ordinary load
// says nothing, because the header already reports when the data last changed.
//
// Most leave on their own after long enough to read them. Hovering or focusing
// one holds it. "loading" and "error" stay until replaced or dismissed.

const STATUS_TICK_MS = 200;
const PERSISTENT_TONES = new Set(["loading", "error"]);
const statusTimer = createStatusTimer();
let statusInterval = null;
let statusMs = 0;
let statusAction = null;

const STATUS_ICONS = {
  success: '<path d="m5 10.5 3.4 3.4L15 7" />',
  info: '<path d="M10 9.2v4.6M10 6.3v.1" />',
  warning: '<path d="M10 5.8v5M10 13.9v.1" />',
  error: '<path d="m6.5 6.5 7 7M13.5 6.5l-7 7" />',
  removed: '<path d="M6 10h8" />',
  loading: '<path d="M10 4a6 6 0 1 1-6 6" />'
};
STATUS_ICONS.debug = STATUS_ICONS.warning;

function statusIconHtml(tone) {
  return `<span class="status-icon" aria-hidden="true"><svg viewBox="0 0 20 20" focusable="false">${STATUS_ICONS[tone] || STATUS_ICONS.info}</svg></span>`;
}

// The startup overlay covers the dashboard for at least three seconds, so a
// banner set during it was already a third spent before anyone could read it,
// and a short boot could burn most of it. While held, a banner is written but
// kept off screen and its time does not start; releasing reveals it and starts
// the full duration from that moment.
//
// Keeping it off screen matters as much as the timing. The startup overlay is
// see-through so the stars show, which means anything fixed on the page shows
// through it too, and the notification lives outside the .shell that
// .is-booting hides.
let statusHeld = false;
let heldTone = null;
let heldReveal = false;

export function holdStatusCountdown() {
  statusHeld = true;
}

export function releaseStatusCountdown() {
  if (!statusHeld) return;
  statusHeld = false;
  const el = els.status;
  // Reveal now, so the entrance plays as the dashboard appears.
  if (heldReveal && el && el.innerHTML) el.hidden = false;
  heldReveal = false;
  if (heldTone && !PERSISTENT_TONES.has(heldTone) && el && !el.hidden) {
    runStatusTimer();
  }
  heldTone = null;
}

function clearStatusInterval() {
  if (statusInterval) {
    window.clearInterval(statusInterval);
    statusInterval = null;
  }
}

function runStatusTimer() {
  clearStatusInterval();
  statusTimer.start(statusMs);
  statusInterval = window.setInterval(() => {
    if (statusTimer.isExpired()) dismissStatus();
  }, STATUS_TICK_MS);
}

export function dismissStatus() {
  clearStatusInterval();
  statusTimer.stop();
  statusAction = null;
  const el = els.status;
  // A message raised and then withdrawn during startup must not appear when the
  // dashboard is revealed. It is hidden, so the check below would skip it.
  if (heldReveal) {
    heldReveal = false;
    heldTone = null;
    if (el) {
      el.innerHTML = "";
      delete el.dataset.tone;
    }
    return;
  }
  if (!el || el.hidden) return;

  const collapse = () => {
    // A new message can arrive while the old one is fading. setStatus takes the
    // class off, so its absence means this clean-up is no longer wanted.
    if (!el.classList.contains("is-leaving")) return;
    el.hidden = true;
    el.classList.remove("is-leaving");
    el.innerHTML = "";
    delete el.dataset.tone;
  };

  el.classList.add("is-leaving");
  if (prefersReducedMotion()) collapse();
  else window.setTimeout(collapse, 160);
}

// Take down a "loading" or "error" message once a load has worked. Anything
// else is about something the reader did and is left to finish.
export function clearLoadStatus() {
  if (PERSISTENT_TONES.has(els.status?.dataset?.tone)) dismissStatus();
}

// Run the button on the current notification, if it has one.
export function runStatusAction() {
  const run = statusAction;
  dismissStatus();
  run?.();
}

// `action` is an optional { label, run } shown as a button, for undoing.
export function setStatus(message, tone = "info", { action = null } = {}) {
  const el = els.status;
  if (!el) return;
  clearStatusInterval();
  statusTimer.stop();
  el.classList.remove("is-leaving");
  // Off screen while the startup overlay is up; releaseStatusCountdown reveals it.
  el.hidden = statusHeld;
  heldReveal = statusHeld;
  heldTone = statusHeld ? tone : null;
  el.dataset.tone = tone;
  statusAction = action?.run || null;
  statusMs = statusDuration(message, { hasAction: Boolean(statusAction) });

  el.innerHTML =
    statusIconHtml(tone) +
    `<span class="status-text">${escapeHtml(message)}</span>` +
    (statusAction
      ? `<button type="button" class="status-action" data-status-action>${escapeHtml(action.label)}</button>`
      : "") +
    `<button type="button" class="status-close" data-status-close aria-label="Dismiss message">` +
    `<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="m6 6 8 8M14 6l-8 8" /></svg></button>`;

  if (!statusHeld && !PERSISTENT_TONES.has(tone)) runStatusTimer();
}

// ANIM-18. Hold a notification while it is hovered or focused, and carry on with the
// time it had left afterwards.
// Wired once at boot.
export function setupStatusBanner() {
  const el = els.status;
  if (!el) return;
  const pause = () => {
    if (statusTimer.isActive()) statusTimer.pause();
  };
  const resume = () => {
    if (statusTimer.isPaused()) statusTimer.resume();
  };
  el.addEventListener("mouseenter", pause);
  el.addEventListener("mouseleave", resume);
  el.addEventListener("focusin", pause);
  el.addEventListener("focusout", resume);
}

// Format a launch date in its launch-site timezone for the details modal, or
// null when the launch has no usable timezone (the modal then omits the row).
function siteDate(launch) {
  const date = new Date(launch?.net);
  if (Number.isNaN(date.getTime())) return null;
  const tz = validTimeZone(launch?.tzId);
  if (!tz) return null;
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
    timeZone: tz
  }).format(date);
}

function concise(launch) {
  return launch.location || launch.padName || "Location pending";
}

function statusBadgeHtml(launch) {
  const { label } = normalizeStatus(launch);
  return `<span class="badge ${statusBadgeClass(launch)}">${escapeHtml(label)}</span>`;
}

// ----- Webcast availability (honest) ---------------------------------------
// We never claim a stream is LIVE — LL2 gives us a URL, not a live state.
// Inside a near-launch window (30 min before NET through ~3 h after) the action
// reads "Check live webcast" and gets a restrained pulse (disabled for
// reduced-motion users via the global rule); otherwise it reads
// "Webcast available". No webcast URL → no action at all.

const WEBCAST_WINDOW_BEFORE_MS = 30 * 60 * 1000;
const WEBCAST_WINDOW_AFTER_MS = 3 * 60 * 60 * 1000;

export function webcastState(launch) {
  const url = safeUrl(launch?.webcast);
  if (!url) return null;
  const net = new Date(launch?.net).getTime();
  if (Number.isFinite(net)) {
    const now = Date.now();
    if (now >= net - WEBCAST_WINDOW_BEFORE_MS && now <= net + WEBCAST_WINDOW_AFTER_MS) {
      return { url, label: "Check live webcast", nearLaunch: true };
    }
  }
  return { url, label: "Webcast available", nearLaunch: false };
}

function webcastActionHtml(launch) {
  const w = webcastState(launch);
  if (!w) return "";
  const cls = w.nearLaunch ? "card-link webcast-link is-near-launch" : "card-link webcast-link";
  return `<a class="${cls}" href="${escapeHtml(w.url)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(`${w.label} for ${launch.name}`)}">${escapeHtml(w.label)}</a>`;
}

// The star points up after a fifth of a turn just as it did before one, so turning
// it a notch looks like a spin and leaves it where it was. The rays sit between
// its points. Both words are always there, so the button never changes width.
const STAR = "M12.00 2.00L14.53 8.52L21.51 8.91L16.09 13.33L17.88 20.09L12.00 16.30L6.12 20.09L7.91 13.33L2.49 8.91L9.47 8.52Z";
const RAYS = [36, 108, 180, 252, 324]
  .map((angle) => `<g transform="rotate(${angle} 12 12)"><path d="M12 3.4V-.4" /></g>`)
  .join("");
const SAVE_BUTTON_INNER =
  `<span class="fav-star" aria-hidden="true"><svg viewBox="0 0 24 24">` +
  `<g class="fav-rays">${RAYS}</g><g class="fav-turn"><path class="fav-line" d="${STAR}" /><path class="fav-fill" d="${STAR}" /></g>` +
  `</svg></span><span class="fav-label"><span>Save</span><span>Saved</span></span>`;

// Starts with the word on the button, so that saying the word presses it.
const saveButtonName = (name, saved) => `${saved ? "Saved" : "Save"} ${name}`;

function favoriteButtonHtml(launch, { variant = "grid" } = {}) {
  const active = isFavorite(launch.id);
  const cls = variant === "hero" ? "favorite-btn" : "favorite-btn btn-small";
  return `<button class="${cls} ${active ? "is-active" : ""}" data-favorite-id="${escapeHtml(launch.id)}" data-mission="${escapeHtml(launch.name)}" type="button" aria-pressed="${active}" aria-label="${escapeHtml(saveButtonName(launch.name, active))}">${SAVE_BUTTON_INNER}</button>`;
}

// ----- Reset / inputs -----------------------------------------------------

// What each menu button says, which filters can be cleared on their own, and how
// many there are. The buttons stay put, so only a value that changed moves.
export function syncFilterBar() {
  document.querySelectorAll("[data-menu]").forEach((button) => {
    const key = button.getAttribute("data-menu");
    const value = button.querySelector("[data-value]");
    const label = menuValueLabel(key);
    if (value && value.textContent !== label) {
      value.textContent = label;
      replay(value, "is-changed", 400); // ANIM-27
    }
    const tool = button.querySelector(".tool-label");
    if (tool) button.setAttribute("aria-label", `${tool.textContent}: ${label}`);
    const filter = button.closest(".filter");
    if (!filter) return;
    const isSet = state[key] !== "all";
    filter.classList.toggle("is-set", isSet);
    filter.querySelector("[data-clear-filter]").hidden = !isSet;
  });

  const count = activeFilterCount();
  if (els.btnClearFilters) els.btnClearFilters.disabled = count === 0;
  if (els.filterCount) {
    els.filterCount.hidden = count === 0;
    els.filterCount.textContent = String(count || "");
  }
}

export function updateInputsFromState() {
  if (els.keyword) els.keyword.value = state.keyword;
  syncFilterBar();
  syncSearchClear();
  renderSavedCount();
  renderOrgControls();
}

export function syncSearchClear() {
  if (els.btnClearSearch) els.btnClearSearch.hidden = state.keyword === "";
}

const saveButtons = (id) => document.querySelectorAll(`.favorite-btn[data-favorite-id=${JSON.stringify(id)}]`);

// Every Save button for a mission: its card, the featured mission and the details.
// They stay in the page and only change state, which is what lets ANIM-16 run.
export function syncSaveButtons(id) {
  const saved = isFavorite(id);
  saveButtons(id).forEach((button) => {
    button.classList.toggle("is-active", saved);
    button.setAttribute("aria-pressed", String(saved));
    button.setAttribute("aria-label", saveButtonName(button.dataset.mission, saved));
  });
}

// The rays are for the moment of saving, not for every button drawn as saved.
export function playSaved(id) {
  saveButtons(id).forEach((button) => replay(button, "is-saving", 900)); // ANIM-16
}

export function renderSavedCount() {
  const n = state.favorites.length;
  if (els.savedCount && els.savedCount.textContent !== String(n)) {
    els.savedCount.textContent = String(n);
    replay(els.savedCount, "is-popped", 500); // ANIM-36
  }
  if (els.drawerCount) els.drawerCount.textContent = String(n);
}

// Polished full-page loading state used only when no usable cached manifest is
// available: hero spotlight skeleton, overview tile skeletons, an insights
// placeholder, and ten launch-card skeletons. Shimmer is CSS-driven and removed
// for reduced-motion users. Real content replaces all of it cleanly.
export function setLoadingState() {
  // Counts are about to be replaced by a fresh dataset — drop the remembered
  // values so the first real render shows finals instead of animating up from
  // the previous manifest's numbers.
  resetOverviewCountMemory();

  if (els.nextLaunchCard) {
    els.nextLaunchCard.innerHTML = `
      <div class="placeholder-card spotlight-skeleton" aria-hidden="true">
        <div class="placeholder-line placeholder-line-lg"></div>
        <div class="placeholder-pills">
          <span class="placeholder-pill"></span>
          <span class="placeholder-pill"></span>
        </div>
        <div class="placeholder-line"></div>
        <div class="placeholder-line"></div>
        <div class="placeholder-block"></div>
      </div>`;
  }

  if (els.overviewTiles) {
    els.overviewTiles.innerHTML = Array.from({ length: TILE_COUNT })
      .map(() => `<div class="overview-tile is-skeleton" aria-hidden="true"><span class="skeleton-num"></span><span class="skeleton-label"></span></div>`)
      .join("");
  }
  if (els.insightsChips) {
    els.insightsChips.innerHTML = Array.from({ length: 8 })
      .map(() => `<div class="insight-chip is-skeleton" aria-hidden="true"></div>`)
      .join("");
  }

  els.results.innerHTML = "";
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < 10; i += 1) {
    const card = document.createElement("article");
    card.className = "placeholder-card";
    card.setAttribute("aria-hidden", "true");
    card.style.setProperty("--card-index", String(Math.min(i, 6)));
    card.innerHTML = `
      <div class="placeholder-media"></div>
      <div class="placeholder-line placeholder-line-lg"></div>
      <div class="placeholder-line"></div>
      <div class="placeholder-pills">
        <span class="placeholder-pill"></span>
        <span class="placeholder-pill"></span>
      </div>
    `;
    fragment.appendChild(card);
  }
  els.results.appendChild(fragment);
  els.resultsMeta.textContent = "Loading launch schedule…";
  if (els.btnLoadMore) els.btnLoadMore.hidden = true;
  if (els.btnShowAll) els.btnShowAll.hidden = true;
}

// ----- Hero spotlight -----------------------------------------------------

// One place decides how a data source is described, so the About panel and the
// footer can never disagree. "snapshot" is the published file,
// "live" is a direct API call, "dev" is the development mirror behind the Debug
// switch, and "cache" is this browser's saved copy.
export function dataSourceLabel() {
  if (state.usingDemo) return "Debug data";
  switch (state.dataSource) {
    case "snapshot": return "Published data";
    case "live": return "Live data";
    case "dev": return "Development mirror";
    case "cache": return "Saved data";
    default: return "Not loaded";
  }
}

// ANIM-29 — Segmented countdown (days / hours / minutes / seconds). The visible
// digits are decorative and aria-hidden; a .sr-only text copy carries the value
// for assistive tech WITHOUT an aria-live region (which would otherwise announce
// every single second).
const CD_UNITS = [
  ["days", "Days"],
  ["hours", "Hrs"],
  ["minutes", "Min"],
  ["seconds", "Sec"]
];

// The same keys as a set, so the tick can validate a cell's data-cd without
// walking CD_UNITS for every cell on the page.
const CD_KEYS = new Set(CD_UNITS.map(([key]) => key));

function pad2(n) {
  return String(Math.max(0, n)).padStart(2, "0");
}

// One element per digit, so only the digits that change roll.
const digitsHtml = (text) => [...text].map((d) => `<span class="cd-digit">${d}</span>`).join("");

function countdownUnitsHtml(net, { compact = false } = {}) {
  const parts = getCountdownParts(net);
  const label = getCountdownText(net);

  if (!parts || parts.passed) {
    return `<strong class="countdown-flat${compact ? " is-compact" : ""}" data-countdown="${escapeHtml(net)}">${escapeHtml(label)}</strong>`;
  }

  const cells = CD_UNITS.map(
    ([key, short]) => `
      <span class="cd-unit">
        <b class="cd-value" data-cd="${key}">${digitsHtml(key === "days" ? String(parts.days) : pad2(parts[key]))}</b>
        <i class="cd-label">${escapeHtml(short)}</i>
      </span>`
  ).join('<span class="cd-sep" aria-hidden="true">:</span>');

  return `
    <span class="sr-only" data-countdown="${escapeHtml(net)}">${escapeHtml(label)}</span>
    <span class="countdown-units${compact ? " is-compact" : ""}" data-countdown-parts="${escapeHtml(net)}" aria-hidden="true">${cells}</span>`;
}

// What goes where a countdown would. Only a launch with a real time gets one:
// for the rest it ticked down in seconds to a midnight nobody scheduled. A known
// day counts in days, and anything vaguer names the period it is expected in.
// Returns the markup and the caption that belongs above it.
export function launchClock(launch, { compact = false } = {}) {
  if (hasLaunchTime(launch)) {
    return { html: countdownUnitsHtml(launch.net, { compact }), caption: "Countdown" };
  }
  const isDay = netPrecisionKind(launch) === "day";
  const text = isDay ? daysUntilLabel(launch) : compact ? "No date set" : netPeriodLabel(launch);
  return {
    html: `<strong class="countdown-flat is-estimate${compact ? " is-compact" : ""}">${escapeHtml(text || "Unknown")}</strong>`,
    caption: isDay ? "Time TBD" : "Expected"
  };
}

// The few launches after the featured one, for the space beside it on a desktop.
const UP_NEXT_COUNT = 5;

export function buildUpNextHtml(launches) {
  const rows = launches
    .map((launch) => {
      const when = hasLaunchTime(launch) ? getRelativeDays(launch.net) : launchDayLabel(launch);
      return `
        <li>
          <button class="up-next-item" type="button" data-details-id="${escapeHtml(launch.id)}"${accentAttrs(launch)}>
            <span class="up-next-name">${escapeHtml(launch.name)}</span>
            <span class="up-next-when">${escapeHtml(when)}</span>
          </button>
        </li>`;
    })
    .join("");
  return rows ? `<h2 class="up-next-title">Coming up</h2><ol class="up-next-list">${rows}</ol>` : "";
}

function launchDayLabel(launch) {
  return netPrecisionKind(launch) === "day" ? daysUntilLabel(launch) : netPeriodLabel(launch);
}

function getRelativeDays(net) {
  const ms = new Date(net).getTime() - Date.now();
  if (ms <= 0) return "Now";
  const days = Math.floor(ms / 86400000);
  if (days >= 1) return days === 1 ? "In 1 day" : `In ${days} days`;
  const hours = Math.floor(ms / 3600000);
  return hours >= 1 ? `In ${hours} ${hours === 1 ? "hour" : "hours"}` : "Within the hour";
}

function renderUpNext() {
  if (!els.upNext) return;
  const html = buildUpNextHtml(state.filteredLaunches.slice(1, 1 + UP_NEXT_COUNT));
  els.upNext.hidden = !html;
  keepFocus(els.upNext, () => {
    els.upNext.innerHTML = html;
  });
}

let lastHeroId = null;

// Replay a restrained content transition when the featured mission changes.
function triggerSpotlightEnter() {
  const el = els.nextLaunchCard;
  if (!el) return;
  // Taken off again afterwards: the card's contents are rebuilt on every refresh,
  // and would otherwise come in again each time.
  replay(el, "motion-spotlight-enter", 800);
}

export function renderHero() {
  keepFocus(els.nextLaunchCard, paintHero);
  renderUpNext();
}

function paintHero() {
  const launch = state.nextLaunch;

  if (!launch) {
    els.nextLaunchCard.innerHTML = `
      <div class="empty-state motion-fade-in">
        <strong>No matching mission</strong>
        <span>Try another provider or country, or change your filters.</span>
      </div>
    `;
    if (lastHeroId !== null) {
      lastHeroId = null;
      triggerSpotlightEnter();
    }
    return;
  }

  const locationLabel = [launch.padName, launch.location].filter(Boolean).join(" • ");
  // The rocket's own colour: whoever flies it, rather than NASA when it is on board.
  const accent = orgTags(launch).at(-1) || "";
  const status = normalizeStatus(launch);
  const isGo = status.key === "go";
  // Restrained final-hour emphasis (no aggressive flashing; reduced-motion safe).
  const ms = new Date(launch.net).getTime() - Date.now();
  const isFinalHour = hasLaunchTime(launch) && ms > 0 && ms <= 60 * 60 * 1000;
  const clock = launchClock(launch);
  const ringClass = `countdown-ring${isFinalHour ? " is-final-hour" : ""}`;

  els.nextLaunchCard.dataset.accent = accent;
  els.nextLaunchCard.style.setProperty("--card-accent", orgColor(accent));

  els.nextLaunchCard.innerHTML = `
    <div class="spotlight-head">
      <span class="eyebrow">Featured mission</span>
      <div class="badge-row">${orgBadgesHtml(launch)}</div>
    </div>

    <div class="spotlight-main">
      <div class="spotlight-copy">
        <h2 class="spotlight-title">${escapeHtml(launch.name)}</h2>
        <div class="badge-row">
          ${missionTypeBadgeHtml(launch)}
          ${flightTypeBadgeHtml(launch)}
          <span class="badge ${statusBadgeClass(launch)}${isGo ? " status-go-emphasis" : ""}">${escapeHtml(status.label)}</span>
        </div>
        <dl class="spotlight-facts">
          <div><dt>Rocket</dt><dd>${escapeHtml(rocketVersion(launch) || "Not announced yet")}</dd></div>
          <div><dt>Pad &amp; location</dt><dd>${escapeHtml(locationLabel || "TBA")}</dd></div>
          <div><dt>${hasLaunchTime(launch) ? "Launch time" : "Launch date"}</dt><dd>${escapeHtml(formatNet(launch))}</dd></div>
        </dl>
      </div>
      <div class="${ringClass}">
        <span class="ring-caption">${escapeHtml(clock.caption)}</span>
        ${clock.html}
      </div>
    </div>

    <div class="hero-weather" data-weather></div>

    <div class="card-actions">
      <button class="btn btn-primary" data-details-id="${escapeHtml(launch.id)}" type="button">View details</button>
      ${favoriteButtonHtml(launch, { variant: "hero" })}
      ${webcastActionHtml(launch)}
    </div>
  `;

  if ((launch.id || null) !== lastHeroId) {
    lastHeroId = launch.id || null;
    triggerSpotlightEnter();
  }
}

// ----- Mission overview ---------------------------------------------------
// The headline numbers describe what is on screen now. The tiles count the whole
// schedule after the other filters but BEFORE the chosen provider or country, so
// one can be compared with another without the rest collapsing to zero.

export function renderOverview() {
  renderOverviewStats();
  // ANIM-12. Tiles that are still here keep their place, and the bars start from
  // the length they had.
  const barWidths = new Map(tileBars().map(({ key, bar }) => [key, bar.offsetWidth]));
  glide(els.overviewTiles, ".overview-tile", "data-org", () => keepFocus(els.overviewTiles, paintOverview));
  tileBars().forEach(({ key, bar }, i) => stretch(bar, barWidths.get(key) || 0, bar.offsetWidth, Math.min(i, 8) * 25));
  syncFilterBar();
  renderInsights();
}

function tileBars() {
  return Array.from(els.overviewTiles?.querySelectorAll?.(".overview-tile[data-org]") || [], (tile) => ({
    key: tile.getAttribute("data-org"),
    bar: tile.querySelector(".tile-bar > span")
  })).filter(({ bar }) => bar);
}

const statHtml = (className) => (value, label) => `
    <div class="${className}">
      <strong>${escapeHtml(value)}</strong>
      <span>${escapeHtml(label)}</span>
    </div>`;

function renderOverviewStats() {
  if (!els.overviewStats) return;
  const pool = state.filteredLaunches;
  const providers = providerTotals(pool, orgTags).length;
  const countries = countCountries(countryTotals(pool));
  const week = pool.filter((l) => matchesDateRange(l, "7d")).length;
  const stat = statHtml("overview-stat");
  els.overviewStats.innerHTML =
    stat(pool.length, pool.length === 1 ? "Upcoming launch" : "Upcoming launches") +
    stat(week, "In the next 7 days") +
    stat(providers, providers === 1 ? "Provider" : "Providers") +
    stat(countries, countries === 1 ? "Country" : "Countries");
  rollNumbers(els.overviewStats);
}

function paintOverview() {
  els.overviewTiles.innerHTML = buildTilesHtml({
    launches: state.launches,
    base: baseManifest(),
    groupBy: state.groupBy,
    active: state.activeOrg
  });
  if (els.overviewNote) {
    els.overviewNote.textContent =
      state.groupBy === "country"
        ? "Grouped by the provider's home country, not the launch site."
        : "NASA missions are also counted under the provider that launches them.";
  }
  rollNumbers(els.overviewTiles, (strong) => strong.closest("[data-count-key]")?.getAttribute("data-count-key"));
}

// Numbers count from what they said before to what they say now. The first time
// there is nothing to count from, so they are simply shown.
const shownNumbers = new Map();

function rollNumbers(container, keyOf = (_, i) => i) {
  const before = shownNumbers.get(container);
  const now = new Map();
  Array.from(container?.querySelectorAll?.("strong") || []).forEach((strong, i) => {
    const key = keyOf(strong, i);
    if (key === undefined) return;
    const to = Number(strong.textContent);
    now.set(key, to);
    if (before?.has(key)) rollNumber(strong, before.get(key), to);
  });
  shownNumbers.set(container, now);
}

// Forget them before a skeleton load, so the first real numbers do not count up
// from whatever was there before.
export function resetOverviewCountMemory() {
  shownNumbers.clear();
}

// ----- Mission insights ----------------------------------------------------
// Compact figures derived from the CURRENT filtered manifest (never all-time
// statistics). Recomputed alongside the overview tiles, so every org/filter/
// search change refreshes both.

export function renderInsights() {
  if (!els.insightsChips) return;
  const pool = state.filteredLaunches;
  const now = Date.now();
  const weatherHorizon = now + WEATHER_FORECAST_DAYS * 24 * 60 * 60 * 1000;

  // The same rule the date filter uses, so a chip and the filter it describes
  // can never give two different numbers.
  const within30 = pool.filter((l) => matchesDateRange(l, "30d")).length;
  const webcasts = pool.filter((l) => safeUrl(l.webcast)).length;
  const orbital = pool.filter((l) => flightType(l) === "orbital").length;
  const suborbital = pool.filter((l) => flightType(l) === "suborbital").length;
  const crew = pool.filter((l) => classifyMissionType(l) === "crew").length;
  const science = pool.filter((l) => classifyMissionType(l) === "science").length;
  const sites = new Set(pool.map((l) => l.padName || l.location).filter(Boolean)).size;
  const weatherable = pool.filter((l) => {
    if (typeof l.padLat !== "number" || typeof l.padLon !== "number") return false;
    if (!hasLaunchTime(l) || hasFlown(l, now)) return false;
    return new Date(l.net).getTime() <= weatherHorizon;
  }).length;
  const chip = statHtml("insight-chip");

  els.insightsChips.innerHTML =
    chip(within30, "Next 30 days") +
    chip(orbital, "Orbital") +
    chip(suborbital, "Suborbital") +
    chip(crew, "Crewed") +
    chip(science, "Science") +
    chip(sites, "Launch pads") +
    chip(webcasts, "Webcasts") +
    chip(weatherable, "Weather outlooks");
  rollNumbers(els.insightsChips);
}

// The tabs, the button beside them and the Providers / Countries switches.
export function renderOrgControls() {
  const totals = totalsFor(state.launches, state.groupBy);
  if (els.orgTabs) {
    // ANIM-10. The highlight travels from the old tab to the new one.
    const activeTab = () => els.orgTabs.querySelector?.(".org-tab.is-active");
    const from = activeTab()?.getBoundingClientRect?.();
    glide(els.orgTabs, ".org-tab", "data-org", () => {
      keepFocus(els.orgTabs, () => {
        els.orgTabs.innerHTML = buildTabsHtml(totals, state.activeOrg);
      });
      slideHighlight(from, activeTab());
    });
  }
  if (els.btnProviders) {
    const byCountry = state.groupBy === "country";
    const count = byCountry ? countCountries(totals) : totals.length;
    els.btnProviders.textContent = ["All", count || "", byCountry ? "countries" : "providers"].filter(Boolean).join(" ");
  }
  document.querySelectorAll("[data-group-by]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.getAttribute("data-group-by") === state.groupBy));
  });
}

export function renderCoverageNote() {
  if (!els.coverageNote) return;
  if (state.truncated && state.launches.length > 0) {
    els.coverageNote.hidden = false;
    els.coverageNote.textContent = `Showing the next ${state.launches.length} launches. Later launches are not listed.`;
  } else {
    els.coverageNote.hidden = true;
    els.coverageNote.textContent = "";
  }
}

// ----- Schedule cards -----------------------------------------------------

function buildLaunchCard(launch, index, { enter = false } = {}) {
  const image = resolveLaunchImage(launch);
  const stagger = Math.min(index, 8); // cap stagger so many cards stay fast

  // No usable LL2 image (or a malformed URL) → quiet neutral placeholder that
  // preserves the card's media dimensions. Broken loads fall back to the same
  // panel via the global error handler in main.js.
  const media = image.src
    ? `<img src="${escapeHtml(image.src)}" alt="${escapeHtml(launchImageAlt(launch))}" loading="lazy" />`
    : `<div class="media-fallback">No mission image available</div>`;

  const enterClass = enter ? " motion-card-enter" : "";

  return `
    <article class="launch-card${enterClass}" data-launch-id="${escapeHtml(launch.id)}"${accentAttrs(launch, `--card-index:${stagger}`)}>
      <div class="launch-card-media">
        ${media}
        <div class="badge-row badge-float">${orgBadgesHtml(launch)}</div>
      </div>

      <div class="launch-card-body">
        <div class="card-status-row">
          ${statusBadgeHtml(launch)}
          ${launchClock(launch, { compact: true }).html}
        </div>

        <h3>${escapeHtml(launch.name)}</h3>
        <div class="card-meta">${escapeHtml(formatNet(launch))}</div>

        <div class="badge-row card-types">
          ${missionTypeBadgeHtml(launch)}
          ${flightTypeBadgeHtml(launch)}
        </div>

        <dl class="card-facts">
          <div><dt>Rocket</dt><dd>${escapeHtml(rocketVersion(launch) || "Not announced yet")}</dd></div>
          <div><dt>Location</dt><dd>${escapeHtml(concise(launch))}</dd></div>
        </dl>

        <div class="card-actions">
          <button class="btn btn-small btn-details" data-details-id="${escapeHtml(launch.id)}" type="button">Details</button>
          ${favoriteButtonHtml(launch, { variant: "grid" })}
        </div>
      </div>
    </article>
  `;
}

// entrance: "stagger" brings every card in, "move" (ANIM-28, for a filter or sort)
// slides the cards that stay to their new places and fades in the rest, and "none"
// just replaces them. append:true adds only the newly revealed cards, so the ones
// already there stay put.
export function renderResults({ append = false, entrance = "none" } = {}) {
  if (state.launches.length === 0) {
    els.results.innerHTML = `
      <div class="empty-state motion-fade-in">
        <strong>No launches loaded</strong>
        <span>Launch data is loading. It updates automatically.</span>
      </div>
    `;
    els.resultsMeta.textContent = "No launches loaded.";
    els.btnLoadMore.hidden = true;
    els.btnShowAll.hidden = true;
    return;
  }

  const total = state.filteredLaunches.length;

  if (total === 0) {
    els.results.innerHTML = `
      <div class="empty-state motion-fade-in">
        <strong>No launches match your filters</strong>
        <span>Try another provider, country or search.</span>
        <button class="btn" type="button" data-clear-filters>Reset filters</button>
      </div>
    `;
    els.resultsMeta.textContent = "0 matches";
    els.btnLoadMore.hidden = true;
    els.btnShowAll.hidden = true;
    return;
  }

  const visible = Math.min(state.visibleCount, total);

  if (append) {
    // Append only the cards that aren't on the page yet; existing cards (and
    // scroll position / focus) stay untouched. New cards animate in.
    const current = els.results.querySelectorAll(".launch-card").length;
    if (visible > current) {
      const html = state.filteredLaunches
        .slice(current, visible)
        .map((launch, i) => buildLaunchCard(launch, current + i, { enter: true }))
        .join("");
      els.results.insertAdjacentHTML("beforeend", html);
      revealOnScroll(Array.from(els.results.querySelectorAll(".launch-card")).slice(current));
    }
  } else {
    const stagger = entrance === "stagger";
    const html = state.filteredLaunches
      .slice(0, visible)
      .map((launch, i) => buildLaunchCard(launch, i, { enter: stagger }))
      .join("");
    const paint = () =>
      keepFocus(els.results, () => {
        els.results.innerHTML = html;
      });
    keepPhotos(els.results, () =>
      entrance === "move" ? glide(els.results, ".launch-card", "data-launch-id", paint) : paint()
    );
    if (stagger) revealOnScroll(els.results.querySelectorAll(".launch-card"));
  }
  fadeInPhotos(els.results);

  els.resultsMeta.textContent = `Showing ${visible} of ${total} launch${total === 1 ? "" : "es"}`;
  els.btnLoadMore.hidden = visible >= total;
  els.btnShowAll.hidden = visible >= total;
}

// ----- Saved drawer -------------------------------------------------------

export function renderDrawer() {
  const removeButtons = () => Array.from(els.drawerList?.querySelectorAll?.(".saved-remove") || []);
  const at = removeButtons().indexOf(document.activeElement);
  if (glide(els.drawerList, ".saved-card", "data-saved-id", () => keepFocus(els.drawerList, paintDrawer))) return;
  // The focused mission was just removed: move to the one that took its place,
  // or out to the drawer's own controls when nothing is left.
  const left = removeButtons();
  const next = left[Math.min(Math.max(at, 0), left.length - 1)];
  (next || els.savedDrawer?.querySelector?.("[data-overlay-close]"))?.focus?.();
}

function paintDrawer() {
  renderSavedCount();
  if (state.favorites.length === 0) {
    els.drawerList.innerHTML = `
      <div class="saved-empty">
        <span class="saved-empty-icon" aria-hidden="true">☆</span>
        <strong>Nothing saved yet</strong>
        <span class="saved-empty-text">
          Press Save on a mission to add it here.
        </span>
      </div>
    `;
    if (els.btnClearFavorites) els.btnClearFavorites.disabled = true;
    return;
  }

  if (els.btnClearFavorites) els.btnClearFavorites.disabled = false;

  const now = Date.now();
  // Soonest first, so the drawer reads as a shortlist you work down. Launches
  // whose time has passed sink to the bottom instead of leading the list.
  const ordered = [...state.favorites].sort((a, b) => {
    const at = new Date(a.net).getTime();
    const bt = new Date(b.net).getTime();
    const av = Number.isFinite(at) ? at : Infinity;
    const bv = Number.isFinite(bt) ? bt : Infinity;
    const aPast = hasFlown(a, now);
    const bPast = hasFlown(b, now);
    if (aPast !== bPast) return aPast ? 1 : -1;
    return av - bv;
  });

  const upcoming = ordered.filter((l) => !hasFlown(l, now)).length;

  const summary = `
    <p class="saved-summary">
      ${escapeHtml(String(ordered.length))} saved,
      ${escapeHtml(String(upcoming))} still ahead
    </p>`;

  const cards = ordered
    .map((launch) => {
      const past = hasFlown(launch, now);
      const timing = past
        ? `<span class="saved-flown">Already flown</span>`
        : launchClock(launch, { compact: true }).html;

      return `
        <article class="saved-card${past ? " is-past" : ""}" data-saved-id="${escapeHtml(launch.id)}"${accentAttrs(launch)}>
          <div class="saved-card-head">
            <div class="badge-row">${orgBadgesHtml(launch)}</div>
            <button
              class="saved-remove"
              data-favorite-id="${escapeHtml(launch.id)}"
              type="button"
              title="Remove from saved"
              aria-label="Remove ${escapeHtml(launch.name)} from saved"
            >✕</button>
          </div>

          <h3 class="saved-name">${escapeHtml(launch.name)}</h3>

          <p class="saved-meta">
            <span class="saved-date">${escapeHtml(formatNet(launch, { compact: true }))}</span>
            <span class="saved-place">${escapeHtml(concise(launch))}</span>
          </p>

          <div class="saved-foot">
            ${timing}
            <button class="btn btn-small btn-details" data-details-id="${escapeHtml(launch.id)}" type="button">Details</button>
          </div>
        </article>
      `;
    })
    .join("");

  els.drawerList.innerHTML = `${summary}<div class="saved-stack">${cards}</div>`;
}

// ----- Details modal content ---------------------------------------------

export function buildDetailsContent(launch) {
  const locationLabel = [launch.padName, launch.location].filter(Boolean).join(" • ");
  // Validated at the sink rather than on the strength of a comment about what
  // some other module did. Every other URL here goes through safeUrl.
  const officialUrl = safeUrl(launch.official);
  const wikiUrl = safeUrl(launch.wikipedia);

  const probabilityRow =
    launch.probability === null
      ? ""
      : `<div><dt>Launch probability</dt><dd>${escapeHtml(launch.probability)}%</dd></div>`;

  const providerRow = launch.providerName
    ? `<div><dt>Launch provider</dt><dd>${escapeHtml(launch.providerName)}</dd></div>`
    : "";
  const agencyNames = (launch.agencies || []).map((a) => a?.name).filter(Boolean).join(", ");
  const agencyRow = agencyNames
    ? `<div><dt>Mission agencies</dt><dd>${escapeHtml(agencyNames)}</dd></div>`
    : "";
  const orbitRow = launch.orbitName
    ? `<div><dt>Orbit</dt><dd>${escapeHtml(launch.orbitName)}</dd></div>`
    : "";

  // Three clock readings of the same moment, or one plain line when there is no
  // moment to read.
  const kind = netPrecisionKind(launch);
  const siteFormatted = siteDate(launch);
  const dateRows =
    kind === "time"
      ? `<div><dt>Launch (local)</dt><dd>${escapeHtml(detailDate(launch.net, false))}</dd></div>
      <div><dt>Launch (UTC)</dt><dd>${escapeHtml(detailDate(launch.net, true))}</dd></div>
      <div><dt>Launch (site time)</dt><dd>${escapeHtml(siteFormatted || "Site timezone not published")}</dd></div>`
      : kind === "day"
        ? `<div><dt>Launch date</dt><dd>${escapeHtml(netPeriodLabel(launch))}</dd></div>
      <div><dt>Launch time</dt><dd>Not announced yet</dd></div>`
        : `<div><dt>Launch date</dt><dd>Not announced yet</dd></div>`;
  const clock = launchClock(launch);

  // Nothing to put in a calendar until at least the day is known.
  const hasDay = kind === "time" || kind === "day";
  const calendarAction = hasDay && Number.isFinite(new Date(launch.net).getTime())
    ? `<button class="card-link" data-calendar-id="${escapeHtml(launch.id)}" type="button">Add to calendar</button>`
    : "";
  const shareAction = `<button class="card-link" data-share-id="${escapeHtml(launch.id)}" type="button">Copy mission link</button>`;

  return `
    <div class="details-head">
      <div class="badge-row">
        ${orgBadgesHtml(launch)}
        ${missionTypeBadgeHtml(launch)}
        ${flightTypeBadgeHtml(launch)}
        ${statusBadgeHtml(launch)}
      </div>
      <h2 id="detailsTitle" class="details-title">${escapeHtml(launch.name)}</h2>
    </div>

    ${detailsMediaHtml(launch)}

    <div class="countdown-ring details-countdown">
      <span class="ring-caption">${escapeHtml(clock.caption)}</span>
      ${clock.html}
    </div>

    <dl class="details-grid">
      ${dateRows}
      <div><dt>Rocket</dt><dd>${escapeHtml(rocketVersion(launch) || "Not announced yet")}</dd></div>
      <div><dt>Pad &amp; location</dt><dd>${escapeHtml(locationLabel || "TBA")}</dd></div>
      ${providerRow}
      ${agencyRow}
      ${orbitRow}
      ${probabilityRow}
    </dl>

    <p class="details-description">
      ${escapeHtml(launch.details || "No description available.")}
    </p>

    <section class="weather-block" data-weather aria-live="polite"></section>

    ${padMapSectionHtml(launch)}

    <div class="card-actions details-actions">
      ${favoriteButtonHtml(launch, { variant: "hero" })}
      ${webcastActionHtml(launch)}
      ${calendarAction}
      ${shareAction}
      ${globeLinkHtml(launch)}
      ${officialUrl ? `<a class="card-link" href="${escapeHtml(officialUrl)}" target="_blank" rel="noopener">Official page</a>` : ""}
      ${wikiUrl ? `<a class="card-link" href="${escapeHtml(wikiUrl)}" target="_blank" rel="noopener">Wiki</a>` : ""}
    </div>
  `;
}

// ----- About this data ----------------------------------------------------

// How exactly each launch date is known, most exact first. The groups follow
// js/net-precision.js.
const DATE_GROUPS = [
  ["Exact time", ["time"]],
  ["Day", ["day"]],
  ["Month", ["week", "month"]],
  ["Part of a year", ["quarter", "half"]],
  ["Year or later", ["year", "fiscal", "decade"]]
];

const SOURCES = [
  ["Launch Library 2", "Launches, rockets, pads and photos", "https://thespacedevs.com/llapi"],
  ["Open-Meteo", "Weather at the pad, forecast and recorded", "https://open-meteo.com/"],
  ["OpenStreetMap", "Launch pad maps", "https://www.openstreetmap.org/copyright"]
];

const COUNTING_NOTES = [
  "Providers are listed under their home country, not the country they launch from.",
  "A NASA mission counts under NASA and under the provider flying it.",
  "China announces most launches only days ahead, so its list is short.",
  "Dates can change. The weather is not an official launch forecast."
];

const FEED_LABELS = { upcoming: "upcoming", previous: "completed", history: "history" };

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function buildAboutContent(status) {
  const launches = state.launches;
  const rockets = new Set(launches.map(rocketKey).filter((key) => key !== "unknown"));
  const figure = statHtml("about-figure");
  const providers = providerTotals(launches, orgTags).length;
  const countries = countCountries(countryTotals(launches));

  return `
    <div class="dialog-head">
      <h2 id="aboutTitle" class="dialog-title">About this data</h2>
      <p class="dialog-sub">Rocket launches worldwide, updated several times a day.</p>
    </div>

    <div class="fresh" data-about-status>${aboutStatusHtml(status)}</div>

    <section class="about-block">
      <div class="about-figures">
        ${figure(launches.length, launches.length === 1 ? "Upcoming launch" : "Upcoming launches")}
        ${figure(providers, providers === 1 ? "Provider" : "Providers")}
        ${figure(countries, countries === 1 ? "Country" : "Countries")}
        ${figure(rockets.size, rockets.size === 1 ? "Rocket" : "Rockets")}
      </div>
      ${state.truncated ? `<p class="about-note">Only the next ${launches.length} launches loaded. Later ones are missing.</p>` : ""}
    </section>

    ${dateScaleHtml(launches)}

    <div class="about-cols">
      <section class="about-block">
        <h3 class="about-subhead">Sources</h3>
        <ul class="source-list">
          ${SOURCES.map(([name, what, url]) => `
            <li>
              <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">
                <span class="source-name">${name}</span>
                <span class="source-what">${what}</span>
              </a>
            </li>`).join("")}
        </ul>
      </section>
      <section class="about-block">
        <h3 class="about-subhead">Launch Library requests</h3>
        ${budgetMeterHtml()}
      </section>
    </div>

    <section class="about-block">
      <h3 class="about-subhead">Good to know</h3>
      <ul class="about-notes">
        ${COUNTING_NOTES.map((note) => `<li>${escapeHtml(note)}</li>`).join("")}
      </ul>
    </section>
  `;
}

// Where the data stands right now. js/main.js works it out, passes it in, and
// rewrites only this part while the panel is open.
export function aboutStatusHtml({ tone = "ok", facts = [] } = {}) {
  return `
    <span class="fresh-dot is-${tone}" aria-hidden="true"></span>
    <dl class="fresh-facts">
      ${facts.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}
    </dl>
  `;
}

// The counts are written out under the bar, so the shades are never the only way
// to read it.
function dateScaleHtml(launches) {
  if (!launches.length) return "";
  const kinds = launches.map(netPrecisionKind);
  const groups = DATE_GROUPS.map(([label, members], i) => ({
    label,
    step: i + 1,
    count: kinds.filter((kind) => members.includes(kind)).length
  }));
  const exact = groups[0].count;

  return `
    <section class="about-block">
      <h3 class="about-subhead">How exact the dates are</h3>
      <div class="date-scale" aria-hidden="true">
        ${groups.filter((g) => g.count).map((g) =>
          `<span class="step-${g.step}" style="flex-grow: ${g.count}" title="${g.label}: ${g.count}"></span>`).join("")}
      </div>
      <ul class="date-key">
        ${groups.map((g) => `
          <li>
            <span class="date-swatch step-${g.step}" aria-hidden="true"></span>
            <strong>${g.count}</strong>
            <span>${g.label}</span>
          </li>`).join("")}
      </ul>
      <p class="about-note">
        ${exact} of ${plural(launches.length, "launch", "launches")} ${exact === 1 ? "has" : "have"} an exact time. Only those get a live countdown.
      </p>
    </section>`;
}

// What the data costs. The scheduled update publishes what it used, and this
// browser counts its own, which is normally none.
function budgetMeterHtml() {
  const spend = state.apiUsage;
  const mine = apiUsageThisSession();
  const browserLine = mine.requests === 0
    ? "Your browser has sent none."
    : `Your browser has sent ${Object.entries(mine.byHost).map(([host, n]) => `${n} to the ${host}`).join(" and ")}.`;
  if (!spend) return `<p class="about-note">${escapeHtml(browserLine)}</p>`;

  const budget = spend.hourlyBudget || 15;
  const level = spend.requests > budget ? " is-over" : spend.requests === budget ? " is-tight" : "";
  const feeds = Object.entries(spend.byFeed || {}).filter(([, n]) => n).map(([feed, n]) => `${n} ${FEED_LABELS[feed] || feed}`);
  const runLine = `Used by the last update${feeds.length ? `: ${feeds.join(", ")}` : ""}` +
    (spend.retries ? `, with ${plural(spend.retries, "retry", "retries")}` : "") + ".";

  return `
    <div class="budget${level}">
      <p class="budget-figure">
        <strong>${spend.requests}</strong>
        <span>of ${budget} allowed an hour</span>
      </p>
      <div class="budget-track" aria-hidden="true">
        <span class="budget-fill" style="width: ${Math.min(100, Math.round((spend.requests / budget) * 100))}%"></span>
      </div>
      <p class="about-note">${escapeHtml(runLine)} ${escapeHtml(browserLine)}</p>
    </div>`;
}

export function renderWeatherInto(container, result, options = {}) {
  if (!container) return;
  container.innerHTML = buildWeatherHtml(result, options);
}

// ----- Countdowns & footer ------------------------------------------------

// Restarting a CSS animation means the browser has to observe the class as
// absent, which is what reading offsetWidth forces. Doing that inside the loop
// interleaved a write and a layout read per cell, so on a fully expanded page
// every one of the ~226 countdown cells flushed document layout on every tick.
// That is roughly a third of each second spent in blocking layout, which the 1s
// interval cannot absorb: it drifts, and the details-modal countdown skips
// seconds. Same work, reordered into read, write, one flush, write, so a tick
// forces layout once instead of once per cell.
//
// ANIM-29. Each digit that changed rolls on its own, the old one out and the new
// one in, so the seconds move every tick and the days sit still.
export function updateCountdownNodes() {
  const pending = [];

  // Pass 1: read only. Nothing here invalidates layout.
  for (const node of document.querySelectorAll("[data-countdown]")) {
    const next = getCountdownText(node.getAttribute("data-countdown"));
    if (node.textContent === next) continue; // no DOM write when nothing changed
    // ANIM-08: the details-modal countdown breathes on a real change; the hero
    // uses the richer segmented roll below.
    const replay = node.parentElement?.classList?.contains("details-countdown")
      ? "is-ticking"
      : null;
    pending.push({ el: node, text: next, replay });
  }

  for (const box of document.querySelectorAll("[data-countdown-parts]")) {
    const parts = getCountdownParts(box.getAttribute("data-countdown-parts"));
    if (!parts) continue;
    // One query per box rather than one per unit. With the whole manifest on
    // screen the old form issued about 900 selector lookups a second.
    // A NET that passes while the page is open used to write zeros into every
    // digit and stop, so the display read 00:00:00:00 next to a screen-reader
    // copy that correctly said "Launch time passed". Swap the whole box for the flat
    // label instead, which is what a fresh render would have produced.
    if (parts.passed) {
      if (box.dataset && box.dataset.passed !== "1") {
        if (box.dataset) box.dataset.passed = "1";
        pending.push({ el: box, text: "Launch time passed", replay: null, flatten: true });
      }
      continue;
    }
    for (const cell of box.querySelectorAll("[data-cd]")) {
      const key = cell.getAttribute("data-cd");
      if (!CD_KEYS.has(key)) continue;
      const next = key === "days" ? String(parts.days) : pad2(parts[key]);
      if (cell.textContent === next) continue;
      const digits = cell.children;
      if (!digits?.length) {
        pending.push({ el: cell, text: next, replay: "is-rolling" });
      } else if (digits.length !== next.length) {
        pending.push({ el: cell, html: digitsHtml(next) }); // 10 days became 9
      } else {
        [...next].forEach((text, i) => {
          const el = digits[i];
          if (el.textContent !== text) pending.push({ el, text, was: el.textContent, replay: "is-rolling" });
        });
      }
    }
  }

  if (pending.length === 0) return;

  // Pass 2: writes only. Clear every animation class that is about to replay.
  let replaying = false;
  for (const change of pending) {
    if (!change.replay) continue;
    change.el.classList.remove(change.replay);
    replaying = true;
  }

  // Pass 3: the single forced layout for the whole tick, so those removals are
  // observed before the classes go back on.
  if (replaying) void document.body.offsetWidth;

  // Pass 4: writes only. No read follows, so the browser batches this normally.
  for (const change of pending) {
    if (change.html) change.el.innerHTML = change.html;
    else change.el.textContent = change.text;
    // The old digit is drawn from this attribute while it rolls out of view.
    if (change.was !== undefined) change.el.dataset.was = change.was;
    if (change.flatten) change.el.classList.add("countdown-flat");
    if (change.replay) change.el.classList.add(change.replay);
  }
}

// Built once and reused. Constructing an Intl formatter resolves the locale
// every time, and this runs on every countdown tick.
// Keyed by time mode, because the footer names the one it is showing.
const clockFormats = new Map();
function clockFormatter(mode) {
  if (!clockFormats.has(mode)) {
    const options = { hour: "2-digit", minute: "2-digit", second: "2-digit" };
    if (mode === "utc") options.timeZone = "UTC";
    clockFormats.set(mode, new Intl.DateTimeFormat(undefined, options));
  }
  return clockFormats.get(mode);
}

export function refreshFooterMeta() {
  const pieces = [];
  pieces.push(dataSourceLabel());
  const mode = state.dateMode === "utc" ? "utc" : "local";
  pieces.push(`${mode === "utc" ? "UTC" : "Your time"} ${clockFormatter(mode).format(new Date())}`);
  els.footerMeta.textContent = pieces.join(" • ");
}

export function renderAll({ resultsEntrance = "none" } = {}) {
  renderHero();
  renderOverview();
  renderResults({ entrance: resultsEntrance });
  renderDrawer();
  renderOrgControls();
  renderCoverageNote();
  updateCountdownNodes();
  refreshFooterMeta();
}
