// Which launches the Earth page shows, and what is known about one that should be
// flying right now.

import { LL2_BASE } from "./config.js";
import { hasLaunchTime, netPrecisionKind } from "./net-precision.js";
import { FLIGHT_SECONDS } from "./launch-path.js";

const MINUTE = 60000;
const DAY = 86400000;

// Launch Library's numbers for how a launch stands.
const LIFTED_OFF = new Set([3, 4, 6, 7]);
const FLYING = new Set([3, 6, 7]);

const onMap = (launch) => Number.isFinite(launch.padLat) && Number.isFinite(launch.padLon) && (launch.padLat !== 0 || launch.padLon !== 0);

// The next launches with at least a day, soonest first.
export const nextLaunches = (launches, now, limit = 12) =>
  launches
    .filter((l) => onMap(l) && Date.parse(l.net) > now - 50 * MINUTE)
    .filter((l) => !LIFTED_OFF.has(l.statusId) || isFlyingNow(l, now))
    .filter((l) => ["time", "day"].includes(netPrecisionKind(l)))
    .sort((a, b) => Date.parse(a.net) - Date.parse(b.net))
    .slice(0, limit);

export const recentLaunches = (launches, now, limit = 12) =>
  launches
    .filter((l) => onMap(l) && hasLaunchTime(l) && Date.parse(l.net) <= now)
    .sort((a, b) => Date.parse(b.net) - Date.parse(a.net))
    .slice(0, limit);

// Every place with something to launch, with its launches in order.
export function launchSites(launches, now) {
  const sites = new Map();
  for (const launch of launches) {
    if (!onMap(launch) || Date.parse(launch.net) < now - 50 * MINUTE || LIFTED_OFF.has(launch.statusId)) continue;
    // A rocket dropped from a plane has no place of its own.
    if (/^air launch/i.test(launch.location)) continue;
    const key = `${Math.round(launch.padLat / 1.5)},${Math.round(launch.padLon / 1.5)}`;
    if (!sites.has(key)) sites.set(key, { key, name: siteName(launch.location), lat: launch.padLat, lon: launch.padLon, launches: [] });
    sites.get(key).launches.push(launch);
  }
  return [...sites.values()].map((site) => ({
    ...site,
    launches: site.launches.sort((a, b) => Date.parse(a.net) - Date.parse(b.net))
  }));
}

export const siteName = (location) => String(location || "Launch site").split(",")[0].replace(/^Rocket Lab Launch Complex 1$/, "Mahia Peninsula").replace(/ (SFS|SFB)$/, "");

// The launch to look out for: close to its time, or up to 45 minutes past it.
export const launchNow = (launches, now) =>
  launches.find((l) => {
    const past = now - Date.parse(l.net);
    return onMap(l) && hasLaunchTime(l) && past > -20 * MINUTE && past < FLIGHT_SECONDS * 1000;
  }) || null;

// Confirmed, and still on its way up.
export const isFlyingNow = (launch, now) => canDraw(launch, now, now);

// Past its time with no word yet on whether it left.
export const isWaiting = (launch, now) =>
  hasLaunchTime(launch) && !LIFTED_OFF.has(launch.statusId) && Date.parse(launch.net) <= now;

// Whether a rocket may be drawn at a moment. In the past and the future it is a replay
// or a preview. At this moment it has to have been confirmed.
export function canDraw(launch, moment, now) {
  const t = (moment - Date.parse(launch.net)) / 1000;
  if (t < 0 || t > FLIGHT_SECONDS || !hasLaunchTime(launch)) return false;
  if (launch.statusId === 4) return false;
  const isNow = Math.abs(moment - now) < 2 * MINUTE;
  return !isNow || FLYING.has(launch.statusId);
}

export function launchState(launch, now) {
  const past = now - Date.parse(launch.net);
  if (launch.statusId === 3) return "Launched";
  if (launch.statusId === 4) return "Launch failed";
  if (launch.statusId === 7) return "Partial failure";
  if (launch.statusId === 6) return "In flight";
  if (launch.statusId === 5) return "On hold";
  if (past > 0 && hasLaunchTime(launch)) return past < DAY ? "Waiting for word of liftoff" : "Date has passed";
  return "Upcoming";
}

// The published file is a few hours old at worst. Near a launch the page asks Launch
// Library itself, which allows 15 requests an hour from one visitor.
export const WATCH_MS = 5 * MINUTE;

export async function askStatus(id, { signal } = {}) {
  const response = await fetch(`${LL2_BASE}/launches/${encodeURIComponent(id)}/?mode=list`, { signal });
  if (!response.ok) throw new Error(`Launch status request failed: ${response.status}`);
  const launch = await response.json();
  const statusId = Number(launch?.status?.id);
  const net = String(launch?.net || "");
  if (!statusId || Number.isNaN(Date.parse(net))) throw new Error("Launch status was not understood");
  return { statusId, statusName: launch.status.name || "", net, netPrecision: launch.net_precision?.name || "" };
}
