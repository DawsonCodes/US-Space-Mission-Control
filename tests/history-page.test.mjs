// The history page: the packed list it loads, its filters and menus, the years,
// and the address that remembers a view.

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

globalThis.window = { matchMedia: () => ({ matches: false }) };

const { launchKey, packHistory, rocketLine, unpackHistory } = await import("../js/history-data.js");
const {
  emptyChoices, filterHistory, fromQuery, historyFilterCount, historyLabel, historyMenu, HISTORY_FILTERS, toQuery, yearSeries
} = await import("../js/history-filters.js");
const { readHistory, writeHistory } = await import("../scripts/history-store.mjs");
const html = readFileSync("history.html", "utf8");
const page = readFileSync("js/history-page.js", "utf8");

let failures = 0;
const check = async (label, fn) => {
  try { await fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};

let n = 0;
const row = (net, over = {}) => {
  const id = `${String(++n).padStart(8, "0")}-aaaa-bbbb-cccc-000000000000`;
  return {
    id, name: `Vostok-K | Flight ${n}`, net, statusId: 3, providerId: 66, providerName: "Soviet Space Program", providerAbbrev: "CCCP",
    providerCountries: ["RU"], rocket: "Vostok-K", rocketFamily: "Vostok", location: "Baikonur Cosmodrome, Republic of Kazakhstan", ...over
  };
};
const USAF = { providerId: 161, providerName: "United States Air Force", providerAbbrev: "USAF", providerCountries: ["US"], location: "Vandenberg SFB, CA, USA" };
const SPACEX = { providerId: 121, providerName: "SpaceX", providerAbbrev: "SpX", providerCountries: ["US"], location: "Cape Canaveral SFS, FL, USA", rocket: "Falcon 9 Block 5", rocketFamily: "Falcon" };
const rows = [
  row("1961-04-12T06:07:00Z", { name: "Vostok-K | Vostok 1" }),
  row("1961-08-06T06:00:00Z", { name: "Vostok-K | Vostok 2" }),
  row("1963-02-28T21:48:00Z", { ...USAF, name: "Thor SLV-2A Agena D | KH-4 | 19", rocket: "Thor SLV-2A Agena D", rocketFamily: "Thor", statusId: 4 }),
  row("1969-01-01T00:00:00Z", { ...USAF, name: "Titan IIIC | OV2-5", rocket: "Titan IIIC", rocketFamily: "Titan", statusId: 7, netPrecision: "Month" }),
  row("2026-12-11T14:00:00Z", { ...SPACEX, name: "Falcon 9 Block 5 | Crew-12", agencies: [{ id: 44, name: "NASA" }], netPrecision: "Second" }),
  row("2026-12-20T14:00:00Z", { ...SPACEX, name: "Falcon 9 Block 5 | Starlink 9", netPrecision: "Second" })
];
const text = packHistory(rows, { complete: false, through: "1969-01-01T00:00:00Z" });
const history = unpackHistory(JSON.parse(text));
const launches = history.launches;
const find = (over) => filterHistory(launches, { ...emptyChoices(), ...over }).map((l) => l.mission);

// ---------- the list file ----------------------------------------------------
await check("every launch survives being packed and unpacked", () => {
  assert.equal(launches.length, rows.length);
  launches.forEach((l, i) => {
    assert.equal(Date.parse(l.net), Date.parse(rows[i].net));
    assert.equal(l.rocket, rows[i].rocket);
    assert.ok(rows[i].id.startsWith(l.key), "the full record could not be found from it");
  });
  assert.deepEqual(launches.map((l) => l.result), ["success", "success", "failure", "partial", "success", "success"]);
  assert.equal(launches[0].mission, "Vostok 1", "the rocket is stored on its own, so the name does not repeat it");
  assert.equal(launches[2].mission, "KH-4 | 19");
  assert.equal(launches[3].netPrecision, "Month");
  assert.equal(launches[0].netPrecision, "");
});

await check("adding a launch at the end changes one line", () => {
  const longer = packHistory([...rows, row("2026-12-28T00:00:00Z", { ...SPACEX, name: "Falcon 9 Block 5 | New" })], { complete: false, through: "1969-01-01T00:00:00Z" });
  const before = text.split("\n").map((l) => l.replace(/,$/, ""));
  const added = longer.split("\n").map((l) => l.replace(/,$/, "")).filter((l) => !before.includes(l));
  assert.equal(added.length, 1, added.join("\n"));
});

await check("a file in another format is refused instead of drawn wrong", () => {
  assert.throws(() => unpackHistory({ schema: 99, launches: [] }));
  assert.throws(() => unpackHistory(null));
});

// The scheduled refresh writes the year files and the list together, but a branch
// can be behind on one of them, so the two are not compared here.
await check("the published list can be read", () => {
  const list = unpackHistory(JSON.parse(readFileSync("data/history/all.json", "utf8"))).launches;
  assert.ok(list.length > 600);
  assert.equal(new Set(list.map((l) => l.key)).size, list.length, "two launches share a key");
});

await check("the refresh writes the list from every year file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "history-"));
  try {
    const store = { rows: new Map(rows.map((r) => [r.id, r])), complete: false, through: "1969-01-01T00:00:00Z" };
    assert.ok((await writeHistory(dir, store)).includes("all.json"));
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "all.json"), "utf8")).launches.map((l) => l[0]), rows.map(launchKey));
    assert.equal((await readHistory(dir)).rows.size, rows.length, "the list was read back as a year");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- rockets ------------------------------------------------------------
