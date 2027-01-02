// The stats page: loads the launches, draws the charts, rankings, records and table
// for whatever the filters leave, and keeps the address in step with them.

import { escapeHtml } from "./utils.js";
import { applyOrgColors } from "./org-theme.js";
import { glide, stretch } from "./motion.js";
import { slideDetails } from "./earth-motion.js";
import { setupMenus } from "./menu.js";
import { setupStarfield } from "./starfield.js";
import { launchCount, monthFormat, number, successRate } from "./history-data.js";
import { emptyChoices, filterHistory, fromQuery, historyFilterCount, historyMenu, toQuery } from "./history-filters.js";
import { drawFigures, drawFilters, loadHistory } from "./history-ui.js";
import { axisScale, yearChart } from "./charts.js";
import { coveredHistory, ranking, records, splitYears, SPLITS, STATS_FILTERS, yearRows, yearsOf } from "./stats-data.js";

const ROWS = 8;

const $ = (id) => document.getElementById(id);
const els = {
  note: $("statsNote"),
  figures: $("statsFigures"),
  filters: $("filterBar"),
  reset: $("btnClearFilters"),
  resetCount: $("filterCount"),
  seeLaunches: $("seeLaunches"),
  results: $("statsResults"),
  split: $("splitSwitch"),
  legend: $("yearsLegend"),
  yearsChart: $("yearsChart"),
  rateChart: $("rateChart"),
  records: $("recordsList"),
  recordsPanel: $("recordsPanel"),
  table: $("yearsTable"),
  tableFold: $("yearsFold"),
  error: $("statsError")
};

let history = { complete: true, through: "", launches: [] };
let choices = emptyChoices();
let split = SPLITS[0];
const expanded = new Set();

const percent = (value) => `${value}%`;

// ---- Charts ------------------------------------------------------------------

const drawYears = yearChart(els.yearsChart, { kind: "stack", height: 240, onPick: pickYear });
const drawRate = yearChart(els.rateChart, { kind: "line", height: 150, onPick: pickYear });

function pickYear(year) {
  choose("year", choices.year === year ? "all" : year);
}

// The first and last position of the picked year or decade.
function pickedRange(years) {
  if (choices.year === "all") return null;
  const start = choices.year.endsWith("s") ? choices.year.slice(0, 3) : choices.year;
  const from = years.findIndex((year) => year.startsWith(start));
  const to = years.findLastIndex((year) => year.startsWith(start));
  return from < 0 ? null : [from, to];
}

// The last year is still going, or only collected up to some point in it.
const yearName = (year, years) => (year === years.at(-1) && isOpenYear(year) ? `${year} so far` : year);
const isOpenYear = (year) => !history.complete || year === String(new Date().getUTCFullYear());

const tipHtml = (title, value, rows = []) =>
  `<strong>${title}</strong><span>${value}</span>${
    rows.length
      ? `<ul>${rows.map((r) => `<li><i style="background:${r.color}"></i><b>${number.format(r.value)}</b> ${escapeHtml(r.label)}</li>`).join("")}</ul>`
      : ""
  }`;

