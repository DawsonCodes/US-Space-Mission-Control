// The numbers on the Stats page: what each year adds up to, who launches most and
// the records. Works on the launches js/history-data.js unpacks. No DOM access.

import { OUTCOME_LABELS } from "./organizations.js";
import { orgColor, providerByKey } from "./providers.js";
import { netPrecisionKind } from "./net-precision.js";
import { historyCountry, launchCount, monthFormat, number, providerLabel, RESULTS, successRate } from "./history-data.js";
import { historyMenu } from "./history-filters.js";

export const STATS_FILTERS = ["year", "country", "provider", "rocket"];
export const SPLITS = ["country", "provider", "result"];

// Checked with a color-vision simulator against the panel behind them. The order is
// part of that: each one is easy to tell from the one it touches.
const COUNTRY_COLORS = { US: "#338ced", RU: "#e76624", CN: "#00a888", FR: "#d28e05" };
const RESULT_COLORS = { success: "#338ced", partial: "#fbb315", failure: "#dc3c3d" };
const OTHER_COLOR = "#7b828f";
const PROVIDERS_SHOWN = 5;

// A record of reliability needs a real number of launches behind it.
export const RELIABLE_FROM = 50;

export const countryColor = (code) => COUNTRY_COLORS[code] || OTHER_COLOR;

// Until every launch has been collected the list has a hole between `through` and
// the last few weeks. Counting those newest launches would draw a year with a few
// hundred launches as one with twenty, so the numbers stop where the record does.
export function coveredHistory(history) {
  if (history.complete) return history;
  const end = Date.parse(history.through);
  return { ...history, launches: history.launches.filter((l) => l.time <= end) };
}

// Every year from the first launch to the last, including any with none.
export function yearsOf(launches) {
  if (!launches.length) return [];
  const first = Number(launches[0].year);
  return Array.from({ length: Number(launches.at(-1).year) - first + 1 }, (_, i) => String(first + i));
}

export function yearRows(years, launches) {
  const rows = new Map(years.map((year) => [year, { year, count: 0, success: 0, partial: 0, failure: 0, unknown: 0 }]));
  for (const launch of launches) {
    const row = rows.get(launch.year);
    row.count += 1;
    row[launch.result] += 1;
  }
  return [...rows.values()];
}

// ---- Launches per year, split -------------------------------------------------

