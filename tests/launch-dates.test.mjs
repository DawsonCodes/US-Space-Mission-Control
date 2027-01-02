// What a launch date claims, and what the page is allowed to make of it.
//
// Launch Library sends a full timestamp for every launch and says separately how
// much of it is meant. "Sometime in 2027" arrives as 31 December at midnight
// UTC. Shown as a real moment that gave a countdown in seconds to a date nobody
// set, one day early in every American time zone.

import "./dom-shim.mjs";
import assert from "node:assert/strict";

const {
  daysUntilLabel, hasFlown, hasLaunchTime, isApproximateNet, netPeriodLabel, netPrecisionKind
} = await import("../js/net-precision.js");
const { formatNet } = await import("../js/utils.js");
const { matchesDateRange, compareLaunches } = await import("../js/filters.js");
const { launchClock, buildDetailsContent, buildUpNextHtml } = await import("../js/render.js");
const { getWeatherForLaunch } = await import("../js/weather.js");
const { mergeLaunch } = await import("../js/normalize.js");

let failures = 0;
const check = async (label, fn) => {
  try { await fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};

const at = (net, netPrecision, extra = {}) => ({
  id: net + netPrecision, name: "Test | Mission", net, netPrecision, agencies: [], statusName: "To Be Determined", ...extra
});
const inZone = (tz, fn) => {
  const before = process.env.TZ;
  process.env.TZ = tz;
  try { return fn(); } finally { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; }
};
const freeze = (iso, fn) => {
  const real = Date.now;
  Date.now = () => Date.parse(iso);
  try { return fn(); } finally { Date.now = real; }
};

await check("every precision Launch Library publishes is understood", () => {
  const cases = {
    Second: "time", Minute: "time", Hour: "time", Day: "day", Month: "month",
    "Quarter 1": "quarter", "Year Half 2": "half", Year: "year", "Fiscal Year": "fiscal", Decade: "decade"
  };
  for (const [precision, kind] of Object.entries(cases)) {
    assert.equal(netPrecisionKind(at("2027-06-30T00:00:00Z", precision)), kind, precision);
  }
});

await check("a date reads in the words the data supports", () => {
  const words = (net, p) => netPeriodLabel(at(net, p));
  assert.equal(words("2027-01-31T00:00:00Z", "Month"), "January 2027");
  assert.equal(words("2027-03-31T00:00:00Z", "Quarter 1"), "Q1 2027");
  assert.equal(words("2027-06-30T00:00:00Z", "Year Half 1"), "First half of 2027");
  assert.equal(words("2027-12-31T00:00:00Z", "Year"), "Sometime in 2027");
  assert.equal(words("2029-12-31T00:00:00Z", "Decade"), "Sometime in the 2020s");
  assert.equal(words("2027-01-07T23:59:00Z", "Minute"), "", "a real time is formatted elsewhere");
});

await check("a known day is the same day in every time zone", () => {
  for (const tz of ["America/Los_Angeles", "America/New_York", "UTC", "Pacific/Auckland"]) {
    const text = inZone(tz, () => formatNet(at("2027-01-29T00:00:00Z", "Day")));
    assert.match(text, /Jan 29, 2027, time TBD/, `${tz} shows ${text}`);
  }
});

await check("only a launch with a real time counts down", () => {
  const ahead = new Date(Date.now() + 5 * 86400000).toISOString();
  assert.match(launchClock(at(ahead, "Minute")).html, /data-countdown/);
  for (const p of ["Day", "Month", "Quarter 1", "Year", "Decade"]) {
    const { html } = launchClock(at("2035-12-31T00:00:00Z", p));
    assert.ok(!/data-countdown/.test(html), `${p} still ticks`);
  }
});

await check("the details view does not invent a time or a calendar entry", () => {
  const html = buildDetailsContent(at("2035-12-31T00:00:00Z", "Year"));
  assert.match(html, /Sometime in 2035/);
  assert.ok(!/Launch \(UTC\)/.test(html), "a placeholder is still read out as a UTC time");
  assert.ok(!/data-calendar-id/.test(html), "a year cannot go in a calendar");
  assert.match(buildDetailsContent(at("2035-07-05T00:00:00Z", "Day")), /data-calendar-id/, "a known day can");
});

await check("days are counted between dates, not in hours", () => {
  const launch = at("2027-01-29T00:00:00Z", "Day");
  assert.equal(inZone("America/New_York", () => daysUntilLabel(launch, Date.parse("2027-01-29T03:00:00Z"))), "Tomorrow");
  assert.equal(inZone("America/New_York", () => daysUntilLabel(launch, Date.parse("2027-01-29T18:00:00Z"))), "Today");
});

await check("a launch due today is not dropped that morning", () => {
  const launch = at("2027-01-29T00:00:00Z", "Day");
  assert.equal(hasFlown(launch, Date.parse("2027-01-29T15:00:00Z")), false, "treated as flown at 6am UTC");
  assert.equal(hasFlown(launch, Date.parse("2027-01-30T12:00:00Z")), true);
  assert.equal(hasFlown({ net: null }), false, "no date is not evidence of having flown");
});

await check("in December, a launch known only by year is not in the next 30 days", () => {
  freeze("2027-12-15T12:00:00Z", () => {
    const year = at("2027-12-31T00:00:00Z", "Year");
    assert.equal(matchesDateRange(year, "30d"), false);
    assert.equal(matchesDateRange(year, "year"), true);
    assert.equal(matchesDateRange(at("2027-12-31T00:00:00Z", "Month"), "30d"), true);
    assert.equal(matchesDateRange(at("2027-12-31T00:00:00Z", "Month"), "7d"), false);
    assert.equal(matchesDateRange(at("2027-12-31T00:00:00Z", "Decade"), "year"), false);
  });
});

await check("equal timestamps sort the best-known date first", () => {
  const net = "2027-12-31T00:00:00Z";
  const order = [at(net, "Year"), at(net, "Month"), at(net, "Quarter 4"), at(net, "Day")]
    .sort(compareLaunches).map((l) => l.netPrecision);
  assert.deepEqual(order, ["Day", "Month", "Quarter 4", "Year"]);
});

await check("no forecast is fetched for a launch with no time", async () => {
  const day = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10) + "T00:00:00Z";
  const result = await getWeatherForLaunch(at(day, "Day", { padLat: 28.5, padLon: -80.5 }));
  assert.equal(result.status, "unscheduled");
});

await check("merging the two feeds keeps the precision", () => {
  const merged = mergeLaunch(at("2027-01-31T00:00:00Z", ""), at("2027-01-31T00:00:00Z", "Month"));
  assert.equal(merged.netPrecision, "Month");
});

await check("Coming up lists each launch with when it is due", () => {
  const html = buildUpNextHtml([at("2035-12-31T00:00:00Z", "Year", { name: "<b>Evil</b>" })]);
  assert.match(html, /Sometime in 2035/);
  assert.ok(!/<b>/.test(html), "the mission name is not escaped");
  assert.equal(buildUpNextHtml([]), "", "nothing to list should render nothing");
});

await check("older records with no precision are still recognised", () => {
  assert.equal(isApproximateNet({ net: "2027-01-31T00:00:00Z", statusName: "To Be Determined" }), true);
  assert.equal(hasLaunchTime({ net: "2027-01-07T23:59:00Z", statusName: "Go for Launch" }), true);
});

if (failures > 0) { console.error(`\n${failures} launch-date check(s) failed.`); process.exit(1); }
console.log("\nLaunch-date checks passed.");
process.exit(0);
