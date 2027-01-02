// What a launch date actually claims.
//
// Launch Library always sends a full timestamp, but says separately how much of
// it is meant: a launch known only as "2027" arrives as 2027-12-31T00:00:00Z
// with a precision of "Year". Most of the manifest is like that. Read as a real
// moment, it gives a countdown ticking in seconds to a date nobody set, and in
// any timezone west of UTC it also lands on the wrong day.
//
// Everything that shows, filters, sorts or exports a date asks this module.
// Leaf module apart from config: no DOM, no state.

import { FLOWN_AFTER_NET_MS } from "./config.js";

const DAY_MS = 24 * 60 * 60 * 1000;

// Finest to coarsest. The position doubles as the sort tie-break, because
// "January", "Q1" and "2027" can all carry the same timestamp.
const KINDS = ["time", "day", "week", "month", "quarter", "half", "year", "fiscal", "decade"];

const TENTATIVE_STATUS_RE = /^to be (determined|confirmed)$/i;

export function netPrecisionKind(launch) {
  const precision = String(launch?.netPrecision || "").trim().toLowerCase();
  if (precision) {
    if (/decade/.test(precision)) return "decade";
    if (/fiscal/.test(precision)) return "fiscal";
    if (/half/.test(precision)) return "half";
    if (/quarter/.test(precision)) return "quarter";
    if (/year/.test(precision)) return "year";
    if (/month/.test(precision)) return "month";
    if (/week/.test(precision)) return "week";
    // Morning and Afternoon name part of a day, not a moment in it.
    if (/day|morning|afternoon/.test(precision)) return "day";
    return "time";
  }

  // No precision published: older files, saved missions and the demo data. A
  // tentative launch at exactly midnight UTC is a placeholder, and the last
  // days of a month are where Launch Library parks "sometime this month".
  if (!/T00:00:00(?:\.000)?Z$/.test(String(launch?.net || ""))) return "time";
  if (!TENTATIVE_STATUS_RE.test(String(launch?.statusName || "").trim())) return "time";
  return "month";
}

export function precisionRank(launch) {
  return KINDS.indexOf(netPrecisionKind(launch));
}

// A real moment, worth counting down to.
export function hasLaunchTime(launch) {
  return netPrecisionKind(launch) === "time";
}

// Not even a day is known.
export function isApproximateNet(launch) {
  const kind = netPrecisionKind(launch);
  return kind !== "time" && kind !== "day";
}

// The last moment the launch could still be "on time". A date with no time runs
// to the end of that day; treating it as midnight dropped a launch from the
// list on the morning it was due to fly.
export function netWindowEnd(launch) {
  const net = launch?.net;
  // Checked before parsing: new Date(null) is not invalid, it is 1970.
  if (net === null || net === undefined || net === "") return NaN;
  const ms = new Date(net).getTime();
  if (!Number.isFinite(ms)) return NaN;
  return hasLaunchTime(launch) ? ms : ms + DAY_MS;
}

// Long enough past that it can only be left over. Missing data is not evidence
// that a launch has happened, so an unreadable date never counts as flown.
export function hasFlown(launch, now = Date.now()) {
  const end = netWindowEnd(launch);
  return Number.isFinite(end) && end < now - FLOWN_AFTER_NET_MS;
}

function inUtc(ms, options) {
  return new Intl.DateTimeFormat(undefined, { ...options, timeZone: "UTC" }).format(ms);
}

// The date in the words the data supports: "January 2027", "Q1 2027", "2027".
// Always read in UTC, because that is the frame the placeholder was written in.
// Returns "" for a real time, which the caller formats in the active time mode.
export function netPeriodLabel(launch) {
  const kind = netPrecisionKind(launch);
  if (kind === "time") return "";
  const ms = new Date(launch?.net).getTime();
  if (!Number.isFinite(ms)) return "";
  const date = new Date(ms);
  const year = date.getUTCFullYear();

  switch (kind) {
    case "day":
      return inUtc(ms, { year: "numeric", month: "short", day: "numeric" });
    case "week":
      return `Week of ${inUtc(ms, { year: "numeric", month: "short", day: "numeric" })}`;
    case "month":
      return inUtc(ms, { year: "numeric", month: "long" });
    case "quarter":
      return `Q${Math.floor(date.getUTCMonth() / 3) + 1} ${year}`;
    case "half":
      return `${date.getUTCMonth() < 6 ? "First" : "Second"} half of ${year}`;
    case "fiscal":
      return `Fiscal year ${year}`;
    case "decade":
      return `Sometime in the ${Math.floor(year / 10) * 10}s`;
    default:
      return `Sometime in ${year}`;
  }
}

// Whole calendar days until a launch whose day is known but whose time is not.
// Counted between dates rather than in hours, so "tomorrow" means tomorrow.
export function daysUntilLabel(launch, now = Date.now()) {
  const ms = new Date(launch?.net).getTime();
  if (!Number.isFinite(ms)) return "";
  const target = new Date(ms);
  const today = new Date(now);
  const days = Math.round(
    (Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate()) -
      Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / DAY_MS
  );
  if (days < 0) return "Date passed";
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}