await check("variants are grouped under the rocket people know", () => {
  const cases = {
    "Titan 34B|Titan": "Titan", "Soyuz-U-PVB|Soyuz": "Soyuz", "Soyuz U|": "Soyuz", "Molniya-M 2BL|R-7": "Molniya", "Proton-K/DM-2M|Proton / UR-500": "Proton",
    "UR-500|Proton / UR-500": "Proton", "Delta II 7920-10C|Delta": "Delta II", "Delta 2914|Delta": "Delta", "Atlas V 401|Atlas": "Atlas V", "SM-65D Atlas|Atlas": "Atlas",
    "Saturn IB|Saturn": "Saturn IB", "Saturn V|Saturn": "Saturn V", "Ariane 44L|Ariane": "Ariane 4", "Ariane 5 ECA+|Ariane": "Ariane 5", "Ariane 62|Ariane": "Ariane 6",
    "Zenit 3SL|Zenith": "Zenit", "Feng Bao 1|": "Feng Bao", "Falcon 1|Falcon": "Falcon 1", "Falcon 9 v1.0|Falcon": "Falcon 9", "Falcon Heavy|Falcon": "Falcon Heavy",
    "H-IIA 202|H-II": "H-IIA", "H-I|": "H-I", "Juno-I|": "Juno I", "Juno II|": "Juno II", "North American X-15|": "X-15", "Long March 2F/G|Long March": "Long March 2",
    "Space Shuttle|": "Space Shuttle", "Unknown|": "", "|": ""
  };
  for (const [key, expected] of Object.entries(cases)) assert.equal(rocketLine(...key.split("|")), expected, key);
});

// ---------- filters ------------------------------------------------------------
await check("each filter does what it says", () => {
  assert.deepEqual(find({ year: "1961" }), ["Vostok 1", "Vostok 2"]);
  assert.equal(find({ year: "1960s" }).length, 4);
  assert.equal(find({ country: "us" }).length, 4);
  assert.deepEqual(find({ provider: "us-air-force", result: "failure" }), ["KH-4 | 19"]);
  assert.deepEqual(find({ rocket: "titan" }), ["OV2-5"]);
  assert.deepEqual(find({ provider: "nasa" }), ["Crew-12"], "a NASA mission on another provider's rocket counts under NASA");
  assert.equal(find({ provider: "spacex" }).length, 2, "and still under that provider");
});

