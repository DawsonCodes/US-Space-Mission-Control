// The history page: loads the launches, draws the years, the list, the filters and
// the details of one launch, and keeps the address in step with them.

import { HISTORY_LIST, historyYearUrl } from "./config.js";
import { escapeHtml } from "./utils.js";
import { netPeriodLabel, netPrecisionKind } from "./net-precision.js";
import { OUTCOME_LABELS, outcomeBadgeClass } from "./organizations.js";
import { orgColor } from "./providers.js";
import { applyOrgColors } from "./org-theme.js";
import { glide, replay, rollNumber } from "./motion.js";
import { setupMenus } from "./menu.js";
import { closeOverlay, isOverlayOpen, openOverlay } from "./modal.js";
import { setupImageFallback } from "./images.js";
import { buildPastLaunch, buildWeatherHtml, hasRecordedWeather } from "./launch-view.js";
import { getRecordedWeatherForLaunch } from "./weather.js";
import { setupStarfield } from "./starfield.js";
import { launchKey, unpackHistory } from "./history-data.js";
import {
  emptyChoices,
  filterHistory,
  fromQuery,
  historyFilterCount,
  historyLabel,
  historyMenu,
  HISTORY_FILTERS,
  toQuery,
  yearSeries
} from "./history-filters.js";

const STEP = 50;
const SEARCH_WAIT_MS = 120;

const $ = (id) => document.getElementById(id);
const els = {
  note: $("historyNote"),
  figures: $("historyFigures"),
  chart: $("yearChart"),
  bars: $("yearBars"),
  axis: $("yearAxis"),
  tip: $("yearTip"),
  search: $("historySearch"),
  clearSearch: $("btnClearSearch"),
  filters: $("filterBar"),
  reset: $("btnClearFilters"),
  resetCount: $("filterCount"),
  meta: $("resultsMeta"),
  list: $("historyList"),
  more: $("btnLoadMore"),
  modal: $("launchModal"),
  details: $("launchContent")
};

let history = { complete: true, through: "", launches: [] };
let choices = emptyChoices();
let visible = STEP;

// ---- Words -------------------------------------------------------------------

