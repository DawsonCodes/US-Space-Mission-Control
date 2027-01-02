// The Stats page: the totals, splits, rankings and records, and the geometry of its
// two charts.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

globalThis.window = { matchMedia: () => ({ matches: false }) };

const { packHistory, successRate, unpackHistory } = await import("../js/history-data.js");
const { emptyChoices, filterHistory, fromQuery } = await import("../js/history-filters.js");
const { countryColor, coveredHistory, keepApart, ranking, records, RELIABLE_FROM, splitYears, SPLITS, STATS_FILTERS, yearRows, yearsOf } =
  await import("../js/stats-data.js");
const { axisScale, columns, linePath, stackPaths, yearLabels } = await import("../js/charts.js");
const html = readFileSync("stats.html", "utf8");
const page = readFileSync("js/stats-page.js", "utf8");

let failures = 0;
const check = (label, fn) => {
  try { fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};

let n = 0;
const SOVIET = { providerId: 66, providerName: "Soviet Space Program", providerCountries: ["RU"], rocket: "Vostok-K", rocketFamily: "Vostok", location: "Baikonur Cosmodrome, Republic of Kazakhstan" };
const SPACEX = { providerId: 121, providerName: "SpaceX", providerCountries: ["US"], rocket: "Falcon 9 Block 5", rocketFamily: "Falcon", location: "Cape Canaveral SFS, FL, USA" };
const INDIA = { providerId: 31, providerName: "Indian Space Research Organization", providerCountries: ["IN"], rocket: "PSLV-XL", rocketFamily: "PSLV", location: "Satish Dhawan Space Centre, India" };
const row = (net, over = SOVIET) => ({ id: `${String(++n).padStart(8, "0")}-aaaa-x`, name: `Rocket | Flight ${n}`, net, netPrecision: "Minute", statusId: 3, ...over });
const load = (rows, options = { complete: true }) =>
  unpackHistory(JSON.parse(packHistory([...rows].sort((a, b) => Date.parse(a.net) - Date.parse(b.net)), options)));

const rows = [
  row("1961-04-12T06:07:00Z"),
  row("1961-08-06T06:00:00Z", { ...SOVIET, statusId: 4 }),
  row("1963-06-14T12:00:00Z"),
  row("2020-05-30T19:22:00Z", { ...SPACEX, agencies: [{ id: 44, name: "NASA" }] }),
  row("2020-06-13T09:21:00Z", SPACEX),
  row("2020-06-30T20:10:00Z", { ...SPACEX, statusId: 7 }),
  row("2021-02-28T04:54:00Z", INDIA)
];
const history = load(rows);
const launches = history.launches;
const years = yearsOf(launches);
const sum = (list) => list.reduce((a, b) => a + b, 0);

// ---------- the totals -------------------------------------------------------
check("years run from the first launch to the last, with none skipped", () => {
  assert.equal(years.length, 2021 - 1961 + 1);
  const table = yearRows(years, launches);
  assert.deepEqual(table[0], { year: "1961", count: 2, success: 1, partial: 0, failure: 1, unknown: 0 });
  assert.equal(table[1].count, 0);
  assert.equal(sum(table.map((r) => r.count)), launches.length);
});

check("every split adds up to the same number of launches each year", () => {
  for (const split of SPLITS) {
    const series = splitYears(years, launches, split);
    yearRows(years, launches).forEach((r, i) => assert.equal(sum(series.map((s) => s.values[i])), r.count, `${split} in ${r.year}`));
    assert.ok(series.every((s) => s.label && s.color && s.values.some(Boolean)), `${split}: a part with nothing in it is listed`);
  }
});

check("a NASA mission is stacked once, under whoever flew it", () => {
  const series = splitYears(years, launches, "provider");
  assert.ok(!series.some((s) => s.key === "nasa"));
  assert.equal(series.find((s) => s.key === "spacex").values[years.indexOf("2020")], 3);
});

check("a country keeps its color whatever else is on the chart", () => {
  const all = splitYears(years, launches, "country");
  const some = splitYears(years, launches.filter((l) => l.country === "US"), "country");
  assert.equal(all.find((s) => s.key === "US").color, some[0].color);
  assert.equal(countryColor("IN"), all.find((s) => s.key === "other").color, "a country without a series takes the color of the rest");
});

check("lookalike colors are not stacked on each other", () => {
  const list = [{ hex: "#cb4cd9" }, { hex: "#eb52a6" }, { hex: "#5aa0ff" }, { hex: "#65d467" }];
  const order = keepApart(list).map((c) => c.hex);
  assert.equal(order.length, 4);
  assert.notEqual(Math.abs(order.indexOf("#cb4cd9") - order.indexOf("#eb52a6")), 1);
  assert.deepEqual(keepApart([]), []);
  assert.deepEqual(keepApart([list[0]]), [list[0]]);
});

check("a rate only says 100% when everything worked", () => {
  assert.equal(successRate(999, 1000), 99);
  assert.equal(successRate(1000, 1000), 100);
  assert.equal(successRate(1, 1000), 1);
  assert.equal(successRate(0, 5), 0);
  assert.equal(successRate(0, 0), 0);
});

// ---------- a history that is still being collected ----------------------------
check("the newest launches wait until the years before them are in", () => {
  const partial = coveredHistory(load(rows, { complete: false, through: "1963-06-14T12:00:00Z" }));
  assert.deepEqual(partial.launches.map((l) => l.year), ["1961", "1961", "1963"]);
  assert.equal(yearsOf(partial.launches).at(-1), "1963", "a year with a handful of its launches was drawn as a quiet one");
  assert.equal(coveredHistory(history), history);
});

// ---------- rankings --------------------------------------------------------------
check("a row has as many launches as picking it shows", () => {
  for (const choices of [emptyChoices(), { ...emptyChoices(), country: "us" }, { ...emptyChoices(), year: "2020" }]) {
    for (const key of ["provider", "country", "rocket"]) {
      const list = ranking(key, launches, choices);
      assert.ok(list.length > 0);
      list.forEach((r, i) => {
        const found = filterHistory(launches, { ...choices, [key]: r.value });
        assert.equal(found.length, r.count, `${key} ${r.label}`);
        assert.equal(successRate(found.filter((l) => l.result === "success").length, found.length), r.rate);
        assert.equal(r.rank, i + 1);
        assert.ok(i === 0 || list[i - 1].count >= r.count, "not in order");
      });
    }
  }
});

check("picking a row keeps the others to compare it with", () => {
  assert.equal(ranking("country", launches, { ...emptyChoices(), country: "us" }).length, 3);
});

// ---------- records ------------------------------------------------------------------
const record = (list, label) => records(list).find((r) => r.label === label);

check("records name the right year, month, run and site", () => {
  assert.deepEqual([record(launches, "Busiest year").value, record(launches, "Busiest year").detail], ["2020", "3 launches"]);
  assert.equal(record(launches, "Busiest month").value, "June 2020");
  assert.deepEqual([record(launches, "Most successes in a row").value, record(launches, "Most successes in a row").detail], ["3", "June 1963 to June 2020"]);
  assert.equal(record(launches, "Longest in use").detail, "1961 to 1963");
  assert.ok(["Baikonur Cosmodrome", "Cape Canaveral"].includes(record(launches, "Busiest launch site").value));
});

check("the most reliable rocket needs enough launches to say so", () => {
  assert.equal(record(launches, "Most reliable rocket"), undefined);
  const day = (i) => new Date(Date.UTC(2015, 0, 1 + i)).toISOString();
  const many = [
    ...Array.from({ length: RELIABLE_FROM }, (_, i) => row(day(i * 2), { ...SPACEX, statusId: i === 9 ? 4 : 3 })),
    ...Array.from({ length: RELIABLE_FROM - 1 }, (_, i) => row(day(i * 2 + 1), INDIA))
  ];
  const top = record(load(many).launches, "Most reliable rocket");
  assert.deepEqual([top.value, top.detail], ["Falcon 9", `${RELIABLE_FROM - 1} of ${RELIABLE_FROM} launches successful`]);
});

check("launches only known to the year do not make January the busiest month", () => {
  const vague = Array.from({ length: 5 }, () => row("1965-01-01T00:00:00Z", { ...SOVIET, netPrecision: "Year" }));
  assert.equal(record(load([...rows, ...vague]).launches, "Busiest month").value, "June 2020");
});

check("one rocket gets its first and latest launch instead", () => {
  const list = records(launches.filter((l) => l.rocketKey === "falcon-9"));
  const labels = list.map((r) => r.label);
  assert.ok(labels.includes("First launch") && labels.includes("Latest launch"));
  assert.ok(!labels.includes("Longest in use"));
  assert.ok(list.find((r) => r.label === "First launch").key, "nothing to link to");
  assert.deepEqual(records([]), []);
});

// ---------- chart geometry ------------------------------------------------------------
check("the scale is round numbers that hold the highest value", () => {
  for (const max of [1, 3, 7, 12, 49, 146, 330, 1999]) {
    const { top, ticks } = axisScale(max);
    assert.ok(top >= max && top <= max * 2 + 1, `${max} on a scale to ${top}`);
    assert.ok(ticks.length >= 2 && ticks.length <= 6, `${ticks.length} lines for ${max}`);
    assert.ok(ticks.every(Number.isInteger), "half a launch");
    assert.equal(ticks.at(-1), top);
  }
  assert.deepEqual(axisScale(0), { top: 1, ticks: [0, 1] });
});

check("columns stay inside their slots and share one width", () => {
  for (const [count, width] of [[71, 290], [71, 1240], [17, 290], [1, 1240]]) {
    const cols = columns(count, width);
    assert.equal(new Set(cols.map((c) => c.size)).size, 1);
    assert.ok(cols.every((c) => c.size >= 1 && c.size <= 24 && Number.isInteger(c.x)));
    cols.slice(1).forEach((c, i) => assert.ok(c.x >= cols[i].x + cols[i].size, `columns ${i} and ${i + 1} overlap at ${width}`));
  }
});

check("year labels do not run into each other", () => {
  const list = Array.from({ length: 71 }, (_, i) => String(1957 + i));
  for (const width of [240, 290, 700, 1240]) assert.ok((yearLabels(list, width)[1] - yearLabels(list, width)[0]) * (width / 71) >= 40, String(width));
});

check("a stack fills the height its numbers ask for, and an empty year draws nothing", () => {
  const cols = columns(2, 100);
  const paths = stackPaths([[0.5, 0], [0.5, 0]], cols, 100);
  assert.match(paths[0], /^M\S+ 100\.0V/);
  assert.equal(paths.join("").match(/M/g).length, 2);
  assert.ok(!/NaN|undefined/.test(paths.join("")));
});

check("the line breaks over a year with no launches", () => {
  const cols = columns(5, 100);
  const path = linePath([0.5, 1, null, 0.2, null], cols, 100);
  assert.equal(path.match(/M/g).length, 2);
  assert.match(path, /h0\.01$/, "a year on its own has to show as a dot");
});

// ---------- the real record --------------------------------------------------------------
check("the published list adds up", () => {
  const real = coveredHistory(unpackHistory(JSON.parse(readFileSync("data/history/all.json", "utf8"))));
  const list = yearsOf(real.launches);
  for (const split of SPLITS) assert.equal(sum(splitYears(list, real.launches, split).flatMap((s) => s.values)), real.launches.length, split);
  assert.ok(records(real.launches).length >= 5);
});

// ---------- the page ------------------------------------------------------------------------
check("every element the script looks up is on the page", () => {
  for (const [, id] of page.matchAll(/\$\("(\w+)"\)/g)) assert.ok(html.includes(`id="${id}"`), `#${id} is missing`);
  for (const key of STATS_FILTERS) assert.ok(html.includes(`data-menu="${key}"`) && html.includes(`data-clear-filter="${key}"`), key);
  for (const key of ["provider", "country", "rocket"]) assert.ok(html.includes(`data-ranking="${key}"`), key);
  for (const split of SPLITS) assert.ok(html.includes(`data-split="${split}"`), split);
});

check("the charts have a name, and a table with the same numbers", () => {
  assert.equal(html.match(/class="chart" id="\w+" role="img"/g).length, 2);
  assert.equal(page.match(/is in the table at the end of the page/g).length, 2);
  assert.match(html, /<th scope="col">Year<\/th>/);
});

check("names from Launch Library are escaped", () => {
  for (const field of ["r.label", "s.label", "row.label", "row.value", "value", "detail"]) assert.ok(page.includes(`escapeHtml(${field})`), field);
});

check("the address can only hold what the page can show", () => {
  assert.equal(fromQuery("?year=1961&by=provider", launches).year, "1961");
  assert.match(page, /SPLITS\.includes\(by\) \? by : SPLITS\[0\]/);
});

if (failures > 0) { console.error(`\n${failures} stats check(s) failed.`); process.exit(1); }
console.log("\nStats-page checks passed.");
