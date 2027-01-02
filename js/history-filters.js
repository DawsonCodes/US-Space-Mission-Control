// Search, filters, counts and menus for the history page, and the address that
// remembers them. Works on the launches js/history-data.js unpacks. No DOM access.

import { OUTCOME_LABELS } from "./organizations.js";
import { orgColor } from "./providers.js";
import { historyCountry, plainText, RESULTS } from "./history-data.js";

// How a launch matches the value picked in each menu.
const RULES = {
  // "1969", or "1960s" for the ten years from 1960.
  year: (l, value) => (value.endsWith("s") ? l.year.slice(0, 3) === value.slice(0, 3) : l.year === value),
  country: (l, value) => l.country.toLowerCase() === value,
  provider: (l, value) => l.tags.includes(value),
  rocket: (l, value) => l.rocketKey === value,
  result: (l, value) => l.result === value
};

export const HISTORY_FILTERS = Object.keys(RULES);
const SORTS = { newest: "Newest first", oldest: "Oldest first" };

export const emptyChoices = () => ({
  search: "",
  sort: "newest",
  ...Object.fromEntries(HISTORY_FILTERS.map((key) => [key, "all"]))
});

// Every word has to be somewhere in the launch, in any order.
function matchesSearch(launch, words) {
  return words.every((word) => launch.text.includes(word));
}

// The launches every choice leaves, oldest first. `except` ignores one menu, which
// is how that menu's own options are counted.
export function filterHistory(launches, choices, except = "") {
  const words = plainText(choices.search).split(/\s+/).filter(Boolean);
  const active = HISTORY_FILTERS.filter((key) => key !== except && choices[key] !== "all");
  return launches.filter((l) => active.every((key) => RULES[key](l, choices[key])) && matchesSearch(l, words));
}

export const historyFilterCount = (choices) =>
  HISTORY_FILTERS.filter((key) => choices[key] !== "all").length + (choices.search.trim() ? 1 : 0);

// ---- Menus -------------------------------------------------------------------

// Each value that is left, with how many launches it has and how many of those
// succeeded, most first.
function tally(launches, valuesOf) {
  const seen = new Map();
  for (const launch of launches) {
    for (const [value, label, extra] of valuesOf(launch)) {
      if (!seen.has(value)) seen.set(value, { value, label, count: 0, success: 0, ...extra });
      const entry = seen.get(value);
      entry.count += 1;
      if (launch.result === "success") entry.success += 1;
    }
  }
  return [...seen.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

const tagName = (launch, key) => (key === launch.provider?.key ? launch.provider.full : "NASA");

const MENUS = {
  year: {
    label: "Year",
    all: "All years",
    options(launches) {
      const years = tally(launches, (l) => [[l.year, l.year]]).sort((a, b) => b.value - a.value);
      const decades = new Map();
      for (const option of years) {
        const decade = `${option.value.slice(0, 3)}0s`;
        if (!decades.has(decade)) decades.set(decade, []);
        decades.get(decade).push({ ...option, group: decade });
      }
      return [...decades].flatMap(([decade, list]) => [
        { value: decade, label: `All of the ${decade}`, count: list.reduce((sum, y) => sum + y.count, 0), group: decade },
        ...list
      ]);
    },
    name: (value) => value
  },
  country: {
    label: "Country",
    all: "All countries",
    options: (launches) => tally(launches, (l) => (l.country ? [[l.country.toLowerCase(), historyCountry(l.country)]] : [])),
    name: (value) => historyCountry(value.toUpperCase())
  },
  provider: {
    label: "Provider",
    all: "All providers",
    options: (launches) =>
      tally(launches, (l) => l.tags.map((key) => [key, tagName(l, key), { color: orgColor(key), search: key === l.provider?.key ? l.provider.name : "" }]))
  },
  rocket: {
    label: "Rocket",
    all: "All rockets",
    options(launches) {
      const list = tally(launches, (l) => [[l.rocketKey, l.rocketLine, { search: l.provider?.name || "" }]]);
      return [...list.filter((o) => o.value !== "unknown"), ...list.filter((o) => o.value === "unknown")];
    }
  },
  result: {
    label: "Result",
    all: "Any result",
    options(launches) {
      const found = tally(launches, (l) => [[l.result, OUTCOME_LABELS[l.result]]]);
      return RESULTS.map((value) => found.find((o) => o.value === value)).filter(Boolean);
    },
    name: (value) => OUTCOME_LABELS[value]
  }
};

// What js/menu.js needs to draw a menu.
export function historyMenu(key, launches, choices) {
  if (key === "sort") {
    return { label: "Sort", value: choices.sort, options: Object.entries(SORTS).map(([value, label]) => ({ value, label })) };
  }
  const menu = MENUS[key];
  const left = filterHistory(launches, choices, key);
  const options = menu.options(left);
  const value = choices[key];
  // A choice the other filters have since ruled out still has to be there to see.
  if (value !== "all" && !options.some((o) => o.value === value)) {
    options.unshift({ value, label: historyLabel(key, launches, choices), count: 0 });
  }
  return { label: menu.label, value, options: [{ value: "all", label: menu.all, count: left.length }, ...options] };
}

// What the button for a menu says.
export function historyLabel(key, launches, choices) {
  if (key === "sort") return SORTS[choices.sort];
  const menu = MENUS[key];
  const value = choices[key];
  if (value === "all") return menu.all;
  if (menu.name) return menu.name(value);
  const launch = launches.find((l) => RULES[key](l, value));
  if (!launch) return value;
  return key === "provider" ? (value === launch.provider?.key ? launch.provider.name : "NASA") : launch.rocketLine;
}

// ---- Years -------------------------------------------------------------------

// Launches and successes for every year from the first to the last, including the
// years with none. `pending` marks years that have not been collected yet.
export function yearSeries(history, launches) {
  if (!history.launches.length) return [];
  const first = Number(history.launches[0].year);
  const last = Number(history.launches.at(-1).year);
  const collected = new Set(history.launches.map((l) => l.year));
  const years = new Map();
  for (let year = first; year <= last; year += 1) {
    years.set(String(year), { year: String(year), count: 0, success: 0, pending: !history.complete && !collected.has(String(year)) });
  }
  for (const launch of launches) {
    const entry = years.get(launch.year);
    entry.count += 1;
    if (launch.result === "success") entry.success += 1;
  }
  return [...years.values()];
}

// ---- Address -----------------------------------------------------------------

// The choices as a query string, leaving out everything at its usual setting, so
// a view can be bookmarked or sent to somebody.
export function toQuery(choices) {
  const params = new URLSearchParams();
  if (choices.search.trim()) params.set("q", choices.search.trim());
  for (const key of HISTORY_FILTERS) if (choices[key] !== "all") params.set(key, choices[key]);
  if (choices.sort !== "newest") params.set("sort", choices.sort);
  const query = params.toString();
  return query ? `?${query}` : "";
}

// Anything in the address that does not match a launch is ignored, so an old or
// mistyped link shows launches rather than an empty page.
export function fromQuery(query, launches) {
  const params = new URLSearchParams(query);
  const choices = emptyChoices();
  choices.search = (params.get("q") || "").slice(0, 80);
  if (Object.hasOwn(SORTS, params.get("sort") || "")) choices.sort = params.get("sort");
  for (const key of HISTORY_FILTERS) {
    const value = (params.get(key) || "").toLowerCase();
    if (key === "year" && !/^\d{4}$|^\d{3}0s$/.test(value)) continue;
    if (value && launches.some((l) => RULES[key](l, value))) choices[key] = value;
  }
  return choices;
}