function renderCharts() {
  const years = yearsOf(history.launches);
  // Every year stays on the charts, whichever one is picked.
  const launches = filterHistory(history.launches, choices, "year");
  const rows = yearRows(years, launches);
  const picked = pickedRange(years);

  const series = splitYears(years, launches, split);
  const most = rows.reduce((top, row) => (row.count > top.count ? row : top), rows[0]);
  drawYears({
    years,
    series,
    picked,
    ...axisScale(most.count),
    format: (n) => number.format(n),
    label: `Launches per year from ${years[0]} to ${years.at(-1)}. The most was ${launchCount(most.count)} in ${most.year}. Every year is in the table at the end of the page.`,
    tip: (i) =>
      tipHtml(
        yearName(years[i], years),
        rows[i].count ? launchCount(rows[i].count) : "No launches",
        // Top of the stack first, like the column.
        series.map((s) => ({ ...s, value: s.values[i] })).filter((s) => s.value).reverse()
      )
  });
  els.legend.innerHTML = series.map((s) => `<li><i style="background:${s.color}"></i>${escapeHtml(s.label)}</li>`).join("");
  for (const button of els.split.children) button.setAttribute("aria-pressed", String(button.dataset.split === split));

  drawRate({
    years,
    series: [{ key: "rate", color: "var(--accent)", values: rows.map((row) => (row.count ? row.success / row.count : null)) }],
    picked,
    top: 1,
    ticks: [0, 0.5, 1],
    format: (n) => percent(n * 100),
    label: `Share of launches that succeeded each year, from ${years[0]} to ${years.at(-1)}. Every year is in the table at the end of the page.`,
    tip: (i) =>
      rows[i].count
        ? tipHtml(yearName(years[i], years), `${percent(successRate(rows[i].success, rows[i].count))} successful, ${number.format(rows[i].success)} of ${number.format(rows[i].count)}`)
        : tipHtml(years[i], "No launches")
  });

  els.table.innerHTML = rows
    .filter((row) => row.count)
    .reverse()
    .map(
      (row) => `
          <tr><th scope="row">${yearName(row.year, years)}</th>${[row.count, row.success, row.partial, row.failure]
            .map((n) => `<td>${number.format(n)}</td>`)
            .join("")}<td>${percent(successRate(row.success, row.count))}</td></tr>`
    )
    .join("");
}

// ---- Rankings ----------------------------------------------------------------

function renderRanking(key) {
  const panel = document.querySelector(`[data-ranking="${key}"]`);
  const list = panel.querySelector("ol");
  const all = ranking(key, history.launches, choices);
  const most = all[0]?.count || 1;
  const shown = expanded.has(key) ? all : all.slice(0, ROWS);
  // What is picked stays in view even if it is a long way down.
  const own = all.find((row) => row.value === choices[key]);
  if (own && !shown.includes(own)) shown.push(own);

  const lengths = new Map(Array.from(list.children, (row) => [row.dataset.row, row.querySelector(".rank-bar i")?.getBoundingClientRect().width || 0]));
  glide(list, ".rank-item", "data-row", () => {
    list.innerHTML = shown
      .map(
        (row) => `
            <li class="rank-item" data-row="${escapeHtml(row.value)}">
              <button class="rank-row" type="button" data-pick="${key}" data-value="${escapeHtml(row.value)}" aria-pressed="${row === own}">
                <span class="rank-place">${row.rank}</span>
                <span class="rank-name">${escapeHtml(row.label)}</span>
                <span class="rank-count">${number.format(row.count)}<span class="sr-only"> launches,</span></span>
                <span class="rank-rate">${percent(row.rate)}<span class="sr-only"> successful</span></span>
                <span class="rank-bar" aria-hidden="true"><i style="width:${((row.count / most) * 100).toFixed(2)}%${row.color ? `;background:${row.color}` : ""}"></i></span>
              </button>
            </li>`
      )
      .join("");
  });
  for (const row of list.children) {
    const bar = row.querySelector(".rank-bar i");
    stretch(bar, lengths.get(row.dataset.row) || 0, bar.getBoundingClientRect().width);
  }

  const more = panel.querySelector("[data-more]");
  more.hidden = all.length <= ROWS;
  more.textContent = expanded.has(key) ? "Show fewer" : `Show all ${all.length}`;
  more.setAttribute("aria-expanded", String(expanded.has(key)));
}

// ---- Everything --------------------------------------------------------------

function renderRecords(found) {
  const list = records(found);
  els.recordsPanel.hidden = list.length === 0;
  els.records.innerHTML = list
    .map(({ label, value, detail, key }) => {
      const text = escapeHtml(value);
      return `<div><dt>${label}</dt><dd><strong>${key ? `<a href="history.html?launch=${encodeURIComponent(key)}">${text}</a>` : text}</strong><span>${escapeHtml(detail)}</span></dd></div>`;
    })
    .join("");
}

