// Saved missions, where the data comes from, and the one place they meet: a
// load must bring saved copies up to date and must never make things worse.

import "./dom-shim.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let failures = 0;
const check = async (label, fn) => {
  try { await fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k)
};
const { STORAGE_KEYS } = await import("../js/config.js");
const { loadLaunches } = await import("../js/api.js");
const { getLaunchCache, saveLaunchCache } = await import("../js/storage.js");
const { simplifyLaunch } = await import("../js/normalize.js");
const { mergePreviousLaunches } = await import("../js/previous-store.js");
const { focusKey, keepFocus } = await import("../js/focus.js");

const good = [{ id: "a", name: "A", net: "2035-01-01T10:00:00Z" }];
const file = (launches) => async () => ({
  ok: true, status: 200, json: async () => ({ schema: 1, generatedAt: new Date().toISOString(), launches })
});

await check("a published file with nothing in it does not wipe a good saved copy", async () => {
  saveLaunchCache({ launches: good, truncated: false, generatedAt: Date.now() });
  globalThis.fetch = file([]);
  await assert.rejects(loadLaunches({ allowApi: false }), (e) => e.noSnapshot === true);
  assert.equal(getLaunchCache()?.launches.length, 1, "the saved list was replaced with an empty one");
  assert.equal(saveLaunchCache({ launches: [] }), false);
});

await check("a slow file falls through to the next source instead of failing", async () => {
  // Our own timeout ends in the same AbortError as a cancelled request.
  globalThis.fetch = async () => { throw new DOMException("Network timeout", "AbortError"); };
  await assert.rejects(loadLaunches({ allowApi: false }), (e) => e.noSnapshot === true);
});

await check("a request the page cancelled is still reported as cancelled", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(loadLaunches({ signal: controller.signal, allowApi: false }), (e) => e.name === "AbortError");
});

await check("a failure with no published cause says so", () => {
  const launch = simplifyLaunch({ id: "f", status: { id: 4, name: "Launch Failure", description: "Either the launch vehicle did not reach orbit, or the payload(s) failed to separate." } });
  assert.equal(launch.failReason, "", "status boilerplate is being passed off as a cause");
  assert.equal(simplifyLaunch({ id: "g", failreason: "Second stage engine shut down early." }).failReason, "Second stage engine shut down early.");
});

await check("a published weather reading wins over an older stored one", () => {
  const [merged] = mergePreviousLaunches(
    [{ id: "p", net: "2026-12-01T00:00:00Z", weather: { status: "error" } }],
    [{ id: "p", net: "2026-12-01T00:00:00Z", weather: { status: "ok" } }]
  );
  assert.equal(merged.weather.status, "ok");
});

// ---------- saved missions follow the launch ---------------------------------
const main = readFileSync("js/main.js", "utf8");
const body = (name) => new RegExp(`function ${name}\\([\\s\\S]*?\\n}`).exec(main)?.[0] || "";

await check("a saved mission picks up a new date when its launch moves", () => {
  const state = { launches: [{ id: "a", net: "NEW" }], favorites: [{ id: "a", net: "OLD" }, { id: "gone", net: "KEPT" }] };
  let saves = 0;
  const sync = new Function("state", "saveFavorites", `${body("syncFavorites")}; return syncFavorites;`)(state, () => { saves += 1; });
  sync();
  assert.deepEqual(state.favorites.map((l) => l.net), ["NEW", "KEPT"], "an unlisted one keeps what it last knew");
  sync();
  assert.equal(saves, 1, "an unchanged list is written again on every load");
  assert.match(body("renderManifest"), /usingDemo\) syncFavorites\(\)/, "debug data would overwrite real saved missions");
});

await check("undo puts back exactly what was removed, and keeps what came after", () => {
  const before = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const state = { favorites: [{ id: "new" }, { id: "a" }, { id: "c" }] };
  const noop = () => {};
  const restore = new Function("state", "saveFavorites", "renderAll", "paintHeroWeather", "syncModalFavorite",
    `${body("restoreFavorites")}; return restoreFavorites;`)(state, noop, noop, noop, noop);
  restore(before);
  assert.deepEqual(state.favorites.map((l) => l.id), ["new", "a", "b", "c"]);
});

// ---------- keyboard focus ----------------------------------------------------
await check("focus returns to the same control after a re-render", () => {
  const button = (attrs) => ({ id: "", attrs, focused: 0, getAttribute(k) { return this.attrs[k] ?? null; }, focus() { this.focused += 1; } });
  const before = button({ "data-org": "nasa" });
  const after = button({ "data-org": "nasa" });
  let nodes = [before];
  const container = {
    contains: (n) => nodes.includes(n),
    querySelector: (sel) => nodes.find((n) => focusKey(n) === sel) || null
  };
  globalThis.document.activeElement = before;
  assert.equal(keepFocus(container, () => { nodes = [after]; }), true);
  assert.equal(after.focused, 1, "focus fell back to the top of the page");
  globalThis.document.activeElement = before;
  nodes = [before];
  assert.equal(keepFocus(container, () => { nodes = []; }), false, "the caller is not told the control is gone");
});

await check("an opening dialog is visible in time to take focus", () => {
  const css = readFileSync("styles/components.css", "utf8");
  const rule = /\.overlay\.is-open \{[^}]*\}/.exec(css)[0];
  assert.match(rule, /transition:[^;]*visibility 0s/, "visibility eases in, and a hidden panel cannot be focused");
});

if (failures > 0) { console.error(`\n${failures} saved/source check(s) failed.`); process.exit(1); }
console.log("\nSaved-mission and data-source checks passed.");
process.exit(0);
