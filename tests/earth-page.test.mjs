// The Earth page: where rockets are drawn and when, what the panels say, the place
// names, the assets, and the page itself.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

globalThis.window = { matchMedia: () => ({ matches: false }) };

const { flightAt, flightLine, flightPlan, flightStage, FLIGHT_SECONDS, launchHeading, ORBIT_AT, orbitTilt } = await import("../js/launch-path.js");
const { canDraw, isFlyingNow, launchNow, launchSites, launchState, nextLaunches, recentLaunches, siteName, WATCH_MS } = await import("../js/launch-watch.js");
const { groupRows, launchCard, launchPlaceholders, launchRows, launchWhen, miles, missionClock, mph, satelliteCard, searchRows, shortTime } = await import("../js/earth-panels.js");
const { SATELLITE_GROUPS } = await import("../js/satellite-data.js");
const { coordinates, placeName, seaName, unpackCountries } = await import("../js/places.js");
const { placeOf } = await import("../js/globe-camera.js");
const { unpackBorders } = await import("../js/globe.js");
const { clearSky, coldness, SKY_HEIGHT, SKY_WIDTH } = await import("../js/clouds.js");
const { globeLinkHtml } = await import("../js/launch-view.js");
const { changeCard, glideHeight, rollText, stepIn, swapText, trade } = await import("../js/earth-motion.js");
const html = readFileSync("earth.html", "utf8");
const css = readFileSync("styles/earth.css", "utf8");
const page = readFileSync("js/earth-page.js", "utf8");
const json = (path) => JSON.parse(readFileSync(path, "utf8"));

