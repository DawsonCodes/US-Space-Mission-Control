// v3.7.0 presentation fixes: image variety and framing, the floating status
// toast, Random mission opening what it picked, and the duplicate Reset filters
// control being gone.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function makeEl() {
  const classes = new Set();
  return {
    dataset: {}, style: { setProperty() {}, removeProperty() {} },
    hidden: false, value: "", textContent: "", innerHTML: "", tabIndex: 0,
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), toggle() {}, contains: (c) => classes.has(c) },
    addEventListener() {}, removeEventListener() {}, setAttribute() {}, getAttribute() { return null; },
    appendChild() {}, append() {}, prepend() {}, remove() {}, insertAdjacentHTML() {},
    querySelector: () => null, querySelectorAll: () => [], closest: () => null, contains: () => false,
    focus() {}, scrollIntoView() {}, getContext: () => null, get offsetWidth() { return 0; }
  };
}
const nodes = new Map();
globalThis.document = {
  getElementById: (id) => { if (!nodes.has(id)) nodes.set(id, makeEl()); return nodes.get(id); },
  querySelector: () => null, querySelectorAll: () => [],
  createElement: () => makeEl(), createDocumentFragment: () => makeEl(),
  addEventListener() {}, get body() { return makeEl(); }
};
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window = { matchMedia: () => ({ matches: false }), requestAnimationFrame: () => 0 };

const { resolveLaunchImage, launchImageLabel } = await import("../js/images.js");
const { buildPreviousDetail, buildWeatherHtml } = await import("../js/render.js");
const { formatSpeed, formatDistance } = await import("../js/weather.js");
const { simplifyLaunch } = await import("../js/normalize.js");

const css = readFileSync("styles/components.css", "utf8");
const html = readFileSync("index.html", "utf8");
const main = readFileSync("js/main.js", "utf8");

let failures = 0;
const check = (label, fn) => {
  try { fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};

// ---------- image variety ---------------------------------------------------
// LL2's launch `image` is the rocket-configuration photo, so 100 Falcon 9
// flights all resolved to one picture. Anything mission-specific wins.
check("a mission patch is never used as the picture", () => {
  // A patch is a circular logo, not a photograph. Preferring it meant a card
  // that should show a rocket showed a Starlink roundel instead.
  const resolved = resolveLaunchImage({
    patchImage: "https://example.test/patch.png",
    image: "https://example.test/falcon9.jpg"
  });
  assert.equal(resolved.kind, "mission");
  assert.equal(resolved.src, "https://example.test/falcon9.jpg");
});

check("a patch is not even a last resort", () => {
  const resolved = resolveLaunchImage({ patchImage: "https://example.test/patch.png" });
  assert.equal(resolved.kind, "placeholder", "a logo is worse than an honest empty panel");
});

check("the order runs most specific to least, photographs only", () => {
  const all = {
    missionImage: "https://example.test/mission.jpg",
    padImage: "https://example.test/pad.jpg",
    rocketImage: "https://example.test/rocket.jpg"
  };
  assert.equal(resolveLaunchImage(all).kind, "mission");
  assert.equal(resolveLaunchImage({ ...all, missionImage: "", image: "" }).kind, "pad");
  assert.equal(
    resolveLaunchImage({ missionImage: "", padImage: "", rocketImage: all.rocketImage }).kind,
    "rocket"
  );
});

check("an unsafe image URL is skipped, not rendered", () => {
  const resolved = resolveLaunchImage({
    missionImage: "javascript:alert(1)",
    padImage: "https://example.test/ok.jpg"
  });
  assert.equal(resolved.kind, "pad", "the unsafe candidate must be stepped over");
});

check("no image at all still resolves to the neutral placeholder", () => {
  assert.equal(resolveLaunchImage({}).kind, "placeholder");
  assert.equal(resolveLaunchImage({}).src, null);
});

check("every source kind has a caption", () => {
  for (const kind of ["mission", "pad", "rocket"]) {
    assert.ok(launchImageLabel(kind).length > 3, kind);
  }
});

check("the new image fields survive normalization", () => {
  const l = simplifyLaunch({
    id: "x", name: "n", net: "2026-01-01T00:00:00Z",
    status: { id: 1, name: "Go" },
    launch_service_provider: { id: 121, name: "SpaceX" },
    mission: { name: "m", agencies: [] },
    rocket: { configuration: { full_name: "F9", families: [] } },
    pad: { name: "p", location: { name: "l" }, image_url: "https://example.test/pad.jpg" },
    mission_patches: [{ image_url: "https://example.test/patch.png" }]
  });
  assert.equal(l.patchImage, "https://example.test/patch.png");
  assert.equal(l.padImage, "https://example.test/pad.jpg");
});

check("a record with none of the new fields normalizes without throwing", () => {
  const l = simplifyLaunch({
    id: "y", name: "n", net: "2026-01-01T00:00:00Z",
    status: { id: 1, name: "Go" },
    launch_service_provider: { id: 121, name: "SpaceX" },
    mission: { name: "m", agencies: [] },
    rocket: { configuration: { full_name: "F9", families: [] } },
    pad: { name: "p", location: { name: "l" } }
  });
  assert.equal(l.patchImage, "");
  assert.equal(l.padImage, "");
});

// ---------- image framing ---------------------------------------------------
check("photos fill the frame rather than letterboxing", () => {
  // Showing the photo whole over a blurred copy of itself was worse in
  // practice: the rocket shrank to the middle third and the blurred bars either
  // side dominated the card. A taller frame is the honest fix.
  const cardImg = /\.launch-card-media img \{[^}]*\}/s.exec(css);
  assert.ok(cardImg, "card image rule present");
  assert.match(cardImg[0], /object-fit:\s*cover/, "contain letterboxes the photo");
  assert.ok(!/media-fill/.test(css), "the blurred backdrop is back");
});