// Distance between two colors as an eye sees it, in OKLab.
function colorDistance(a, b) {
  const lab = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7825617697 * m - 0.808675766 * s
    ];
  };
  const [x, y] = [lab(a), lab(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

// The order that keeps lookalikes from touching in a stack. Provider colors belong
// to the provider, so the order has to give way instead. Ties keep the first order.
export function keepApart(list) {
  let best = { list, gap: -1 };
  const walk = (done, left, gap) => {
    if (gap <= best.gap) return;
    if (!left.length) {
      best = { list: done, gap };
      return;
    }
    left.forEach((item, i) =>
      walk(
        [...done, item],
        left.filter((_, j) => j !== i),
        done.length ? Math.min(gap, colorDistance(done.at(-1).hex, item.hex)) : gap
      )
    );
  };
  walk([], list, Infinity);
  return best.list;
}

const providerHex = (key) => providerByKey(key)?.color || OTHER_COLOR;

const GROUPS = {
  country: {
    other: "Other countries",
    keyOf: (l) => l.country,
    pick: () => Object.keys(COUNTRY_COLORS).map((key) => ({ key, label: historyCountry(key), color: COUNTRY_COLORS[key] }))
  },
  provider: {
    other: "Other providers",
    // By who flew it, so a NASA mission on a Falcon 9 is not stacked twice.
    keyOf: (l) => l.provider?.key || "",
    pick(launches) {
      const counts = new Map();
      for (const { provider } of launches) if (provider) counts.set(provider.key, (counts.get(provider.key) || 0) + 1);
      const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, PROVIDERS_SHOWN);
      return keepApart(top.map(([key]) => ({ key, label: providerLabel(providerByKey(key)), color: orgColor(key), hex: providerHex(key) })));
    }
  },
  result: {
    other: OUTCOME_LABELS.unknown,
    keyOf: (l) => l.result,
    pick: () => RESULTS.map((key) => ({ key, label: OUTCOME_LABELS[key], color: RESULT_COLORS[key] }))
  }
};

// One series for each part of the stack, bottom first, with a count for every year.
// Parts with no launches at all are left out.
export function splitYears(years, launches, split) {
  const group = GROUPS[split];
  const series = group.pick(launches).map(({ key, label, color }) => ({ key, label, color, values: years.map(() => 0) }));
  series.push({ key: "other", label: group.other, color: OTHER_COLOR, values: years.map(() => 0) });
  const at = new Map(series.map((s) => [s.key, s]));
  const first = Number(years[0]);
  for (const launch of launches) (at.get(group.keyOf(launch)) || at.get("other")).values[Number(launch.year) - first] += 1;
  return series.filter((s) => s.values.some(Boolean));
}

// ---- Rankings --------------------------------------------------------------------

// Who or what has launched most. Counted like the menu for the same filter, so a row
// always has the number of launches that picking it would show.
export function ranking(key, launches, choices) {
  return historyMenu(key, launches, choices)
    .options.filter((o) => o.value !== "all" && o.value !== "unknown" && o.count > 0)
    .map((o, i) => ({
      rank: i + 1,
      value: o.value,
      label: key === "provider" ? providerLabel(providerByKey(o.value)) : o.label,
      color: key === "provider" ? o.color : key === "country" ? countryColor(o.value.toUpperCase()) : "",
      count: o.count,
      rate: successRate(o.success, o.count)
    }));
}

// ---- Records ---------------------------------------------------------------------

const dayFormat = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const between = (from, to) => (from === to ? from : `${from} to ${to}`);

// Launches gathered under what `keyOf` gives, in the order they first flew.
function gather(launches, keyOf) {
  const groups = new Map();
  for (const launch of launches) {
    const key = keyOf(launch);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(launch);
  }
  return [...groups.values()];
}

const best = (groups, score) => groups.reduce((top, g) => (!top || score(g) > score(top) ? g : top), null);

function longestRun(launches) {
  let longest = [];
  let run = [];
  for (const launch of launches) {
    if (launch.result === "success") run.push(launch);
    else run = [];
    if (run.length > longest.length) longest = run;
  }
  return longest;
}

// `launches` oldest first. Anything there is nothing to compare for is left out.
export function records(launches) {
  const out = [];
  const add = (label, value, detail, key = "") => out.push({ label, value, detail, key });
  const size = (group) => group.length;

  const years = gather(launches, (l) => l.year);
  if (years.length > 1) {
    const top = best(years, size);
    add("Busiest year", top[0].year, launchCount(top.length));
  }

  // Some old launches are only known to the year, and those are filed under January.
  const months = gather(launches, (l) => (["time", "day", "week", "month"].includes(netPrecisionKind(l)) ? l.net.slice(0, 7) : ""));
  if (months.length > 1) {
    const top = best(months, size);
    add("Busiest month", monthFormat.format(top[0].time), launchCount(top.length));
  }

  const run = longestRun(launches);
  if (run.length > 1) {
    add("Most successes in a row", number.format(run.length), between(monthFormat.format(run[0].time), monthFormat.format(run.at(-1).time)));
  }

  const rockets = gather(launches, (l) => (l.rocketKey === "unknown" ? "" : l.rocketKey));
  if (rockets.length > 1) {
    const rate = (group) => group.filter((l) => l.result === "success").length / group.length;
    const top = best(rockets.filter((g) => g.length >= RELIABLE_FROM), (g) => rate(g) + g.length / 1e6);
    if (top) {
      const success = top.filter((l) => l.result === "success").length;
      add("Most reliable rocket", top[0].rocketLine, `${number.format(success)} of ${launchCount(top.length)} successful`);
    }
    const longest = best(rockets, (g) => g.at(-1).time - g[0].time);
    add("Longest in use", longest[0].rocketLine, between(longest[0].year, longest.at(-1).year));
  } else if (launches.length > 1) {
    const [first, last] = [launches[0], launches.at(-1)];
    add("First launch", first.mission, dayFormat.format(first.time), first.key);
    add("Latest launch", last.mission, dayFormat.format(last.time), last.key);
  }

  const sites = gather(launches, (l) => l.site);
  if (sites.length > 1) {
    const top = best(sites, size);
    add("Busiest launch site", top[0].site, launchCount(top.length));
  }
  return out;
}
