// The filter bar: what each menu offers, the numbers beside the options, and how
// choices are remembered between visits.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.window = { matchMedia: () => ({ matches: false }) };

const { state } = await import("../js/state.js");
const { applyFilters, activeFilterCount, dropDeadFilters, FILTER_KEYS, matchesDateRange, resetFilterState } = await import("../js/filters.js");
const { menuFor, menuValueLabel } = await import("../js/filter-options.js");
const { buildMenuHtml, SEARCH_FROM } = await import("../js/menu.js");
const { loadPreferences, savePreferences } = await import("../js/storage.js");
const orgs = await import("../js/organizations.js");
const html = readFileSync("index.html", "utf8");

let failures = 0;
const check = (label, fn) => {
  resetFilterState();
  state.sortMode = "soonest";
  state.launches = launches;
  try { fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.stack.split("\n").slice(0, 2).join(" ")}`); }
};

const DAY = 86400000;
const at = (days) => new Date(Date.now() + days * DAY).toISOString();
const mk = (id, over = {}) => ({
  id, name: id, net: at(10), netPrecision: "Minute", statusName: "To Be Determined", statusId: 2, providerId: 121, providerName: "SpaceX", agencies: [],
  rocket: "Falcon 9 Block 5", missionType: "Communications", orbitName: "Low Earth Orbit", orbitAbbrev: "LEO",
  padName: "SLC-40", location: "Cape Canaveral SFS, FL, USA", padCountry: "US", ...over
});
const launches = [
  mk("a"),
  mk("b", { missionType: "Earth Science", statusName: "Go for Launch", statusId: 1 }),
  mk("c", { rocket: "Ariane 62", providerId: 115, providerName: "Arianespace", location: "Guiana Space Centre, French Guiana", padName: "ELA-4", padCountry: "GF", net: at(60) }),
  mk("d", { rocket: "Ariane 64 Block 2", providerId: 115, providerName: "Arianespace", location: "Guiana Space Centre, French Guiana", padName: "ELA-4", padCountry: "GF", missionType: "Lunar Exploration", orbitName: "Lunar Orbit", orbitAbbrev: "LO" }),
  mk("e", { rocket: "Firefly Alpha Block 2", providerId: 265, providerName: "Firefly Aerospace", location: "Andøya Spaceport, Norway", padName: "Pad A", padCountry: "NO", missionType: "", net: "2029-12-31T00:00:00Z", netPrecision: "Decade" }),
  mk("f", { rocket: "", location: "", padName: "", padCountry: "" })
];

const counts = (key) => Object.fromEntries(menuFor(key).options.map((o) => [o.value, o.count]));

check("every menu button on the page has a menu, and every filter a button", () => {
  const keys = [...html.matchAll(/data-menu="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual([...keys].sort(), [...FILTER_KEYS, "sortMode", "dateMode"].sort());
  for (const key of keys) {
    const menu = menuFor(key);
    assert.ok(menu.options.length >= 2, key);
    assert.ok(menu.options.some((o) => o.value === menu.value), `${key}: nothing is ticked`);
  }
  for (const key of FILTER_KEYS) assert.ok(html.includes(`data-clear-filter="${key}"`), `${key} cannot be cleared on its own`);
});

check("the page starts with the same words the menus use", () => {
  for (const key of [...FILTER_KEYS, "sortMode", "dateMode"]) {
    const button = html.slice(html.indexOf(`data-menu="${key}"`));
    assert.equal(/data-value>([^<]*)</.exec(button)[1], menuValueLabel(key), key);
  }
});

check("each option counts the launches it would leave", () => {
  for (const key of FILTER_KEYS) {
    for (const { value, label, count } of menuFor(key).options) {
      resetFilterState();
      state[key] = value;
      applyFilters();
      assert.equal(state.filteredLaunches.length, count, `${key}: ${label}`);
    }
    resetFilterState();
  }
});

check("counts follow the other filters but not the menu's own choice", () => {
  state.missionType = "communications";
  const before = counts("missionType");
  assert.equal(before.all, 6, "choosing a type must not zero the other types");
  assert.equal(before["national-security"], undefined, "a type nobody is flying is not offered");
  assert.equal(counts("rocket")["ariane-6"], 1, "one Ariane 6 is a communications launch, the other is not");
  state.activeOrg = "spacex";
  assert.equal(counts("rocket")["ariane-6"], 0);
});

check("variants of one rocket are one choice", () => {
  assert.deepEqual(menuFor("rocket").options.map((o) => o.label), ["All rockets", "Falcon 9", "Ariane 6", "Alpha", "Not listed"]);
  const name = (rocket) => orgs.rocketName({ rocket });
  assert.equal(name("Falcon Heavy"), "Falcon Heavy");
  assert.equal(name("Vulcan VC6L"), "Vulcan");
  assert.equal(name("Long March 12A"), "Long March 12");
  assert.equal(name("Long March 2F/G"), "Long March 2");
  assert.equal(name("Minotaur IV"), "Minotaur IV", "a rocket with no variants keeps its name");
  assert.equal(name("Unknown Rocket"), "");
});

check("sites come from the launches, under the country they are in", () => {
  const sites = menuFor("launchSite").options;
  assert.deepEqual(sites.map((s) => s.label), ["All sites", "Guiana Space Centre", "Cape Canaveral", "Andøya Spaceport", "Site not listed"]);
  assert.equal(sites[2].group, "United States");
  assert.equal(sites[3].group, "Norway");
  assert.equal(sites[3].value, "loc-and-ya-spaceport");
});

check("science opens out into what is being studied", () => {
  const types = menuFor("missionType").options;
  assert.equal(types.find((t) => t.value === "science").count, 2);
  assert.equal(types.find((t) => t.value === "science-earth").count, 1);
  assert.equal(types.find((t) => t.value === "science-moon").group, "Science");
});

check("a launch known only to the decade is not filed under a year", () => {
  const vague = launches[4];
  for (const range of ["year", "year1", "year2", "later", "90d"]) assert.ok(!matchesDateRange(vague, range), range);
  assert.ok(matchesDateRange(vague, "undated"));
  assert.ok(matchesDateRange(launches[0], "timed"));
});

check("sorting by probability is only offered when it would do something", () => {
  assert.ok(!menuFor("sortMode").options.some((o) => o.value === "probability"));
  state.launches = [...launches, mk("g", { probability: 80 })];
  assert.ok(menuFor("sortMode").options.some((o) => o.value === "probability"));
});

check("sorting by provider groups them, soonest first within each", () => {
  state.sortMode = "provider";
  applyFilters();
  assert.deepEqual(state.filteredLaunches.map((l) => l.id).slice(0, 3), ["d", "c", "e"]);
});

check("choices survive a reload", () => {
  Object.assign(state, { missionType: "science-earth", rocket: "falcon-9", dateRange: "90d", launchSite: "loc-guiana-space-centre", orbit: "orbital", status: "go", sortMode: "provider" });
  savePreferences();
  resetFilterState();
  state.sortMode = "soonest";
  loadPreferences();
  assert.deepEqual(FILTER_KEYS.map((k) => state[k]), ["science-earth", "falcon-9", "90d", "loc-guiana-space-centre", "orbital", "go"]);
  assert.equal(state.sortMode, "provider");
});

const PREFS = [...store.keys()].find((k) => store.get(k).includes("missionType"));
const load = (prefs) => { store.set(PREFS, JSON.stringify(prefs)); loadPreferences(); };

check("the old Flight type choice carries over to Orbit", () => {
  load({ flightType: "suborbital", orbit: "all" });
  assert.equal(state.orbit, "suborbital");
});

check("a damaged saved choice is ignored", () => {
  load({ missionType: "<img>", rocket: 7, launchSite: "x".repeat(99), dateRange: "tomorrow", orbit: [], status: "great", sortMode: "random" });
  assert.equal(activeFilterCount(), 0);
  assert.equal(state.sortMode, "soonest");
});

check("a remembered choice nothing matches any more is dropped", () => {
  Object.assign(state, { rocket: "atlas-v", status: "hold", launchSite: "cape-canaveral", dateRange: "24h" });
  dropDeadFilters();
  assert.equal(state.rocket, "all");
  assert.equal(state.status, "all");
  assert.equal(state.launchSite, "cape-canaveral");
  assert.equal(state.dateRange, "24h", "an empty day is an answer, not a dead choice");
});

// ---------- the menu's own markup -------------------------------------------
check("the menu is a listbox with one option ticked and empty ones off", () => {
  const menu = buildMenuHtml({
    label: "Orbit", value: "leo",
    options: [{ value: "all", label: "All", count: 3 }, { value: "leo", label: "Low", count: 3, group: "Orbit" }, { value: "geo", label: "High", count: 0, group: "Orbit" }]
  });
  assert.match(menu, /role="listbox"/);
  assert.equal(menu.match(/aria-selected="true"/g).length, 1);
  assert.match(menu, /data-value="geo"[\s\S]*?aria-disabled="true"/);
  assert.match(menu, /role="group" aria-label="Orbit"/);
  assert.ok(!/id="menuSearch"/.test(menu), "three options do not need a search box");
});

check("an option that is chosen can be seen and undone even with no launches", () => {
  const menu = buildMenuHtml({ label: "Rocket", value: "x", options: [{ value: "all", label: "All", count: 0 }, { value: "x", label: "X", count: 0 }] });
  const chosen = /<div class="menu-option"[^>]*data-value="x"[\s\S]*?>/.exec(menu)[0];
  assert.ok(!/aria-disabled/.test(chosen));
});

check("a long menu can be searched, and names from the feed are escaped", () => {
  const options = Array.from({ length: SEARCH_FROM }, (_, i) => ({ value: `v${i}`, label: `<b>${i}</b>` }));
  const menu = buildMenuHtml({ label: "Rocket", value: "v0", options });
  assert.match(menu, /id="menuSearch"[^>]*role="combobox"/);
  assert.ok(!menu.includes("<b>"));
});

if (failures > 0) { console.error(`\n${failures} filter-menu check(s) failed.`); process.exit(1); }
console.log("\nFilter-menu checks passed.");
