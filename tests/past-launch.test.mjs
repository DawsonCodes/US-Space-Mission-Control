// Previous-launches panel: outcome classification (success / partial failure /
// failure), the published failure cause, watch links, and the lazy feed URL.

import assert from "node:assert/strict";

// ---------- DOM shim (render.js caches element refs at import) -------------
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
const els = new Map();
globalThis.document = {
  getElementById: (id) => { if (!els.has(id)) els.set(id, makeEl()); return els.get(id); },
  querySelector: () => null, querySelectorAll: () => [],
  createElement: () => makeEl(), createDocumentFragment: () => makeEl(),
  addEventListener() {}, get body() { return makeEl(); }
};
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window = { matchMedia: () => ({ matches: false }), requestAnimationFrame: () => 0 };

const { launchOutcome, OUTCOME_LABELS, OUTCOME_MEANING, normalizeStatus } = await import("../js/organizations.js");
const { buildPastLaunch, detailDate, hasRecordedWeather } = await import("../js/launch-view.js");
const { simplifyLaunch } = await import("../js/api.js");
const { API_PREVIOUS } = await import("../js/config.js");

let failures = 0;
const check = (label, fn) => {
  try { fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};

const base = {
  id: "p1", name: "Falcon 9 | Test", net: "2026-01-01T00:00:00Z",
  providerName: "SpaceX", providerId: 121, agencies: [], rocket: "Falcon 9",
  location: "Cape Canaveral", webcast: "", official: "", failReason: ""
};

// ---------- outcome classification ----------------------------------------
check("LL2 status ids map to outcomes (3 success / 7 partial / 4 failure)", () => {
  assert.equal(launchOutcome({ statusId: 3 }), "success");
  assert.equal(launchOutcome({ statusId: 7 }), "partial");
  assert.equal(launchOutcome({ statusId: 4 }), "failure");
});

check("status names are a fallback when the id is missing", () => {
  assert.equal(launchOutcome({ statusName: "Launch Successful" }), "success");
  assert.equal(launchOutcome({ statusName: "Partial Failure" }), "partial");
  assert.equal(launchOutcome({ statusName: "Launch Failure" }), "failure");
});

check("an unknown outcome is never guessed", () => {
  assert.equal(launchOutcome({}), "unknown");
  assert.equal(launchOutcome({ statusName: "" }), "unknown");
  assert.equal(OUTCOME_LABELS.unknown, "Outcome unknown");
});

check("'Partial Failure' is not swallowed by the failure matcher", () => {
  // "Partial Failure" contains "failure" — the partial test must run first.
  assert.equal(normalizeStatus({ statusName: "Partial Failure" }).key, "partial");
  assert.equal(normalizeStatus({ statusName: "Launch Failure" }).key, "failure");
});

check("every outcome has a plain-language meaning", () => {
  for (const key of ["success", "partial", "failure", "unknown"]) {
    assert.ok(OUTCOME_MEANING[key] && OUTCOME_MEANING[key].length > 10, key);
  }
});

// ---------- the details on the History page ---------------------------------
const success = { statusId: 3, statusName: "Launch Successful" };

check("a failed launch shows the published cause", () => {
  const html = buildPastLaunch({ ...base, statusId: 4, statusName: "Launch Failure", failReason: "Second stage engine anomaly." });
  assert.match(html, />Failure</);
  assert.match(html, /What went wrong/);
  assert.match(html, /Second stage engine anomaly/);
});

check("a partial failure is labelled and explained, not called a success", () => {
  const html = buildPastLaunch({ ...base, statusId: 7, statusName: "Partial Failure", failReason: "Reached a lower orbit than planned." });
  assert.match(html, /Partial failure/);
  assert.match(html, /lower orbit than planned/);
  assert.ok(!/>Success</.test(html));
});

check("a failure with no published cause says so instead of inventing one", () => {
  const html = buildPastLaunch({ ...base, statusId: 4, statusName: "Launch Failure", failReason: "" });
  assert.match(html, /No cause has been published/);
});

check("a successful launch shows no failure block", () => {
  const html = buildPastLaunch({ ...base, ...success });
  assert.match(html, />Success</);
  assert.ok(!/What went wrong/.test(html));
});

check("a webcast becomes a watch link, and an unsafe or missing one does not", () => {
  const html = buildPastLaunch({ ...base, ...success, webcast: "https://youtu.be/abc" });
  assert.match(html, /href="https:\/\/youtu\.be\/abc" target="_blank" rel="noopener noreferrer"/);
  assert.match(html, /Watch launch/);
  for (const webcast of ["", "javascript:alert(1)"]) {
    const none = buildPastLaunch({ ...base, ...success, webcast });
    assert.ok(!/javascript:|Watch launch/.test(none));
  }
});

check("a date without a time is not given one", () => {
  const html = buildPastLaunch({ ...base, ...success, net: "1957-10-04T00:00:00Z", netPrecision: "Day" });
  assert.match(html, /<dt>Launched<\/dt>/);
  assert.ok(!/12:00|AM|PM/.test(html), "midnight was shown as the launch time");
});

check("a launch before 1970 shows the time zone by its name", () => {
  const before = process.env.TZ;
  process.env.TZ = "America/New_York";
  try {
    assert.match(detailDate("1969-07-16T13:32:00Z"), /09:32\sAM EDT$/);
    assert.match(detailDate("1957-12-06T16:44:00Z"), /11:44\sAM EST$/);
    assert.match(detailDate("1957-12-06T16:44:00Z", true), /04:44\sPM UTC$/);
    assert.match(detailDate("2027-01-07T23:59:00Z"), /06:59\sPM EST$/);
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

check("names from Launch Library are escaped", () => {
  const html = buildPastLaunch({ ...base, ...success, name: "<img src=x>", rocket: "<b>r</b>", details: "<i>d</i>", failReason: "<u>" });
  assert.ok(!/<img src=x>|<b>r|<i>d/.test(html));
});

check("the dialog is named by its heading", () => {
  assert.match(buildPastLaunch({ ...base, ...success }), /<h2 id="pastTitle"/);
});

check("recorded weather is only offered where it can exist", () => {
  const now = Date.parse("2027-01-02T00:00:00Z");
  const recent = { ...base, net: "2026-12-20T10:00:00Z", netPrecision: "Minute", padLat: 28.5, padLon: -80.5 };
  assert.equal(hasRecordedWeather(recent, now), true);
  assert.equal(hasRecordedWeather({ ...recent, net: "1969-07-16T13:32:00Z" }, now), false);
  assert.equal(hasRecordedWeather({ ...recent, netPrecision: "Day" }, now), false);
  assert.equal(hasRecordedWeather({ ...recent, padLat: null }, now), false);
  assert.ok(!/data-weather/.test(buildPastLaunch({ ...recent, ...success, net: "1969-07-16T13:32:00Z" })));
});

// ---------- feed + normalization ------------------------------------------
check("the previous feed targets the previous endpoint, newest first", () => {
  assert.match(API_PREVIOUS, /\/launches\/previous\//);
  assert.match(API_PREVIOUS, /ordering=-net/);
  assert.match(API_PREVIOUS, /mode=detailed/);
});

check("the failure cause is read from whichever shape LL2 returns", () => {
  const mk = (extra) => simplifyLaunch({
    id: "x", name: "n", net: "2026-01-01T00:00:00Z",
    status: { id: 4, name: "Launch Failure" },
    launch_service_provider: { id: 121, name: "SpaceX" },
    mission: { name: "m", agencies: [] },
    rocket: { configuration: { full_name: "F9", families: [] } },
    pad: { name: "p", location: { name: "l" } },
    ...extra
  });
  assert.equal(mk({ failreason: "A" }).failReason, "A");
  assert.equal(mk({ fail_reason: "B" }).failReason, "B");
  assert.equal(mk({ failure: { reason: "C" } }).failReason, "C");
  assert.equal(mk({}).failReason, "");
});

check("status id and abbrev survive normalization", () => {
  const l = simplifyLaunch({
    id: "x", name: "n", net: "2026-01-01T00:00:00Z",
    status: { id: 7, name: "Partial Failure", abbrev: "PF" },
    launch_service_provider: { id: 121, name: "SpaceX" },
    mission: { name: "m", agencies: [] },
    rocket: { configuration: { full_name: "F9", families: [] } },
    pad: { name: "p", location: { name: "l" } }
  });
  assert.equal(l.statusId, 7);
  assert.equal(l.statusAbbrev, "PF");
  assert.equal(launchOutcome(l), "partial");
});

if (failures > 0) { console.error(`\n${failures} past-launch test(s) failed.`); process.exit(1); }
console.log("\nAll past-launch tests passed.");