await check("search takes words in any order, from any column", () => {
  assert.deepEqual(find({ search: "baikonur vostok 1" }).includes("Vostok 1"), true);
  assert.deepEqual(find({ search: "soviet union" }).length, 2);
  assert.deepEqual(find({ search: "AGENA vandenberg" }), ["KH-4 | 19"]);
  assert.deepEqual(find({ search: "nasa falcon" }), ["Crew-12"]);
  assert.deepEqual(find({ search: "nothing here" }), []);
  assert.deepEqual(find({ search: "california" }), ["KH-4 | 19", "OV2-5"], "the state is found by its name");
  assert.deepEqual(find({ search: "titan 5" }), ["OV2-5"]);
  assert.deepEqual(find({ search: "titan 2" }), [], "a number has to start a word");
  assert.equal(find({ search: "   " }).length, rows.length);
});

await check("every option leaves as many launches as it says", () => {
  for (const choices of [emptyChoices(), { ...emptyChoices(), country: "us" }, { ...emptyChoices(), search: "falcon" }]) {
    for (const key of HISTORY_FILTERS) {
      const menu = historyMenu(key, launches, choices);
      assert.ok(menu.options.some((o) => o.value === menu.value), `${key}: nothing is ticked`);
      for (const option of menu.options) {
        assert.equal(filterHistory(launches, { ...choices, [key]: option.value }).length, option.count, `${key}: ${option.label}`);
        assert.ok(option.count > 0, `${key}: ${option.label} would empty the page`);
      }
    }
  }
});

await check("years are listed under their decade, newest first", () => {
  const options = historyMenu("year", launches, emptyChoices()).options;
  assert.deepEqual(options.map((o) => o.label), ["All years", "All of the 2020s", "2026", "All of the 1960s", "1969", "1963", "1961"]);
  assert.equal(options[3].count, 4);
});

await check("a choice the other filters rule out can still be seen and undone", () => {
  const menu = historyMenu("rocket", launches, { ...emptyChoices(), rocket: "titan", country: "ru" });
  assert.deepEqual(menu.options[1], { value: "titan", label: "Titan", count: 0 });
});

await check("buttons name what is picked", () => {
  const label = (key, value) => historyLabel(key, launches, { ...emptyChoices(), [key]: value });
  assert.equal(label("country", "ru"), "Russia and Soviet Union");
  assert.equal(label("provider", "nasa"), "NASA");
  assert.equal(label("provider", "us-air-force"), "US Air Force");
  assert.equal(label("rocket", "falcon-9"), "Falcon 9");
  assert.equal(label("result", "partial"), "Partial failure");
  assert.equal(label("year", "1960s"), "1960s");
});

// ---------- years ----------------------------------------------------------------
await check("a year with no launches is not the same as a year not added yet", () => {
  const series = yearSeries(history, launches);
  assert.equal(series.length, 2026 - 1961 + 1);
  const year = (y) => series.find((s) => s.year === y);
  assert.deepEqual(year("1961"), { year: "1961", count: 2, success: 2, pending: false });
  assert.equal(year("1990").pending, true);
  assert.equal(yearSeries({ ...history, complete: true }, launches).some((s) => s.pending), false);
  const filtered = yearSeries(history, launches.filter((l) => l.result === "failure")).find((s) => s.year === "1961");
  assert.deepEqual([filtered.count, filtered.pending], [0, false]);
  assert.deepEqual(yearSeries({ complete: true, launches: [] }, []), []);
});

// ---------- address ----------------------------------------------------------------
await check("a view survives a trip through the address", () => {
  const choices = { search: "agena & thor", sort: "oldest", year: "1960s", country: "us", provider: "us-air-force", rocket: "thor", result: "failure" };
  assert.deepEqual(fromQuery(toQuery(choices), launches), choices);
  assert.equal(toQuery(emptyChoices()), "");
  assert.equal(historyFilterCount(choices), 6);
});

