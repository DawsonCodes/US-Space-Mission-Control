// What happens before the data is in, or when a request is lost: nothing on the page
// jumps, nothing reads as a real zero, and the weather is asked for again.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./dom-shim.mjs";

const { getWeatherForLaunch } = await import("../js/weather.js");
const { buildWeatherHtml, padMapSectionHtml } = await import("../js/launch-view.js");
const css = readFileSync("styles/components.css", "utf8");
const history = readFileSync("styles/history.css", "utf8");
const html = readFileSync("index.html", "utf8");
const render = readFileSync("js/render.js", "utf8");

let failures = 0;
const check = async (label, fn) => {
  try { await fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};

// ---------- room is held while loading --------------------------------------
await check("the hero holds its room from the first paint", () => {
  assert.match(html, /id="nextLaunchCard"[\s\S]{0,120}?placeholder-card spotlight-skeleton/, "the page starts with a shorter box than the script draws");
  assert.match(render, /placeholder-card spotlight-skeleton/);
  assert.equal(css.match(/\.next-launch-card:has\(\.spotlight-skeleton\) \{ min-height: \d+px; \}/g)?.length, 3, "one height for each layout");
  assert.match(css, /\.org-row:has\(\.org-tab\.is-active:only-child\) \{[^}]*min-height/);
});

await check("the totals do not read zero before the launches are in", () => {
  assert.match(css, /\.overview:has\(\.is-skeleton\) \.overview-stat strong \{[^}]*color: transparent/);
});

await check("History and Stats hold room for their figures", () => {
  assert.match(history, /\.history-head \.overview-stats \{\s*min-height: 122px/);
  assert.match(history, /@media \(min-width: 600px\) \{\s*\.history-head \.overview-stats \{[^}]*repeat\(4[^}]*min-height: 62px/);
});

// ---------- the weather request ---------------------------------------------
let pad = 10;
const launch = () => ({ id: "a", net: new Date(Date.now() + 86400000).toISOString(), netPrecision: "Minute", padLat: (pad += 1), padLon: 20 });
const hour = Math.round(Date.now() / 1000) + 86400;
const good = { ok: true, status: 200, json: async () => ({ hourly: { time: [hour], temperature_2m: [18], weather_code: [0] } }) };
const ask = async (answers, options) => {
  let asked = 0;
  globalThis.fetch = async () => {
    const answer = answers[asked++];
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const result = await getWeatherForLaunch(launch(), options).catch((error) => error);
  return { asked, result };
};

const lost = new TypeError("Failed to fetch");
const [dropped, failing, refused, twice, fine] = [
  await ask([lost, good]),
  await ask([{ ok: false, status: 503 }, good]),
  await ask([{ ok: false, status: 400 }, good]),
  await ask([lost, lost, good]),
  await ask([good])
];

await check("a lost request is made again", () => {
  assert.deepEqual([dropped.asked, dropped.result.status], [2, "ok"]);
  assert.deepEqual([failing.asked, failing.result.status], [2, "ok"]);
});

await check("once only, and not when the request itself was refused", () => {
  assert.deepEqual([twice.asked, twice.result.status], [2, "error"]);
  assert.deepEqual([refused.asked, refused.result.status], [1, "error"]);
  assert.equal(fine.asked, 1);
});

await check("closing the launch stops the request", async () => {
  const controller = new AbortController();
  controller.abort();
  const stopped = await ask([new DOMException("Aborted", "AbortError"), good], { signal: controller.signal });
  assert.equal(stopped.asked, 1);
  assert.equal(stopped.result.name, "AbortError");
});

await check("the last hour of a forecast is not shown for a launch hours after it", async () => {
  const ending = (hours) => ({ ok: true, status: 200, json: async () => ({ hourly: { time: [hour - hours * 3600], temperature_2m: [18], weather_code: [0] } }) });
  assert.equal((await ask([ending(0.5)])).result.status, "ok");
  assert.equal((await ask([ending(6)])).result.status, "beyond-horizon");
});

// ---------- reading the page aloud --------------------------------------------
await check("headings go down one level at a time", () => {
  const map = padMapSectionHtml({ padLat: 28.5, padLon: -80.5, padName: "Pad 40" });
  for (const part of [buildWeatherHtml({ status: "error" }), buildWeatherHtml(null, { recorded: true }), map]) {
    assert.match(part, /<h3/);
    assert.ok(!/<h4/.test(part));
  }
});

await check("a control is called what it says", () => {
  const map = padMapSectionHtml({ padLat: 28.5, padLon: -80.5, padName: "Pad 40" });
  const [, name, text] = /class="card-link"[^>]*aria-label="([^"]*)">([^<]*)</.exec(map);
  assert.ok(name.startsWith(text), `"${text}" is announced as "${name}"`);
  assert.ok(!/btnSaved\.setAttribute\("aria-label"/.test(render));
});

if (failures > 0) { console.error(`\n${failures} loading check(s) failed.`); process.exit(1); }
console.log("\nLoading checks passed.");
