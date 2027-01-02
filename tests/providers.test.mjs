// Who is who: names, home countries and colours for every provider, the tabs and
// tiles built from them, and the full list grouped by country.

import assert from "node:assert/strict";

const {
  countCountries, countryKey, countryName, countryTotals, orgColor, orgName, providerByKey, providerOf, providerTotals
} = await import("../js/providers.js");
const { matchesOrg, orgTags } = await import("../js/organizations.js");
const { isReadableAccent } = await import("../js/org-theme.js");
const { buildDirectoryHtml, buildTabsHtml, buildTilesHtml, featured, totalsFor, TILE_COUNT } = await import("../js/provider-view.js");
const { matchesKeyword } = await import("../js/filters.js");

let failures = 0;
const check = (label, fn) => {
  try { fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};

// As Launch Library sends them: id, name, abbreviation, countries.
const SENT = {
  spacex: [121, "SpaceX", "SpX", ["US"]],
  ula: [124, "United Launch Alliance", "ULA", ["US"]],
  rocketLab: [147, "Rocket Lab", "RL", ["US"]],
  ariane: [115, "Arianespace", "ASA", ["FR"]],
  latitude: [1100, "Latitude", "LAT", ["FR"]],
  casc: [88, "China Aerospace Science and Technology Corporation", "CASC", ["CN"]],
  pld: [1051, "Payload Aerospace S.L.", "PLD Space", ["ES"]],
  roscosmos: [63, "Russian Federal Space Agency (ROSCOSMOS)", "RFSA", ["RU"]],
  esa: [27, "European Space Agency", "ESA", ["FR", "IT", "DE", "ES", "CH", "GB"]],
  gilmour: [188, "Gilmour Space Technologies", "GST", ["AU", "SG"]],
  unlisted: [4321, "Brazilian Space Agency for Rockets", "AEB", ["BR"]],
  nobody: [183, "Unknown", "UNK", []]
};
let n = 0;
const flight = (who, extra = {}) => {
  const [providerId, providerName, providerAbbrev, providerCountries] = SENT[who];
  return { id: `l${(n += 1)}`, name: "Rocket | Payload", providerId, providerName, providerAbbrev, providerCountries, agencies: [], ...extra };
};
const NASA = { id: 44, name: "National Aeronautics and Space Administration" };
const many = (who, count, extra) => Array.from({ length: count }, () => flight(who, extra));

// ---------- names ----------------------------------------------------------
check("providers go by the name people use, not the one in the paperwork", () => {
  const name = (who) => providerOf(flight(who)).name;
  assert.equal(name("ula"), "ULA");
  assert.equal(name("casc"), "CASC");
  assert.equal(name("pld"), "PLD Space");
  assert.equal(name("roscosmos"), "Roscosmos");
});

check("a provider outside the list is still named, placed and coloured", () => {
  const p = providerOf(flight("unlisted"));
  assert.equal(p.name, "AEB", "34 characters do not fit a badge");
  assert.equal(p.full, "Brazilian Space Agency for Rockets");
  assert.equal(p.country, "BR");
  assert.equal(orgName(p.key), "AEB");
  assert.match(orgColor(p.key), /^var\(--org-p-4321, #[0-9a-f]{6}\)$/);
});

check("two unlisted providers with similar names stay two providers", () => {
  const a = providerOf({ providerId: 6001, providerName: "Star Rockets" });
  const b = providerOf({ providerId: 6002, providerName: "Star Rockets Europe" });
  assert.notEqual(a.key, b.key);
});

check("nobody chosen yet is nobody, not a provider called Unknown", () => {
  assert.equal(providerOf(flight("nobody")), null);
  assert.equal(providerOf({}), null);
  assert.equal(providerOf(null), null);
});

check("sample data that has a name and no id finds the same provider", () => {
  assert.equal(providerOf({ providerName: "United Launch Alliance" }).key, "ula");
  assert.equal(providerOf({ provider: "SpaceX" }).key, "spacex");
  assert.equal(providerOf({ providerName: "Rocket Lab Ltd" }).key, "rocket-lab");
});

// ---------- colours ----------------------------------------------------------
const LISTED = "spacex ula rocket-lab arianespace blue-origin nasa avio firefly isro mhi isar casc relativity roscosmos jaxa hyimpulse pld-space kari maiaspace esa cas-space expace china-rocket russian-space-forces space-one astra stoke gilmour skyroot northrop-grumman innospace orienspace interstellar skyrora i-space rfa add deep-blue latitude virgin-galactic cnes orbex soviet us-air-force khrunichev orbital-sciences ils".split(" ");

const oklab = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ];
};
const apart = (a, b) => 100 * Math.hypot(...oklab(a).map((v, i) => v - oklab(b)[i]));

check("no two providers look alike, and the busiest are furthest apart", () => {
  const colors = LISTED.map((key) => [key, providerByKey(key).color]);
  for (const [key, hex] of colors) assert.ok(isReadableAccent(hex), `${key} is too dark to read`);
  colors.forEach(([a, colorA], i) => {
    colors.slice(i + 1).forEach(([b, colorB], j) => {
      const needed = i + 1 + j < 8 ? 9 : 5;
      assert.ok(apart(colorA, colorB) >= needed, `${a} and ${b} are ${apart(colorA, colorB).toFixed(1)} apart`);
    });
  });
});

check("worked-out colours are readable and differ from one id to the next", () => {
  const colors = Array.from({ length: 60 }, (_, i) => providerOf({ providerId: 7000 + i, providerName: `New ${i}` }).color);
  assert.equal(new Set(colors).size, 60);
  for (const hex of colors) assert.ok(isReadableAccent(hex), hex);
});

// ---------- countries ------------------------------------------------------
check("a provider belongs to one country, and ESA to Europe", () => {
  assert.equal(providerOf(flight("gilmour")).country, "AU");
  assert.equal(countryName(providerOf(flight("esa")).country), "Europe");
  assert.equal(countryName("US"), "United States");
  assert.equal(countryName(""), "");
});

const schedule = [
  ...many("spacex", 9), ...many("ula", 4), ...many("rocketLab", 3, { agencies: [NASA] }),
  ...many("ariane", 5), ...many("latitude", 1), ...many("casc", 2), ...many("esa", 1), ...many("nobody", 1)
];

check("choosing a country shows its providers' launches and nobody else's", () => {
  const france = schedule.filter((l) => matchesOrg(l, countryKey("FR")));
  assert.equal(france.length, 6);
  assert.ok(france.every((l) => ["Arianespace", "Latitude"].includes(l.providerName)), "ESA's member list leaked in");
});

check("country totals add up, and a NASA mission is not counted twice in them", () => {
  const totals = countryTotals(schedule);
  assert.deepEqual(totals.map((t) => [t.name, t.count]), [["United States", 16], ["France", 6], ["China", 2], ["Europe", 1]]);
  assert.equal(totals.reduce((sum, t) => sum + t.count, 0), schedule.length - 1, "all but the one with no provider");
  assert.equal(countCountries(totals), 3, "Europe is not a country");
});

check("a NASA mission counts under NASA and under whoever flies it", () => {
  const totals = new Map(providerTotals(schedule, orgTags).map((t) => [t.key, t.count]));
  assert.equal(totals.get("nasa"), 3);
  assert.equal(totals.get("rocket-lab"), 3);
});

// ---------- tabs and tiles ---------------------------------------------------
const world = Array.from({ length: 30 }, (_, i) =>
  Array.from({ length: 40 - i }, () => ({ id: `w${(n += 1)}`, providerId: 8000 + i, providerName: `Maker ${i}`, providerCountries: ["US"], agencies: [] }))
).flat();

check("NASA and the selected provider are always among the tabs", () => {
  const withNasa = [...world, flight("spacex", { agencies: [NASA] })];
  const totals = totalsFor(withNasa, "provider");
  const keys = featured(totals, 6, "p-8025").map((t) => t.key);
  assert.equal(keys.length, 6);
  assert.ok(keys.includes("nasa"), "NASA fell off the end");
  assert.ok(keys.includes("p-8025"), "the selected provider has no tab");
  assert.ok(keys.includes("p-8000"), "the busiest provider was dropped to make room");
});

check("a remembered provider with nothing coming up keeps its tab", () => {
  const html = buildTabsHtml(totalsFor(world, "provider"), "orbex");
  assert.match(html, /is-active"[^>]*data-org="orbex"/);
});

check("there are twelve tiles, and the last one says how many are left", () => {
  const html = buildTilesHtml({ launches: world, base: world, groupBy: "provider", active: "all" });
  assert.equal(html.match(/<button/g).length, TILE_COUNT);
  assert.match(html, /19 more/);
  assert.match(html, /data-action="providers"/);
});

check("tiles hold their place while the filters change their numbers", () => {
  const order = (base) => [...buildTilesHtml({ launches: schedule, base, groupBy: "provider", active: "all" }).matchAll(/data-org="([^"]+)"/g)].map((m) => m[1]);
  const all = order(schedule);
  assert.deepEqual(order(schedule.filter((l) => l.providerName === "Arianespace")), all);
  assert.deepEqual(order([]), all);
});

check("a country tile names its providers and its bar is made of them", () => {
  const html = buildTilesHtml({ launches: schedule, base: schedule, groupBy: "country", active: "all" });
  assert.match(html, /SpaceX, ULA \+1/);
  const us = html.slice(html.indexOf('data-org="country-us"'), html.indexOf('data-org="country-fr"'));
  for (const key of ["spacex", "ula", "rocket-lab"]) assert.ok(us.includes(`--org-${key},`), key);
});

// ---------- the full list ------------------------------------------------------
check("the full list has every provider once, under its country", () => {
  const html = buildDirectoryHtml(schedule, "ula");
  const items = [...html.matchAll(/class="directory-item"[^>]*data-org="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...items].sort(), ["arianespace", "casc", "esa", "latitude", "nasa", "rocket-lab", "spacex", "ula"]);
  assert.match(html, /data-org="country-fr"[^>]*><span>France<\/span><small>6 launches</);
  assert.match(html, /data-org="ula" aria-pressed="true"/);
  assert.match(html, /8 providers from 3 countries/);
});

check("a provider's name cannot carry markup into the page", () => {
  const nasty = [{ id: "x", providerId: 9100, providerName: '"><img src=x>', providerCountries: ["US"], agencies: [] }];
  for (const html of [buildDirectoryHtml(nasty, "all"), buildTabsHtml(totalsFor(nasty, "provider"), "all"), buildTilesHtml({ launches: nasty, base: nasty, groupBy: "provider", active: "all" })]) {
    assert.ok(!html.includes("<img"));
  }
});

check("the main search finds a provider by its usual name and by its country", () => {
  assert.ok(matchesKeyword(flight("pld"), "pld space"));
  assert.ok(matchesKeyword(flight("casc"), "china"));
  assert.ok(matchesKeyword(flight("ariane"), "france"));
  assert.ok(!matchesKeyword(flight("ariane"), "japan"));
});

const falcon = {
  name: "Falcon 9 Block 5 | Starlink Group 6-1", rocket: "Falcon 9 Block 5", location: "Cape Canaveral SFS, FL, USA",
  padName: "Space Launch Complex 40", providerId: 121, providerName: "SpaceX", agencies: [], details: "A batch of satellites for the first shell."
};

check("the main search takes words in any order, and the state by its name", () => {
  for (const query of ["spacex florida", "florida SpaceX", "starlink cape", "falcon 9", "  block   5 ", "batch of satellites", "fl, usa"]) {
    assert.ok(matchesKeyword(falcon, query), query);
  }
  assert.ok(!matchesKeyword(falcon, "spacex texas"));
  assert.ok(!matchesKeyword(falcon, "shell batch"), "words spread over a description are not a match");
});

check("a number has to start a word", () => {
  const starship = { ...falcon, name: "Starship | Demo", rocket: "Starship", padName: "Launch Complex 39A", details: "" };
  assert.ok(matchesKeyword(starship, "39a"));
  assert.ok(matchesKeyword(falcon, "falcon 9"));
  assert.ok(!matchesKeyword({ ...falcon, name: "Falcon Heavy | Demo", rocket: "Falcon Heavy", padName: "Pad B39", details: "" }, "falcon 9"));
  assert.ok(!matchesKeyword(starship, "9a"));
});

if (failures > 0) { console.error(`\n${failures} provider test(s) failed.`); process.exit(1); }
console.log("\nAll provider tests passed.");