await check("a broken link shows launches, not an empty page", () => {
  const choices = fromQuery("?year=1999&country=<script>&rocket=warp&result=great&sort=sideways&provider=__proto__", launches);
  assert.deepEqual(choices, emptyChoices());
  assert.equal(fromQuery("?sort=constructor", launches).sort, "newest");
});

// ---------- the page -----------------------------------------------------------------
await check("every filter has a button, a label and a way to clear it", () => {
  for (const key of HISTORY_FILTERS) {
    assert.ok(html.includes(`data-menu="${key}"`) && html.includes(`data-clear-filter="${key}"`), key);
    const button = html.slice(html.indexOf(`data-menu="${key}"`));
    assert.equal(/data-value>([^<]*)</.exec(button)[1], historyLabel(key, launches, emptyChoices()), key);
  }
});

await check("every element the script looks up is on the page", () => {
  for (const [, id] of page.matchAll(/\$\("(\w+)"\)/g)) assert.ok(html.includes(`id="${id}"`), `#${id} is missing`);
});

await check("names from Launch Library are escaped", () => {
  const body = /function rowHtml\(launch\) \{[\s\S]*?\n\}/.exec(page)[0];
  for (const field of ["launch.mission", "launch.site", "launch.key"]) assert.ok(body.includes(`escapeHtml(${field})`), field);
  assert.match(body, /escapeHtml\(launch\.rocket \|\|/);
});

await check("the page reads published files only, and a year's file when it is needed", () => {
  const shared = readFileSync("js/history-ui.js", "utf8");
  const reads = (page + shared).match(/fetch\(\w+/g).sort();
  assert.deepEqual(reads, ["HISTORY_" + "LIST", "historyYearUrl"].map((name) => `fetch(${name}`));
  assert.ok(!/thespacedevs\.com\/2/.test(page + html));
  assert.ok(existsSync("data/history/all.json"));
});

await check("every launch is a real link to its own details", () => {
  const body = /function rowHtml\(launch\) \{[\s\S]*?\n\}/.exec(page)[0];
  assert.match(body, /<a class="history-open" href="\$\{escapeHtml\(pageUrl\(launch\.key\)\)\}"/);
  assert.match(page, /event\.ctrlKey \|\| event\.metaKey/, "opening in a new tab was taken over");
  assert.match(html, /id="launchModal"[\s\S]*?aria-labelledby="pastTitle"[\s\S]*?data-overlay-panel/);
});

await check("the address keeps the filters next to the launch", () => {
  const choices = { ...emptyChoices(), search: "apollo" };
  assert.deepEqual(fromQuery(`${toQuery(choices)}&launch=abc`), fromQuery(toQuery(choices)), "the launch leaked into the filters");
});

await check("a link to a mission that has flown goes to its entry here", () => {
  const main = readFileSync("js/main.js", "utf8");
  assert.match(main, /location\.replace\(`history\.html\?launch=/);
  assert.match(readFileSync("index.html", "utf8"), /<a class="more-menu-item" href="history\.html"[^>]*>Launch history<\/a>/);
});

await check("every page links to the others and marks where you are", () => {
  const home = readFileSync("index.html", "utf8");
  for (const [name, source, current] of [["index.html", home, "\\./"], ["history.html", html, "history\\.html"], ["stats.html", readFileSync("stats.html", "utf8"), "stats\\.html"], ["earth.html", readFileSync("earth.html", "utf8"), "earth\\.html"]]) {
    const nav = /<nav class="site-nav"[\s\S]*?<\/nav>/.exec(source)[0];
    assert.match(nav, /href="\.\/"/, name);
    assert.match(nav, /href="history\.html"/, name);
    assert.match(nav, /href="stats\.html"/, name);
    assert.match(nav, /href="earth\.html"/, name);
    assert.match(nav, new RegExp(`href="${current}" aria-current="page"`), name);
  }
});

if (failures > 0) { console.error(`\n${failures} history-page check(s) failed.`); process.exit(1); }
console.log("\nHistory-page checks passed.");