let failures = 0;
const check = (label, fn) => {
  try { fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};

const NOW = Date.UTC(2027, 0, 2, 12);
const MINUTE = 60000;
const launch = (over = {}) => ({
  id: "c277ebf9-3ce3-49d6-b212-2f350a2b89ee", name: "Falcon 9 Block 5 | Mission", missionName: "Mission", program: "",
  net: new Date(NOW + 3600000).toISOString(), netPrecision: "Minute", statusId: 1, providerId: 121, providerName: "SpaceX",
  rocket: "Falcon 9 Block 5", orbitAbbrev: "LEO", orbitName: "Low Earth Orbit", padName: "Space Launch Complex 40",
  location: "Cape Canaveral SFS, FL, USA", padLat: 28.56, padLon: -80.58, ...over
});
const VANDENBERG = { location: "Vandenberg SFB, CA, USA", padLat: 34.63, padLon: -120.61 };
const KOUROU = { location: "Guiana Space Centre, French Guiana", padLat: 5.24, padLon: -52.77 };
const between = (value, low, high, what) => assert.ok(value >= low && value <= high, `${what} is ${value}, expected ${low} to ${high}`);

// ---- Paths ----------------------------------------------------------------------

check("rockets leave in the direction their site and orbit ask for", () => {
  between(launchHeading(launch({ name: "Falcon 9 | Crew-14", missionName: "Crew-14" })), 42, 48, "the space station from Florida");
  between(launchHeading(launch({ orbitAbbrev: "GTO" })), 85, 95, "a high orbit from Florida");
  between(launchHeading(launch({ ...VANDENBERG, orbitAbbrev: "SSO" })), 180, 200, "over the poles from California");
  between(launchHeading(launch({ ...VANDENBERG })), 140, 180, "any orbit from California");
  between(launchHeading(launch({ ...KOUROU, orbitAbbrev: "SSO" })), 340, 360, "over the poles from Kourou");
  between(launchHeading(launch({ location: "Satish Dhawan Space Centre, India", padLat: 13.7, padLon: 80.2, orbitAbbrev: "SSO" })), 180, 200, "over the poles from India");
  between(launchHeading(launch({ location: "Palmachim Airbase, State of Israel", padLat: 31.9, padLon: 34.7 })), 270, 300, "west over the sea from Israel");
  assert.equal(orbitTilt(launch({ missionName: "Starlink Group 17-3" })), 97.6);
});

check("no published launch heads inland from Florida or California", () => {
  for (const l of json("data/launches.json").launches) {
    if (!Number.isFinite(l.padLat)) continue;
    const heading = launchHeading(l);
    assert.ok(Number.isFinite(heading), l.name);
    if (/Canaveral|Kennedy/.test(l.location)) between(heading, 30, 200, l.name);
    if (/Vandenberg/.test(l.location)) between(heading, 90, 220, l.name);
  }
});

check("a flight climbs from the pad to orbit without a jump", () => {
  const plan = flightPlan(launch());
  const start = placeOf(flightAt(plan, 0).point);
  between(start.lat, 28.55, 28.57, "latitude at liftoff");
  between(start.lon, -80.59, -80.57, "longitude at liftoff");
  assert.ok(flightAt(plan, 0).speed < 0.06, "it leaves the pad at speed");
  let last = flightAt(plan, 0);
  for (let t = 1; t <= ORBIT_AT + 60; t += 1) {
    const at = flightAt(plan, t);
    assert.ok(at.height >= last.height - 0.01, `height falls at ${t}`);
    assert.ok(at.along >= last.along, `it goes backwards at ${t}`);
    assert.ok(Math.abs(at.speed - last.speed) < 0.35, `speed jumps at ${t}`);
    last = at;
  }
  between(last.speed, 7.3, 7.4, "speed over the ground in orbit");
  between(last.height, 199, 201, "height in orbit");
  assert.ok(placeOf(flightAt(plan, 400).point).lat > 30, "a launch to 45 degrees goes north-east");
});

check("a suborbital flight comes back down", () => {
  const plan = flightPlan(launch({ orbitAbbrev: "Sub", rocket: "New Shepard" }));
  assert.ok(plan.seconds < 700);
  assert.ok(flightAt(plan, 310).height > 90);
  assert.ok(flightAt(plan, plan.seconds).height < 0.01);
  assert.equal(flightStage(plan, 200), "At the edge of space");
  assert.equal(flightStage(flightPlan(launch()), 600), "In orbit");
});

check("lines are made the way the globe reads them", () => {
  const line = flightLine(flightPlan(launch()), 0, 120, () => 0.5);
  assert.equal(line.length % 4, 0);
  assert.ok(line[3] < 0, "a line has to start with a strength below zero");
  for (let i = 7; i < line.length; i += 4) assert.ok(line[i] > 0);
  const borders = unpackBorders({ unit: 10, lines: [2, 100, 200, 10, 0, 2, -50, 0, 5, 5] });
  assert.equal(borders.length, 16);
  assert.deepEqual([3, 7, 11, 15].map((i) => Math.sign(borders[i])), [-1, 1, -1, 1]);
  const at = placeOf([borders[4], borders[5], borders[6]]);
  between(at.lon, 10.999, 11.001, "the second point's longitude");
});

// ---- What may be shown -------------------------------------------------------------

check("a rocket is only drawn live once it has been confirmed", () => {
  const up = launch({ net: new Date(NOW - 2 * MINUTE).toISOString() });
  assert.equal(canDraw(up, NOW, NOW), false, "drawn without word of liftoff");
  for (const statusId of [3, 6, 7]) assert.equal(canDraw({ ...up, statusId }, NOW, NOW), true);
  assert.equal(canDraw({ ...up, statusId: 4 }, NOW, NOW), false, "a failed launch is drawn reaching orbit");
  assert.equal(isFlyingNow({ ...up, statusId: 6 }, NOW), true);
  assert.equal(launchState(up, NOW), "Waiting for word of liftoff");
});

check("a launch ahead can be previewed and one in the past replayed", () => {
  const ahead = launch();
  assert.equal(canDraw(ahead, Date.parse(ahead.net) + MINUTE, NOW), true);
  assert.equal(canDraw(ahead, Date.parse(ahead.net) - MINUTE, NOW), false);
  assert.equal(canDraw(ahead, Date.parse(ahead.net) + (FLIGHT_SECONDS + 1) * 1000, NOW), false);
  assert.equal(canDraw({ ...ahead, netPrecision: "Month" }, Date.parse(ahead.net) + MINUTE, NOW), false, "a date nobody set");
});

check("the lists hold what they say", () => {
  const soon = launch({ id: "a", net: new Date(NOW + 5 * MINUTE).toISOString() });
  const later = launch({ id: "b", net: new Date(NOW + 9 * 86400000).toISOString() });
  const vague = launch({ id: "c", netPrecision: "Quarter 1" });
  const gone = launch({ id: "d", statusId: 3, net: new Date(NOW - 3 * 3600000).toISOString() });
  const flying = launch({ id: "e", statusId: 6, net: new Date(NOW - 5 * MINUTE).toISOString() });
  assert.deepEqual(nextLaunches([later, vague, gone, soon, flying], NOW).map((l) => l.id), ["e", "a", "b"]);
  assert.deepEqual(recentLaunches([gone, soon], NOW).map((l) => l.id), ["d"]);
  assert.equal(launchNow([later, soon], NOW).id, "a");
  assert.equal(launchNow([later], NOW), null);
});

check("pads at one place make one mark", () => {
  const sites = launchSites([launch({ id: "a" }), launch({ id: "b", padLat: 28.61, padLon: -80.6 }), launch({ id: "c", ...VANDENBERG }), launch({ id: "d", location: "Air launch to orbit", padLat: 10, padLon: 10 })], NOW);
  assert.equal(sites.length, 2);
  assert.equal(siteName("Cape Canaveral SFS, FL, USA"), "Cape Canaveral");
  const real = launchSites(json("data/launches.json").launches, Date.now());
  for (const site of real) assert.ok(site.name && Number.isFinite(site.lat), site.key);
});

// ---- Words -----------------------------------------------------------------------

check("numbers are in the units the site uses", () => {
  assert.equal(miles(420), "261 mi");
  assert.equal(miles(35786), "22,240 mi");
  assert.equal(miles(3), "1.9 mi");
  assert.equal(mph(7.66), "17,100 mph");
  assert.equal(shortTime(5 * 86400000 + 3600000 * 18), "5d 18h");
  assert.equal(shortTime(725000), "12m 05s");
  assert.equal(missionClock(151000), "T+02:31");
  assert.equal(missionClock(-9000), "T−00:09");
  assert.equal(missionClock(3751000), "T+1:02:31");
  assert.equal(coordinates(-12.34, 45.67), "12.3° S, 45.7° E");
});

check("text from the feeds cannot become markup", () => {
  const nasty = '<img src=x onerror="alert(1)">';
  const bad = launch({ id: nasty, name: nasty, missionName: nasty, rocket: nasty, location: nasty, orbitName: nasty, orbitAbbrev: "XX", providerId: 0, providerName: nasty });
  const s = { id: 9, name: nasty, group: "other", owner: nasty, launched: null, docked: [nasty], epoch: NOW, inclination: 50, node: 1, perigee: 1, anomaly: 1, eccentricity: 0.001, motion: 15, drag: 0 };
  for (const text of [launchCard(bad, NOW, { link: nasty, more: 2 }), launchRows([bad], "next", NOW), launchRows([bad], "recent", NOW), satelliteCard(s), searchRows([s]), globeLinkHtml(bad, nasty)]) {
    assert.ok(!text.includes("<img"), text.slice(0, 300));
  }
});

check("a launch offers what can be done with it", () => {
  assert.match(launchCard(launch(), NOW), /Preview the launch/);
  assert.match(launchCard(launch({ statusId: 3, net: "2026-12-01T00:00:00Z" }), NOW), /Replay the launch/);
  const up = launch({ net: new Date(NOW - MINUTE).toISOString() });
  assert.doesNotMatch(launchCard(up, NOW), /data-play/);
  assert.match(launchCard({ ...up, statusId: 6 }, NOW), /Follow the rocket/);
  assert.doesNotMatch(launchCard(launch({ netPrecision: "Year" }), NOW), /data-play/);
  assert.equal(launchWhen({ ...up, statusId: 6 }, NOW), "Live");
  assert.match(launchCard(launch({ statusId: 3, net: "1969-07-16T13:32:00Z" }), NOW), /1969/);
});

check("launch details link to the globe", () => {
  assert.match(globeLinkHtml(launch()), /href="earth\.html\?launch=c277ebf9/);
  assert.match(globeLinkHtml(launch(), "1969"), /&amp;year=1969/);
  assert.equal(globeLinkHtml(launch({ padLat: null })), "");
});

check("a launch that has just left is looked up where it still is", () => {
  assert.match(page, /const detailsLink = \(launch\) =>\s*launches\.includes\(launch\) \? `\.\/\?mission=/);
});

check("what folds open on a page looks and moves the same on all of them", () => {
  const parts = { earth: "earth-page", stats: "stats-page" };
  for (const [name, script] of Object.entries(parts)) {
    assert.match(readFileSync(`${name}.html`, "utf8"), /<details class="[^"]*\bfold\b/, name);
    assert.match(readFileSync(`js/${script}.js`, "utf8"), /slideDetails\(/, name);
  }
  assert.match(readFileSync("styles/components.css", "utf8"), /\.fold > summary::after/);
});

check("the group list says what is hidden", () => {
  const rows = groupRows({ starlink: 11134, science: 3 }, new Set(["science"]));
  assert.match(rows, /data-group="starlink" aria-pressed="true"[\s\S]*11,134/);
  assert.match(rows, /data-group="science" aria-pressed="false"/);
  assert.doesNotMatch(rows, /data-group="comms"/);
});

// ---- Places and pictures -----------------------------------------------------------

check("countries and seas have their names", () => {
  const map = unpackCountries(json("assets/earth/countries.json"));
  const cases = [[40, -100, "the United States"], [-15, -50, "Brazil"], [48, 68, "Kazakhstan"], [66, -178, "Russia"], [67, 100, "Russia"], [67, -150, "the United States"], [67, -40, "Greenland"], [-85, 20, "Antarctica"], [30, -50, "the Atlantic Ocean"], [0, -150, "the Pacific Ocean"], [-20, 80, "the Indian Ocean"], [85, 10, "the Arctic Ocean"], [36, 18, "the Mediterranean Sea"]];
  for (const [lat, lon, name] of cases) assert.equal(placeName(map, lat, lon), name);
  assert.equal(seaName(-65, 0), "the Southern Ocean");
  for (const lat of [-90, -45, 0, 45, 90]) for (let lon = -180; lon <= 180; lon += 30) assert.ok(placeName(map, lat, lon));
  for (const name of map.names.slice(1)) assert.doesNotMatch(name, /\b(Is|Rep|Ter|Fr|Eq|Dem)\./, name);
});

check("cold ground is not taken for cloud", () => {
  // The north is as bright as the clouds over the warm sea in the south.
  const map = new Uint8Array(SKY_WIDTH * SKY_HEIGHT).map((_, i) => (i < (SKY_WIDTH * SKY_HEIGHT) / 2 ? 236 : 40));
  const cloud = (SKY_HEIGHT - 12) * SKY_WIDTH + 60;
  map[cloud] = 245;
  const level = clearSky(map);
  assert.equal(level.length, map.length);
  const over = (i) => coldness(map[i]) - (level[i] / 255) * 4;
  between(over(10 * SKY_WIDTH + 30), -0.1, 0.1, "frozen ground above its own level");
  assert.ok(over(cloud) > 2, "the cloud is lost");
  for (let x = 1; x < SKY_WIDTH; x += 1) assert.ok(Math.abs(level[x] - level[x - 1]) < 8, "a step shows");
  assert.match(readFileSync("js/globe.js", "utf8"), /cold = -log\(1\.02 - /);
});

check("every map the globe asks for is there, and the first ones are small", () => {
  for (const width of [2048, 4096, 8192]) for (const kind of ["day", "lights"]) assert.ok(existsSync(`assets/earth/${kind}-${width}.webp`), `${kind} ${width}`);
  const first = ["day-2048.webp", "lights-2048.webp"].reduce((sum, file) => sum + readFileSync(`assets/earth/${file}`).length, 0);
  assert.ok(first < 300000, `${first} bytes before anything is drawn`);
  assert.equal(json("assets/earth/stars.json").stars.length, json("assets/earth/stars.json").count * 4);
  const credits = readFileSync("assets/images/ATTRIBUTION.md", "utf8");
  for (const source of ["Blue Marble", "Black Marble", "Natural Earth", "CelesTrak", "EUMETSAT"]) assert.ok(credits.includes(source), `${source} is not credited`);
});

// ---- The page ----------------------------------------------------------------------

check("everything the script looks up is on the page", () => {
  for (const [, id] of page.matchAll(/\$\("([A-Za-z]+)"\)/g)) assert.ok(html.includes(`id="${id}"`), id);
  for (const [, id] of html.matchAll(/aria-(?:labelledby|controls)="([A-Za-z]+)"/g)) assert.ok(html.includes(`id="${id}"`), id);
});

check("the globe can be used from the keyboard and says how", () => {
  assert.match(html, /<canvas id="globe" tabindex="0" role="application" aria-label="[^"]*arrow keys/i);
  const controls = readFileSync("js/globe-controls.js", "utf8");
  for (const key of ["ArrowLeft", "ArrowUp", "Home"]) assert.ok(controls.includes(key), key);
});

check("nothing moves by itself when motion is turned down", () => {
  assert.match(page, /let drifting = !still;/);
  assert.match(page, /if \(still\) \{\s*cam = camera\(to\);/);
  assert.match(readFileSync("styles/earth.css", "utf8"), /prefers-reduced-motion: reduce[\s\S]*animation: none/);
});

check("with motion turned down every change is still made, and made at once", () => {
  const had = globalThis.window;
  globalThis.window = { matchMedia: () => ({ matches: true }) };
  try {
    const plain = (text = "") => ({ textContent: text, animate() { assert.fail("something moved"); }, getClientRects: () => [1], getBoundingClientRect: () => ({ height: 10, width: 10 }) });
    let made = 0;
    const change = () => { made += 1; return made; };
    assert.equal(glideHeight(plain(), change), 1);
    assert.equal(trade({ ...plain(), parentElement: plain() }, change, { direction: 1 }), 2);
    assert.equal(changeCard(plain(), plain(), change), 3);
    stepIn([plain(), plain()]);
    const clock = plain("12:15:04 PM");
    rollText(clock, "12:15:05 PM");
    assert.equal(clock.textContent, "12:15:05 PM");
    swapText(clock, "Live");
    assert.equal(clock.textContent, "Live");
  } finally {
    globalThis.window = had;
  }
});

check("only the digits that changed roll, and the time is right while they do", () => {
  const had = globalThis.document;
  globalThis.document = { createElement: () => ({ dataset: {}, className: "", textContent: "" }) };
  try {
    const parts = [];
    const clock = {
      text: "Jan 2, 12:09:59 PM", animate() {},
      get textContent() { return this.text; },
      set textContent(value) { this.text = value; parts.length = 0; },
      replaceChildren(...list) { parts.splice(0, parts.length, ...list); this.text = list.map((p) => p.textContent ?? p).join(""); }
    };
    rollText(clock, "Jan 2, 12:10:00 PM");
    assert.equal(clock.textContent, "Jan 2, 12:10:00 PM");
    assert.deepEqual(parts.filter((p) => p.dataset).map((p) => p.dataset.was + p.textContent), ["01", "90", "50", "90"]);
    rollText(clock, "Jan 2, 12:10:01 PM", false);
    assert.equal(parts.length, 0, "a clock that runs fast rolls");
    rollText(clock, "Live");
    assert.equal(clock.textContent, "Live");
    assert.equal(parts.length, 0, "different words roll");
  } finally {
    globalThis.document = had;
  }
});

check("nothing on the page claims to be empty while it is still loading", () => {
  const rows = groupRows({}, new Set(), { loading: true });
  assert.equal(rows.match(/is-loading/g).length, SATELLITE_GROUPS.length);
  assert.equal(groupRows({}, new Set()), "");
  assert.match(launchPlaceholders(), /Loading/);
  assert.doesNotMatch(launchPlaceholders(), /No launch/);
  assert.match(searchRows([], { loading: true }), /still loading/);
  assert.match(page, /arrived\[launchKind\] === true\s*\? launchRows/);
});

check("zoomed far out the names leave, except the one that was picked", () => {
  assert.match(css, /\.globe-marks\.is-far > :not\(\.is-picked\) \{\s*opacity: 0;\s*visibility: hidden;/);
  assert.match(page, /toggle\("is-far", cam\.range > \d+\)/);
});

check("every movement of its own is turned off with the rest", () => {
  const quiet = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
  for (const part of ["is-next::before", "is-new i", "is-picked::before", "live i::after", "roll-digit", "earth-time", "earth-tabs"]) assert.ok(quiet.includes(part), part);
});

check("live paths are called estimates wherever they are shown", () => {
  assert.match(page, /"Live\. The path and numbers are estimates\."/);
  assert.match(html, /Rocket paths are estimates/);
});

check("the page stays inside what Launch Library allows one visitor", () => {
  assert.ok(3600000 / WATCH_MS <= 12, "more than 12 requests an hour");
});

if (failures > 0) { console.error(`\n${failures} Earth page check(s) failed.`); process.exit(1); }
console.log("\nEarth page checks passed.");