check("the card frame is tall enough that cropping takes less of the vehicle", () => {
  const cardMedia = /\.launch-card-media \{[^}]*\}/s.exec(css)[0];
  const cardHeight = Number(/height:\s*(\d+)px/.exec(cardMedia)[1]);
  assert.ok(cardHeight >= 180, `card media is only ${cardHeight}px tall`);
});

check("the detail frame is the shape of the photographs it holds", () => {
  // This one was reported: fine on the cards, cut off in the details view. A
  // flat 260px height in a modal column up to 1072px wide is a 4.1:1 slot, and
  // object-fit: cover threw away well over half of a 16:9 photograph. The cards
  // look right precisely because their frame is already about 16:9.
  const rule = /\.details-media \{[^}]*\}/s.exec(css)[0];
  const ratio = /aspect-ratio:\s*(\d+)\s*\/\s*(\d+)/.exec(rule);
  assert.ok(ratio, "the detail frame is back on a flat height");
  const value = Number(ratio[1]) / Number(ratio[2]);
  assert.ok(value > 1.3 && value < 2.1, `${value.toFixed(2)}:1 is not a photograph's shape`);
  assert.ok(!/\n\s*height:\s*\d/.test(rule), "a fixed height would override the ratio");
});

check("the card frame is the same shape, which is why it always looked right", () => {
  // Keeps the two frames honest with each other: if the card ever drifts far
  // from the detail frame, one of them is cropping and the other is not.
  const cardMedia = /\.launch-card-media \{[^}]*\}/s.exec(css)[0];
  const cardHeight = Number(/height:\s*(\d+)px/.exec(cardMedia)[1]);
  // A card column sits around 330px on a three-up desktop grid.
  const approxCardRatio = 330 / cardHeight;
  assert.ok(
    approxCardRatio > 1.3 && approxCardRatio < 2.1,
    `card frame is about ${approxCardRatio.toFixed(2)}:1, no longer a photograph's shape`
  );
});

check("the detail view frames its image the same way", () => {
  const detailImg = /\.details-media img \{[^}]*\}/s.exec(css)[0];
  assert.match(detailImg, /object-fit:\s*cover/);
});

// ---------- the floating toast ---------------------------------------------
check("the toast sits still once it has arrived", () => {
  // A permanent drift loop read as jitter rather than as floating, and kept a
  // fixed-position compositor layer awake for the life of the page.
  const rule = /\n\.status \{[^}]*\}/s.exec(css)[0];
  const animation = /animation:\s*([^;]+);/.exec(rule);
  assert.ok(animation, "the toast still needs an entrance");
  assert.ok(!/infinite/.test(animation[1]), "the toast is still animating forever");
  assert.ok(!/toastFloat/.test(css), "the drift keyframes are back");
});

check("the status toast floats over the page instead of scrolling with it", () => {
  const rule = /\n\.status \{[^}]*\}/s.exec(css);
  assert.ok(rule, ".status rule present");
  assert.match(rule[0], /position:\s*fixed/, "it scrolled out of view inside the toolbar");
  assert.match(rule[0], /z-index:\s*\d+/);
  assert.match(rule[0], /bottom:/, "it needs an edge to sit against");
});

check("the toast is opaque enough to read over cards and photos", () => {
  const rule = /\n\.status \{[^}]*\}/s.exec(css)[0];
  assert.match(rule, /background-color:\s*#[0-9a-f]{6};/i, "the background is see-through again");
});

check("the toast lives outside the scrolling shell", () => {
  const statusAt = html.indexOf('id="status"');
  const shellAt = html.indexOf('<div class="shell">');
  assert.ok(statusAt > -1 && shellAt > -1);
  assert.ok(statusAt < shellAt, "the toast is still nested inside the page content");
});

