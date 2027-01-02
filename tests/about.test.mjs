// The About this data panel: the counts, how exact the dates are, where the data
// stands and what it costs.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./dom-shim.mjs";

const { state } = await import("../js/state.js");
const { aboutStatusHtml, buildAboutContent } = await import("../js/render.js");
const { netPrecisionKind } = await import("../js/net-precision.js");

let failures = 0;
const check = (label, fn) => {
  state.launches = launches;
  state.truncated = false;
  state.apiUsage = { requests: 6, byFeed: { upcoming: 5, previous: 1, history: 0 }, retries: 0, hourlyBudget: 15 };
  try { fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};

const mk = (id, netPrecision, over = {}) => ({
  id, name: id, net: "2029-06-15T12:00:00Z", netPrecision, statusName: "To Be Determined", agencies: [],
  providerId: 121, providerName: "SpaceX", rocket: "Falcon 9 Block 5", ...over
});
// One of every precision Launch Library publishes.
const PRECISIONS = ["Second", "Minute", "Hour", "Morning", "Afternoon", "Day", "Week", "Month", "Quarter 1", "Half 1", "Year", "Fiscal Year", "Decade"];
const launches = [
  ...PRECISIONS.map((p, i) => mk(`p${i}`, p)),
  mk("e", "Day", { rocket: "Electron", providerId: 147, providerName: "Rocket Lab" }),
  mk("u", "Year", { rocket: "Unknown Rocket", providerId: 115, providerName: "Arianespace" })
];

const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

check("the counts describe everything loaded, not the filtered view", () => {
  state.filteredLaunches = launches.slice(0, 1);
  const html = text(buildAboutContent({}));
  assert.match(html, /15 Upcoming launches/);
  assert.match(html, /3 Providers/);
  assert.match(html, /2 Countries/);
  assert.match(html, /2 Rockets/, "an unnamed rocket is not a third one");
});

check("every launch lands in exactly one date group", () => {
  const html = buildAboutContent({});
  const counts = [...html.matchAll(/date-swatch[^>]*><\/span>\s*<strong>(\d+)</g)].map((m) => Number(m[1]));
  assert.equal(counts.length, 5);
  assert.equal(counts.reduce((a, b) => a + b, 0), launches.length);
  assert.equal(counts[0], launches.filter((l) => netPrecisionKind(l) === "time").length);
  assert.match(text(html), /3 of 15 launches have an exact time/);
});

check("the bar is drawn to the counts, and leaves out empty groups", () => {
  state.launches = [mk("a", "Minute"), mk("b", "Year"), mk("c", "Year")];
  const html = buildAboutContent({});
  assert.deepEqual([...html.matchAll(/class="step-(\d)" style="flex-grow: (\d+)"/g)].map((m) => `${m[1]}:${m[2]}`), ["1:1", "5:2"]);
  assert.match(text(html), /1 of 3 launches has an exact time/);
});

check("nothing loaded is not drawn as an empty chart", () => {
  state.launches = [];
  const html = buildAboutContent({});
  assert.ok(!html.includes("date-scale"));
  assert.match(text(html), /0 Upcoming launches/);
});

check("a list that stopped short says so", () => {
  assert.ok(!/Later ones are missing/.test(buildAboutContent({})));
  state.truncated = true;
  assert.match(text(buildAboutContent({})), /Only the next 15 launches loaded\. Later ones are missing\./);
});

check("request use is stated in words, with the bar only repeating it", () => {
  const html = buildAboutContent({});
  assert.match(text(html), /6 of 15 allowed an hour/);
  assert.match(text(html), /Used by the last update: 5 upcoming, 1 completed\. Your browser has sent none\./);
  assert.match(html, /class="budget-track" aria-hidden="true"/);
  assert.match(html, /class="budget">/, "a normal run must not look like a warning");
  state.apiUsage = { ...state.apiUsage, requests: 16, retries: 2 };
  assert.match(buildAboutContent({}), /class="budget is-over"/);
  assert.match(text(buildAboutContent({})), /with 2 retries/);
  state.apiUsage = null;
  assert.match(text(buildAboutContent({})), /Your browser has sent none/);
});

check("the status strip shows what it is given, escaped", () => {
  const html = aboutStatusHtml({ tone: "ok", facts: [["Last change", "5 minutes ago"], ["Loaded from", "<b>x</b>"]] });
  assert.match(html, /<dt>Last change<\/dt><dd>5 minutes ago<\/dd>/);
  assert.ok(!html.includes("<b>"));
});

check("when the data changed is in the panel, and keeps up while it is open", () => {
  const main = readFileSync("js/main.js", "utf8");
  const facts = /function aboutStatus\([\s\S]*?\n\}/.exec(main)[0];
  for (const label of ["Last change", "Updated", "Loaded from"]) assert.ok(facts.includes(`"${label}"`), label);
  assert.match(main, /setInterval\(syncAboutStatus, /);
  assert.match(/function syncAboutStatus\(\)[\s\S]*?\n\}/.exec(main)[0], /is-open/, "it would rewrite a closed panel every 30 seconds");
});

check("the page no longer repeats it, and promises no exact time for the next update", () => {
  const html = readFileSync("index.html", "utf8");
  assert.ok(!/id="(dataSource|lastUpdated|refreshWindow)"/.test(html));
  for (const file of ["index.html", "js/main.js", "js/render.js", "README.md"]) {
    assert.ok(!/Next check in|twice an hour|every 30 minutes\b[^.]*new/i.test(readFileSync(file, "utf8")), file);
  }
});

check("source links open safely in a new tab", () => {
  const links = [...buildAboutContent({}).matchAll(/<a ([^>]+)>/g)].map((m) => m[1]);
  assert.equal(links.length, 3);
  for (const link of links) assert.match(link, /href="https:\/\/[^"]+" target="_blank" rel="noopener noreferrer"/);
});

if (failures > 0) { console.error(`\n${failures} about-panel check(s) failed.`); process.exit(1); }
console.log("\nAbout-panel checks passed.");
