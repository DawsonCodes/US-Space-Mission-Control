// Tests for js/org-theme.js — organization accent defaults, persistence,
// malformed-storage handling, contrast clamping, and :root application.

import assert from "node:assert/strict";

// Shims (installed before importing the module under test).
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k)
};
const applied = new Map();
globalThis.document = {
  documentElement: { style: { setProperty: (k, v) => applied.set(k, v), removeProperty: (k) => applied.delete(k) } }
};

const theme = await import("../js/org-theme.js");
const {
  ORG_COLORS_KEY,
  CURATED_SWATCHES,
  isReadableAccent,
  loadOrgColors,
  currentOrgColor,
  defaultOrgColor,
  applyOrgColors,
  setOrgColor,
  resetOrgColor,
  resetOrgColors
} = theme;

let failures = 0;
const check = (label, fn) => {
  try { fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};

check("the namespaced storage key is correct and isolated", () => {
  assert.equal(ORG_COLORS_KEY, "us-space-mission-control-org-colors");
});

check("isReadableAccent accepts bright hexes and rejects dark/malformed", () => {
  assert.ok(isReadableAccent("#5aa0ff"));
  assert.ok(isReadableAccent("#ffcf5c"));
  assert.ok(!isReadableAccent("#000000"));
  assert.ok(!isReadableAccent("#101010"));
  assert.ok(!isReadableAccent("not-a-color"));
  assert.ok(!isReadableAccent("#fff"));
  assert.ok(!isReadableAccent(null));
});

check("curated swatches are all readable accents", () => {
  CURATED_SWATCHES.forEach((s) => assert.ok(isReadableAccent(s), `readable: ${s}`));
});

check("with nothing saved every provider has its own default", () => {
  mem.clear();
  assert.deepEqual(loadOrgColors(), {});
  assert.equal(currentOrgColor("spacex"), "#5aa0ff");
  assert.equal(currentOrgColor("isro"), defaultOrgColor("isro"));
});

check("malformed stored JSON is ignored gracefully", () => {
  for (const junk of ["{not json", "null", "[]", '"text"']) {
    mem.set(ORG_COLORS_KEY, junk);
    assert.deepEqual(loadOrgColors(), {}, junk);
  }
});

check("colours saved before every provider had one still apply", () => {
  // Exactly what v3 wrote: the same keys, lower-case hex.
  mem.set(ORG_COLORS_KEY, JSON.stringify({ "blue-origin": "#3ad6c5", nasa: "#ffa94d" }));
  assert.equal(currentOrgColor("blue-origin"), "#3ad6c5");
  assert.equal(currentOrgColor("nasa"), "#ffa94d");
});

check("stored values are sanitized: unknown keys + unreadable colors dropped", () => {
  mem.clear();
  mem.set(ORG_COLORS_KEY, JSON.stringify({
    spacex: "#74c0fc",      // valid
    "p-4321": "#ffe066",    // a provider outside the built-in list, not loaded yet
    nasa: "#000000",        // too dark -> dropped
    bogus: "#ffffff",       // not a provider -> dropped
    ula: "not-a-color"      // malformed -> dropped
  }));
  assert.deepEqual(loadOrgColors(), { spacex: "#74c0fc", "p-4321": "#ffe066" });
});

check("setOrgColor persists + accepts only readable values", () => {
  mem.clear();
  assert.equal(setOrgColor("firefly", "#FFE066"), true);
  assert.equal(loadOrgColors().firefly, "#ffe066");
  assert.equal(setOrgColor("firefly", "#000000"), false, "rejects dark");
  assert.equal(setOrgColor("not-a-provider", "#ffffff"), false, "rejects an unknown key");
});

check("a chosen colour goes on :root, and comes off again when it is reset", () => {
  applied.clear();
  mem.clear();
  setOrgColor("spacex", "#74c0fc");
  setOrgColor("isro", "#ffe066");
  assert.equal(applied.get("--org-spacex"), "#74c0fc");
  resetOrgColor("spacex");
  assert.ok(!applied.has("--org-spacex"), "the old colour would stay until a reload");
  assert.equal(applied.get("--org-isro"), "#ffe066");
  resetOrgColors();
  assert.equal(applied.size, 0);
  assert.equal(mem.has(ORG_COLORS_KEY), false);
  applyOrgColors();
  assert.equal(applied.size, 0);
});

check("choosing the default again forgets the choice", () => {
  mem.clear();
  setOrgColor("ula", "#ffe066");
  setOrgColor("ula", defaultOrgColor("ula"));
  assert.equal(mem.has(ORG_COLORS_KEY), false);
});

check("a quota failure on save is guarded (returns false, no throw)", () => {
  mem.clear();
  const original = globalThis.localStorage.setItem;
  globalThis.localStorage.setItem = () => { throw new Error("QuotaExceededError"); };
  let result;
  assert.doesNotThrow(() => { result = setOrgColor("spacex", "#74c0fc"); });
  assert.equal(result, false);
  globalThis.localStorage.setItem = original;
});

if (failures > 0) { console.error(`\n${failures} org-color test(s) failed.`); process.exit(1); }
console.log("\nAll org-color tests passed.");