const DAY = { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" };
const dayFormat = new Intl.DateTimeFormat("en-US", DAY);
const monthFormat = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const number = new Intl.NumberFormat("en-US");

const plural = (n, one, many) => `${number.format(n)} ${n === 1 ? one : many}`;
const launchCount = (n) => plural(n, "launch", "launches");

function launchDate(launch) {
  const kind = netPrecisionKind(launch);
  return kind === "time" || kind === "day" ? dayFormat.format(launch.time) : netPeriodLabel(launch);
}

// The abbreviation Launch Library gives an organization that closed decades ago
// means little now, so its name is written out where it fits.
function providerLabel(provider) {
  if (!provider) return "Provider not listed";
  return provider.key.startsWith("p-") && provider.full.length <= 34 ? provider.full : provider.name;
}

// ---- Years -------------------------------------------------------------------

function renderYears() {
  const series = yearSeries(history, filterHistory(history.launches, choices, "year"));
  const most = Math.max(1, ...series.map((y) => y.count));
  const picked = (year) => choices.year === "all" || choices.year === year || choices.year === `${year.slice(0, 3)}0s`;

  // The bars are made once and then only change height, so they can move.
  if (els.bars.children.length !== series.length) {
    els.bars.innerHTML = series.map((y) => `<span class="year-bar" data-year="${y.year}"><i></i></span>`).join("");
    els.axis.innerHTML = series
      .map((y, i) => (y.year.endsWith("0") ? `<span style="left:${(((i + 0.5) / series.length) * 100).toFixed(2)}%">${y.year}</span>` : ""))
      .join("");
    void els.bars.offsetWidth;
  }
  series.forEach((y, i) => {
    const bar = els.bars.children[i];
    bar.style.setProperty("--top", y.count ? `${(100 - Math.max(3, (y.count / most) * 100)).toFixed(1)}%` : "100%");
    bar.style.setProperty("--i", String(i));
    bar.classList.toggle("is-off", !picked(y.year));
    bar.classList.toggle("is-pending", y.pending);
  });
  els.chart.series = series;
}

// One label that follows the pointer, and a click anywhere in a year's column
// picks it. The Year menu does the same for a keyboard or a screen reader.
function setupYears() {
  const at = (event) => {
    const box = els.bars.getBoundingClientRect();
    const series = els.chart.series || [];
    const i = Math.floor(((event.clientX - box.left) / box.width) * series.length);
    return { box, i, year: series[Math.max(0, Math.min(series.length - 1, i))], columns: series.length };
  };
  const hide = () => {
    els.tip.classList.remove("is-shown");
    els.bars.querySelector(".is-over")?.classList.remove("is-over");
  };
  els.chart.addEventListener("pointermove", (event) => {
    const { box, year, columns } = at(event);
    if (!year) return;
    const i = Number(year.year) - Number(els.chart.series[0].year);
    els.bars.querySelector(".is-over")?.classList.remove("is-over");
    els.bars.children[i].classList.add("is-over");
    els.tip.innerHTML = `<strong>${year.year}</strong><span>${
      year.pending ? "Not added yet" : year.count ? `${launchCount(year.count)}, ${number.format(year.success)} successful` : "No launches"
    }</span>`;
    const half = els.tip.offsetWidth / 2;
    const x = ((i + 0.5) / columns) * box.width;
    els.tip.style.transform = `translateX(${Math.max(0, Math.min(box.width - half * 2, x - half)).toFixed(1)}px)`;
    els.tip.classList.add("is-shown");
  });
  els.chart.addEventListener("pointerleave", hide);
  els.chart.addEventListener("click", (event) => {
    const { year } = at(event);
    if (year?.count) choose("year", choices.year === year.year ? "all" : year.year);
  });
}

// ---- List --------------------------------------------------------------------

function rowHtml(launch) {
  const provider = providerLabel(launch.provider);
  const color = launch.provider ? orgColor(launch.provider.key) : "var(--muted)";
  return `
      <li class="history-row" data-key="${escapeHtml(launch.key)}">
        <time class="history-date" datetime="${launch.net.slice(0, 10)}">${escapeHtml(launchDate(launch))}</time>
        <div class="history-what">
          <a class="history-open" href="${escapeHtml(pageUrl(launch.key))}" data-open="${escapeHtml(launch.key)}">${escapeHtml(launch.mission)}</a>
          <span>${escapeHtml(launch.rocket || "Rocket not listed")}</span>
        </div>
        <span class="history-who"><i style="background:${color}" aria-hidden="true"></i>${escapeHtml(provider)}</span>
        <span class="history-where">${escapeHtml(launch.site)}</span>
        <span class="badge ${outcomeBadgeClass(launch.result)}">${escapeHtml(OUTCOME_LABELS[launch.result])}</span>
      </li>`;
}

function renderList(found) {
  const ordered = choices.sort === "oldest" ? found : [...found].reverse();
  const shown = ordered.slice(0, visible);
  const totals = new Map();
  for (const launch of found) totals.set(launch.year, (totals.get(launch.year) || 0) + 1);

  const years = [];
  for (const launch of shown) {
    if (years.at(-1)?.year !== launch.year) years.push({ year: launch.year, rows: [] });
    years.at(-1).rows.push(launch);
  }

  glide(els.list, ".history-row", "data-key", () => {
    els.list.innerHTML = years.length
      ? years
          .map(
            ({ year, rows }) => `
    <section class="history-year" aria-labelledby="year-${year}">
      <h3 id="year-${year}"><span>${year}</span> <small>${launchCount(totals.get(year))}</small></h3>
      <ul>${rows.map(rowHtml).join("")}
      </ul>
    </section>`
          )
          .join("")
      : `<div class="empty-state"><h3>No launches match</h3><p>Try fewer filters or a different search.</p><button class="btn" type="button" data-clear-filters>Reset filters</button></div>`;
  });

  els.meta.textContent = found.length
    ? shown.length < found.length
      ? `Showing ${number.format(shown.length)} of ${launchCount(found.length)}`
      : launchCount(found.length)
    : "No launches match";
  const left = found.length - shown.length;
  els.more.hidden = left <= 0;
  els.more.textContent = `Load ${Math.min(STEP, left)} more`;
}

// ---- Figures and filters -----------------------------------------------------

function renderFigures(found) {
  const success = found.filter((l) => l.result === "success").length;
  const providers = new Set(found.flatMap((l) => l.tags)).size;
  const countries = new Set(found.map((l) => l.country).filter((c) => c && c !== "EU")).size;
  const figures = [
    [found.length, found.length === 1 ? "Launch" : "Launches"],
    [found.length ? Math.round((success / found.length) * 100) : 0, "Successful", "%"],
    [providers, providers === 1 ? "Provider" : "Providers"],
    [countries, countries === 1 ? "Country" : "Countries"]
  ];
  const before = Array.from(els.figures.querySelectorAll("b"), (b) => Number(b.textContent.replace(/,/g, "")));
  els.figures.innerHTML = figures
    .map(([value, label, unit = ""]) => `<div class="overview-stat"><strong><b>${number.format(value)}</b>${unit}</strong><span>${label}</span></div>`)
    .join("");
  els.figures.querySelectorAll("b").forEach((b, i) => rollNumber(b, before[i] ?? 0, figures[i][0]));
}

function renderFilters() {
  for (const key of HISTORY_FILTERS) {
    const filter = els.filters.querySelector(`[data-filter="${key}"]`);
    const value = filter.querySelector("[data-value]");
    const text = historyLabel(key, history.launches, choices);
    const active = choices[key] !== "all";
    if (value.textContent !== text) {
      value.textContent = text;
      replay(value, "is-changed", 400);
    }
    filter.classList.toggle("is-set", active);
    filter.querySelector("[data-clear-filter]").hidden = !active;
  }
  const sort = document.querySelector('[data-menu="sort"]');
  const label = historyLabel("sort", history.launches, choices);
  sort.querySelector("[data-value]").textContent = label;
  sort.setAttribute("aria-label", `Sort: ${label}`);

  const count = historyFilterCount(choices);
  els.reset.disabled = count === 0;
  els.resetCount.hidden = count === 0;
  els.resetCount.textContent = String(count);
  els.clearSearch.hidden = els.search.value === "";
}

function render() {
  const found = filterHistory(history.launches, choices);
  renderFilters();
  renderYears();
  renderFigures(found);
  renderList(found);
}

// ---- Choices -----------------------------------------------------------------

function changed() {
  visible = STEP;
  render();
  window.history.replaceState(null, "", pageUrl());
}

function choose(key, value) {
  if (choices[key] === value) return;
  choices[key] = value;
  changed();
}

function reset() {
  choices = { ...emptyChoices(), sort: choices.sort };
  els.search.value = "";
  changed();
}

function setup() {
  setupMenus($("menu"), $("menuScrim"), {
    menuFor: (key) => historyMenu(key, history.launches, choices),
    onSelect: choose
  });
  setupYears();

  let waiting = 0;
  els.search.addEventListener("input", () => {
    window.clearTimeout(waiting);
    els.clearSearch.hidden = els.search.value === "";
    waiting = window.setTimeout(() => choose("search", els.search.value), SEARCH_WAIT_MS);
  });
  els.clearSearch.addEventListener("click", () => {
    window.clearTimeout(waiting);
    els.search.value = "";
    els.search.focus();
    choose("search", "");
  });
  els.reset.addEventListener("click", reset);
  els.list.addEventListener("click", (event) => {
    if (event.target.closest("[data-retry]")) load();
    const open = event.target.closest("[data-open]");
    // A link, so it can still be opened in a new tab the usual ways.
    if (open && !(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) {
      event.preventDefault();
      openLaunch(open.getAttribute("data-open"), { opener: open });
    }
    if (event.target.closest("[data-clear-filters]")) {
      reset();
      els.search.focus({ preventScroll: true });
    }
  });
  els.filters.addEventListener("click", (event) => {
    const key = event.target.closest("[data-clear-filter]")?.getAttribute("data-clear-filter");
    if (!key) return;
    choose(key, "all");
    els.filters.querySelector(`[data-menu="${key}"]`).focus({ preventScroll: true });
  });
  els.modal.addEventListener("click", (event) => {
    if (event.target.closest("[data-overlay-close]")) closeOverlay();
    if (event.target.closest("[data-retry-launch]")) paintLaunch(history.launches.find((l) => l.key === openKey));
  });
  window.addEventListener("popstate", followAddress);
  setupImageFallback();
  els.more.addEventListener("click", () => {
    const from = visible;
    visible += STEP;
    renderList(filterHistory(history.launches, choices));
    // The button may be gone now, so a keyboard reader carries on from the first
    // of the new launches.
    if (els.more.hidden) {
      const next = els.list.querySelectorAll(".history-row")[from];
      next?.querySelector(".history-open")?.focus({ preventScroll: true });
    }
  });
}

// ---- One launch --------------------------------------------------------------

// The address of this view, and of one launch in it.
function pageUrl(key = "") {
  const query = toQuery(choices);
  return `${window.location.pathname}${query}${key ? `${query ? "&" : "?"}launch=${encodeURIComponent(key)}` : ""}`;
}
const launchInUrl = () => new URLSearchParams(window.location.search).get("launch") || "";

// The full record is in the file for its year, which is read the first time one of
// that year's launches is opened.
const years = new Map();
function loadYear(year) {
  if (!years.has(year)) {
    const file = fetch(historyYearUrl(year), { cache: "no-cache" }).then((response) => {
      if (!response.ok) throw new Error(`History request failed: ${response.status}`);
      return response.json();
    });
    file.catch(() => years.delete(year));
    years.set(year, file);
  }
  return years.get(year);
}

let openKey = "";

async function paintLaunch(entry) {
  const title = `<h2 id="pastTitle" class="details-title">${escapeHtml(entry.mission)}</h2>`;
  els.details.innerHTML = `${title}<p class="past-meaning">Loading details…</p>`;
  let launch;
  try {
    launch = (await loadYear(entry.year)).launches.find((row) => launchKey(row) === entry.key);
    if (!launch) throw new Error(`No record of ${entry.key}`);
  } catch (error) {
    console.error(error);
    if (openKey !== entry.key) return;
    els.details.innerHTML = `${title}<p class="past-meaning">The details didn't load.</p><button class="btn" type="button" data-retry-launch>Try again</button>`;
    return;
  }
  if (openKey !== entry.key) return;
  els.details.innerHTML = buildPastLaunch(launch);

  if (!hasRecordedWeather(launch)) return;
  const weather = await getRecordedWeatherForLaunch(launch);
  const block = openKey === entry.key && els.details.querySelector("[data-weather]");
  if (block) block.innerHTML = buildWeatherHtml(weather, { recorded: true });
}

// `push` adds the launch to the address, so Back closes it. Not wanted when the
// address is what opened it.
function openLaunch(key, { push = true, opener } = {}) {
  const entry = history.launches.find((l) => l.key === key);
  if (!entry) return false;
  if (isOverlayOpen(els.modal)) closeOverlay();
  openKey = key;
  if (push) window.history.pushState({ launch: key }, "", pageUrl(key));
  openOverlay(els.modal, {
    returnFocusTo: opener,
    onClose: () => {
      openKey = "";
      if (launchInUrl() !== key) return;
      if (window.history.state?.launch === key) window.history.back();
      else window.history.replaceState(null, "", pageUrl());
    }
  });
  paintLaunch(entry);
  return true;
}

function followAddress() {
  const key = launchInUrl();
  if (key === openKey) return;
  if (key) openLaunch(key, { push: false });
  else if (isOverlayOpen(els.modal)) closeOverlay();
}

// ---- Loading -----------------------------------------------------------------

function describe() {
  const { launches, complete, through } = history;
  els.note.hidden = complete || !launches.length;
  if (!els.note.hidden) {
    els.note.textContent = `Older launches are still being added. So far the list runs to ${monthFormat.format(new Date(through))}, plus the latest launches.`;
  }
}

async function load() {
  els.list.setAttribute("aria-busy", "true");
  try {
    const response = await fetch(HISTORY_LIST, { cache: "no-cache" });
    if (!response.ok) throw new Error(`History request failed: ${response.status}`);
    history = unpackHistory(await response.json());
    choices = fromQuery(window.location.search, history.launches);
    els.search.value = choices.search;
    describe();
    render();
    const wanted = launchInUrl();
    if (wanted && !openLaunch(wanted, { push: false })) {
      window.history.replaceState(null, "", pageUrl());
      els.note.hidden = false;
      els.note.textContent = "The launch in that link isn't in the list yet.";
    }
    document.body.classList.remove("has-failed");
  } catch (error) {
    console.error(error);
    document.body.classList.add("has-failed");
    els.meta.textContent = "";
    els.list.innerHTML = `<div class="empty-state"><h3>The launch history didn't load</h3><p>Check your connection and try again.</p><button class="btn" type="button" data-retry>Try again</button></div>`;
  } finally {
    els.list.removeAttribute("aria-busy");
  }
}

applyOrgColors();
setupStarfield();
setup();
load();