function render() {
  const found = filterHistory(history.launches, choices);
  const of = (result) => found.filter((l) => l.result === result).length;
  const [success, partial, failure] = [of("success"), of("partial"), of("failure")];
  drawFigures(els.figures, [
    [found.length, found.length === 1 ? "Launch" : "Launches"],
    [successRate(success, found.length), "Successful", "%"],
    [partial, partial === 1 ? "Partial failure" : "Partial failures"],
    [failure, failure === 1 ? "Failure" : "Failures"]
  ]);

  drawFilters(els.filters, STATS_FILTERS, history.launches, choices);
  const count = historyFilterCount(choices);
  els.reset.disabled = count === 0;
  els.resetCount.hidden = count === 0;
  els.resetCount.textContent = String(count);
  els.seeLaunches.setAttribute("href", `history.html${toQuery(choices)}`);

  renderCharts();
  for (const key of ["provider", "country", "rocket"]) renderRanking(key);
  renderRecords(found);
}

// ---- Choices -----------------------------------------------------------------

function saveAddress() {
  const query = toQuery(choices);
  const by = split === SPLITS[0] ? "" : `${query ? "&" : "?"}by=${split}`;
  window.history.replaceState(null, "", `${window.location.pathname}${query}${by}`);
}

function readAddress() {
  const { year, country, provider, rocket } = fromQuery(window.location.search, history.launches);
  choices = { ...emptyChoices(), year, country, provider, rocket };
  const by = new URLSearchParams(window.location.search).get("by");
  split = SPLITS.includes(by) ? by : SPLITS[0];
}

function choose(key, value) {
  if (choices[key] === value) return;
  choices[key] = value;
  render();
  saveAddress();
}

function setup() {
  setupMenus($("menu"), $("menuScrim"), {
    menuFor: (key) => historyMenu(key, history.launches, choices),
    onSelect: choose
  });
  els.reset.addEventListener("click", () => {
    choices = emptyChoices();
    render();
    saveAddress();
  });
  els.filters.addEventListener("click", (event) => {
    const key = event.target.closest("[data-clear-filter]")?.getAttribute("data-clear-filter");
    if (!key) return;
    choose(key, "all");
    els.filters.querySelector(`[data-menu="${key}"]`).focus({ preventScroll: true });
  });
  els.split.addEventListener("click", (event) => {
    const next = event.target.closest("[data-split]")?.dataset.split;
    if (!next || next === split) return;
    split = next;
    renderCharts();
    saveAddress();
  });
  els.results.addEventListener("click", (event) => {
    const more = event.target.closest("[data-more]");
    if (more) {
      const key = more.closest("[data-ranking]").dataset.ranking;
      if (!expanded.delete(key)) expanded.add(key);
      renderRanking(key);
      return;
    }
    const row = event.target.closest("[data-pick]");
    if (!row) return;
    const { pick, value } = row.dataset;
    choose(pick, choices[pick] === value ? "all" : value);
    // The row was drawn again, so the keyboard carries on from the new one.
    els.results.querySelector(`[data-pick="${pick}"][data-value="${CSS.escape(value)}"]`)?.focus({ preventScroll: true });
  });
  els.error.addEventListener("click", (event) => event.target.closest("[data-retry]") && load());
  slideDetails(els.tableFold, els.tableFold.querySelector(".fold-body"));
}

// ---- Loading -----------------------------------------------------------------

async function load() {
  document.body.classList.remove("has-failed");
  els.error.hidden = true;
  try {
    history = coveredHistory(await loadHistory());
    readAddress();
    els.note.hidden = history.complete;
    if (!history.complete) {
      els.note.textContent = `Older launches are still being added. So far these numbers cover ${history.launches[0].year} to ${monthFormat.format(new Date(history.through))}.`;
    }
    render();
    document.body.classList.add("is-ready");
  } catch (error) {
    console.error(error);
    document.body.classList.add("has-failed");
    els.error.hidden = false;
  }
}

applyOrgColors();
setupStarfield();
setup();
load();