check("the toast has a real close control", () => {
  const size = Number(/\.status-close \{[^}]*width:\s*(\d+)px/s.exec(css)?.[1]);
  assert.ok(size >= 28, `the close button is only ${size}px wide`);
});

// ---------- random mission --------------------------------------------------
check("Random mission opens what it picked", () => {
  // Scrolling to a highlighted card asked the reader to work out what had been
  // chosen, and on a long list the flash was often off-screen by the time the
  // smooth scroll finished.
  const fn = /function randomMission\(\)[\s\S]*?\n}/.exec(main);
  assert.ok(fn, "randomMission present");
  assert.match(fn[0], /openDetails\(pick\.id/, "the pick is never opened");
});

check("Random mission still reports an empty pool rather than doing nothing", () => {
  const fn = /function randomMission\(\)[\s\S]*?\n}/.exec(main)[0];
  assert.match(fn, /No matching missions available/);
});

// ---------- the duplicate control -------------------------------------------
check("Reset filters is not duplicated in the More menu", () => {
  const menu = /<div class="more-menu-list"[\s\S]*?<\/div>/.exec(html);
  assert.ok(menu, "More menu present");
  assert.ok(!/Reset filters/.test(menu[0]), "the toolbar already has this control");
  // The toolbar one must still exist.
  assert.match(html, /id="btnClearFilters"|Reset filters/, "the real control went missing");
});

check("nothing still reaches for the removed menu item", () => {
  assert.ok(!/btnResetMenu/.test(main), "a dead element reference was left behind");
});

// ---------- the drawer scrollbar --------------------------------------------
check("the saved drawer reserves its scrollbar gutter", () => {
  // Removing a saved mission briefly shortened the list past the overflow
  // threshold, so the scrollbar flashed in and out and the content jumped.
  const rule = /\.drawer-list \{[^}]*\}/s.exec(css)[0];
  assert.match(rule, /scrollbar-gutter:\s*stable/);
});

// ---------- units -----------------------------------------------------------
// This is a U.S. spaceflight dashboard that was showing km and km/h next to °F.
check("speed and distance read American first, then metric", () => {
  assert.equal(formatSpeed(24).text, "15 mph / 24 km/h");
  assert.equal(formatDistance(24140).text, "15 mi / 24 km");
});

check("a missing reading is null rather than a fabricated zero", () => {
  assert.equal(formatSpeed(null), null);
  assert.equal(formatSpeed(undefined), null);
  assert.equal(formatDistance(null), null);
  assert.equal(formatSpeed("not a number"), null);
});

check("the weather panel renders both units, not just metric", () => {
  const html = buildWeatherHtml({
    status: "ok",
    data: {
      temperature: 19, weatherCode: 0, precipitationProbability: 0,
      cloudCover: 0, visibility: 24140, windSpeed: 24, windGusts: 16, units: {}
    }
  });
  assert.match(html, /15 mi \/ 24 km/, "visibility is still metric-only");
  assert.match(html, /15 mph \/ 24 km\/h/, "wind is still metric-only");
  assert.match(html, /66°F \/ 19°C/, "temperature changed unexpectedly");
});

check("a missing wind reading shows a dash, not NaN", () => {
  const html = buildWeatherHtml({
    status: "ok",
    data: { temperature: 19, weatherCode: 0, visibility: null, windSpeed: null, windGusts: null, units: {} }
  });
  assert.ok(!/NaN/.test(html), "a missing value leaked as NaN");
});

// The product was renamed in v3.9.1 and the site moved with the repository.
// GitHub Pages does not forward the old address, so a link left behind is dead.
check("the page uses the current name and address", () => {
  const shipped = ["index.html", "favicon.svg", "README.md", "CONTRIBUTING.md", "ANIMATIONS.md", "js/calendar.js"];
  for (const file of shipped) {
    const text = readFileSync(file, "utf8");
    assert.ok(!/U\.S\. Space Mission Control/.test(text), `${file} still has the old name`);
    assert.ok(!/US-Space-Mission-Control/.test(text), `${file} still points to the old address`);
  }
  assert.match(html, /<title>Space Mission Control<\/title>/);
  assert.match(html, /<h1>Space Mission Control<\/h1>/);
  assert.match(html, /og:url" content="https:\/\/dawsoncodes\.github\.io\/Space-Mission-Control\/"/);
});

// These names are invisible to visitors, and changing one empties what it holds.
check("the rename did not move anyone's saved data", () => {
  const config = readFileSync("js/config.js", "utf8");
  assert.match(config, /favorites: "us-space-mission-control-favorites"/);
  assert.match(config, /prefs: "us-space-mission-control-prefs"/);
});

if (failures > 0) { console.error(`\n${failures} polish check(s) failed.`); process.exit(1); }
console.log("\nPolish checks passed.");
