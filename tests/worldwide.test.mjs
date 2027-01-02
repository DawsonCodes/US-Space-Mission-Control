// One feed carries every launch in the world. These pin what depends on that:
// nothing in the query narrows it to a few providers, a launch from a provider
// outside the busiest few still says who is flying it, and NASA's own rockets count as
// NASA. Provider names are the ones Launch Library really sends.

import assert from "node:assert/strict";

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.document = {
  getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
  addEventListener() {}, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } })
};
globalThis.window = { matchMedia: () => ({ matches: false }), requestAnimationFrame: () => 0 };

const { API_UPCOMING, API_PREVIOUS } = await import("../js/config.js");
const { simplifyLaunch, dedupeLaunches } = await import("../js/normalize.js");
const { isNASA, orgTags, flightType, matchesOrg, rocketName, rocketVersion } = await import("../js/organizations.js");
const { accentStripe, buildPastLaunch } = await import("../js/launch-view.js");

let failures = 0;
const check = (label, fn) => {
  try { fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};

const country = (code) => ({ id: 1, name: code, alpha_2_code: code, alpha_3_code: `${code}X` });
const launch = (lsp, { agencies = [], rocket = "Rocket", padCountry = "US", id = "x" } = {}) =>
  simplifyLaunch({
    id, name: `${rocket} | Payload`, net: "2035-06-30T00:00:00Z",
    status: { id: 3, name: "Launch Successful" },
    launch_service_provider: lsp,
    mission: { name: "Payload", agencies },
    rocket: { configuration: { full_name: rocket, families: [] } },
    pad: { name: "Pad", country: padCountry ? country(padCountry) : null, location: { name: "Somewhere" } }
  });

const MHI = { id: 98, name: "Mitsubishi Heavy Industries", abbrev: "MHI", country: [country("JP")] };
const ROSCOSMOS = { id: 63, name: "Russian Federal Space Agency (ROSCOSMOS)", abbrev: "RFSA", country: [country("RU")] };
const ROCKET_LAB = { id: 147, name: "Rocket Lab", abbrev: "RL", country: [country("US")] };
const NASA_LSP = { id: 44, name: "National Aeronautics and Space Administration", abbrev: "NASA", country: [country("US")] };
const NASA_AGENCY = { id: 44, name: "National Aeronautics and Space Administration", abbrev: "NASA" };
const NOBODY = { id: 183, name: "Unknown", abbrev: "UNK", country: [country("??")] };

// ---------- the feed -------------------------------------------------------
check("neither feed is narrowed to particular providers or agencies", () => {
  for (const url of [API_UPCOMING, API_PREVIOUS]) {
    assert.ok(!/lsp__|agency__|country/.test(url), `narrowed: ${url}`);
    assert.match(url, /include_suborbital=true/, "New Shepard and HASTE would be missing");
    assert.match(url, /mode=detailed/);
  }
});

check("a launch that slid between two pages is listed once, in date order", () => {
  const a = { id: "a", net: "2035-03-01T00:00:00Z" };
  const b = { id: "b", net: "2035-01-01T00:00:00Z" };
  assert.deepEqual(dedupeLaunches([a, b, { ...a }, null, {}]).map((l) => l.id), ["b", "a"]);
});

// ---------- who and where --------------------------------------------------
check("the provider's short name and country, and the pad's country, are kept", () => {
  const electron = launch(ROCKET_LAB, { padCountry: "NZ" });
  assert.equal(electron.providerAbbrev, "RL");
  assert.deepEqual(electron.providerCountries, ["US"]);
  assert.equal(electron.padCountry, "NZ");
});

check("missing or placeholder countries come out empty rather than as junk", () => {
  const l = launch(NOBODY, { padCountry: null });
  assert.deepEqual(l.providerCountries, []);
  assert.equal(l.padCountry, "");
});

check("a NASA payload on a foreign rocket shows both, each in its own colour", () => {
  const html = buildPastLaunch(launch(ROSCOSMOS, { agencies: [NASA_AGENCY] }));
  assert.match(html, /--org-accent:var\(--org-nasa, #[0-9a-f]{6}\)">NASA</);
  assert.match(html, /--org-accent:var\(--org-roscosmos, #[0-9a-f]{6}\)">Roscosmos</);
  const stripe = accentStripe(launch(ROSCOSMOS, { agencies: [NASA_AGENCY] }));
  assert.equal(stripe.bands, 2);
  assert.equal(stripe.primary, "nasa");
  assert.match(stripe.style, /--accent-2:var\(--org-roscosmos,/);
});

check("a launch nobody has been chosen for carries no badge", () => {
  assert.deepEqual(orgTags(launch(NOBODY)), []);
});

check("a provider name is escaped like everything else", () => {
  const html = buildPastLaunch(launch({ id: 9, name: "<img src=x>", abbrev: "X" }));
  assert.ok(!html.includes("<img src=x>"));
});

// ---------- NASA's own launches --------------------------------------------
check("NASA flying its own rocket counts as NASA without being a mission agency", () => {
  const artemis = launch(NASA_LSP, { rocket: "Space Launch System Block 1B" });
  assert.ok(isNASA(artemis));
  assert.deepEqual(orgTags(artemis), ["nasa"]);
  assert.ok(matchesOrg(artemis, "nasa"));
  assert.equal(flightType(artemis), "orbital");
});

check("orbital rockets from other countries are not left without a flight type", () => {
  for (const rocket of ["Long March 10A", "Ariane 64", "Terran R", "Hyperbola-3", "Gravity-2", "Eclipse"]) {
    assert.equal(flightType({ rocket }), "orbital", rocket);
  }
  assert.equal(flightType({ rocket: "Somebody's Rocket" }), "unknown", "an unfamiliar rocket must not be guessed");
});

check("a rocket goes by its usual name, and an unknown one by none", () => {
  const kairos = { rocket: "Kii-based Advanced & Instant ROcket System" };
  assert.equal(rocketVersion(kairos), "KAIROS");
  assert.equal(rocketName(kairos), "KAIROS");
  assert.equal(rocketVersion({ rocket: "Falcon 9 Block 5" }), "Falcon 9 Block 5");
  for (const rocket of ["Unknown Launch Vehicle", "", undefined]) assert.equal(rocketVersion({ rocket }), "");
});

check("a pad without coordinates has none, and is not put at zero", () => {
  const at = (latitude, longitude) => simplifyLaunch({ id: "x", name: "A | B", net: "2035-06-30T00:00:00Z", pad: { name: "Pad", latitude, longitude, location: {} } });
  for (const missing of [null, undefined, "", "unknown"]) assert.deepEqual([at(missing, missing).padLat, at(missing, missing).padLon], [null, null]);
  assert.deepEqual([at("28.5", "-80.5").padLat, at("28.5", "-80.5").padLon], [28.5, -80.5]);
});

if (failures > 0) { console.error(`\n${failures} worldwide check(s) failed.`); process.exit(1); }
console.log("\nWorldwide checks passed.");
