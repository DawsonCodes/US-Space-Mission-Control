// The words and markup of the Earth page's panels. Everything here turns data into
// text or HTML; earth-page.js decides when.

import { escapeHtml, formatNet } from "./utils.js";
import { hasLaunchTime, netPeriodLabel } from "./net-precision.js";
import { rocketName } from "./organizations.js";
import { providerOf } from "./providers.js";
import { currentOrgColor } from "./org-theme.js";
import { orbitMinutes } from "./orbit.js";
import { HIGHLIGHTS, operatorOf, orbitOf, SATELLITE_GROUPS, satelliteName } from "./satellite-data.js";
import { isFlyingNow, isWaiting, launchState, siteName } from "./launch-watch.js";

const number = new Intl.NumberFormat("en-US");
const MILES = 0.621371;

export const miles = (km) => {
  const value = km * MILES;
  return `${number.format(value >= 1000 ? Math.round(value / 10) * 10 : value < 10 ? Math.round(value * 10) / 10 : Math.round(value))} mi`;
};
export const mph = (kms) => `${number.format(Math.round((kms * 3600 * MILES) / 100) * 100)} mph`;

// 5d 18h, 3h 12m, 12m 05s
export function shortTime(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(s / 86400);
  const hours = Math.floor(s / 3600) % 24;
  const minutes = Math.floor(s / 60) % 60;
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  return `${minutes}m ${String(s % 60).padStart(2, "0")}s`;
}

// T+02:31, and T+1:02:31 after an hour.
export function missionClock(ms) {
  const s = Math.floor(Math.abs(ms) / 1000);
  const two = (n) => String(n).padStart(2, "0");
  const hours = Math.floor(s / 3600);
  return `T${ms < 0 ? "−" : "+"}${hours ? `${hours}:` : ""}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

export function orbitTime(orbit) {
  const minutes = orbitMinutes(orbit);
  if (minutes < 600) return `${Math.round(minutes)} minutes`;
  return minutes < 2880 ? `${(minutes / 60).toFixed(1)} hours` : `${(minutes / 1440).toFixed(1)} days`;
}

const monthYear = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const swatch = (color) => `<i class="swatch" style="--swatch:${color}" aria-hidden="true"></i>`;
const close = `<button class="card-close" type="button" data-close aria-label="Close">&times;</button>`;

// ---- Satellites ------------------------------------------------------------------

// The groups are known before their satellites have arrived. Until then the number waits.
export const groupRows = (counts, hidden, { loading = false } = {}) =>
  SATELLITE_GROUPS.filter((g) => counts[g.key] || loading)
    .map(
      (g, i) =>
        `<button type="button" class="group-row" data-group="${g.key}" aria-pressed="${!hidden.has(g.key)}" style="--row:${i}">${swatch(g.color)}<span>${g.label}</span>${counts[g.key] ? `<b>${number.format(counts[g.key])}</b>` : `<b class="is-loading" aria-hidden="true"></b>`}</button>`
    )
    .join("");

export const popularRow = (satellites) =>
  satellites.map((s) => `<button type="button" class="chip-button" data-satellite="${s.id}">${escapeHtml(shortName(s))}</button>`).join("");

export const popularPlaceholders = () =>
  [44, 78, 66, 74, 82].map((width) => `<i class="chip-button placeholder-block" style="width:${width}px" aria-hidden="true"></i>`).join("");

const SHORT = { 25544: "ISS", 48274: "Tiangong", 20580: "Hubble", 25867: "Chandra" };
export const shortName = (s) => SHORT[s.id] || satelliteName(s.name);

const styleOf = (s) => SATELLITE_GROUPS.find((g) => g.key === s.group);

export const searchRows = (satellites, { loading = false } = {}) =>
  satellites.length
    ? satellites
        .map(
          (s) =>
            `<button type="button" class="result-row" data-satellite="${s.id}">${swatch(styleOf(s).color)}<span>${escapeHtml(satelliteName(s.name))}</span><small>${styleOf(s).label}</small></button>`
        )
        .join("")
    : `<p class="panel-meta">${loading ? "The satellites are still loading." : "No active satellite matches. Try a name or a catalog number."}</p>`;

export function satelliteCard(s) {
  const group = styleOf(s);
  const facts = [
    ["Height", "height"],
    ["Speed", "speed"],
    ["One orbit", "", orbitTime(orbitOf(s))],
    ["Launched", "", s.launched ? monthYear.format(s.launched) : "Not listed"],
    ["Catalog number", "", String(s.id)]
  ];
  const text = HIGHLIGHTS[s.id];
  return `
    <div class="card-head">
      <div>
        <p class="card-kind">${swatch(group.color)}${group.key === "other" ? "Satellite" : group.label}</p>
        <h2>${escapeHtml(satelliteName(s.name))}</h2>
        <p class="panel-meta">${escapeHtml(operatorOf(s))}</p>
      </div>
      ${close}
    </div>
    <dl class="card-facts"><div class="is-wide"><dt>Now over</dt><dd><span data-live="over"></span> <small data-live="at"></small></dd></div>${facts.map(([label, key, value = ""]) => `<div><dt>${label}</dt><dd${key ? ` data-live="${key}"` : ""}>${escapeHtml(value)}</dd></div>`).join("")}</dl>
    ${text ? `<p class="card-text">${escapeHtml(text)}</p>` : ""}
    ${s.docked.length ? `<p class="card-text"><b>Docked now:</b> ${escapeHtml(s.docked.map(satelliteName).join(", "))}.</p>` : ""}
    <div class="card-actions"><button class="btn btn-small" type="button" data-follow aria-pressed="false">Follow</button></div>`;
}

// ---- Launches ----------------------------------------------------------------------

export function launchColor(launch) {
  const provider = providerOf(launch);
  return (provider && (currentOrgColor(provider.key) || provider.color)) || "#a7afbd";
}

const missionOf = (launch) => launch.missionName || String(launch.name).split("|").pop().trim();

// What stands where a countdown would: the time left, a date, or how it went.
export function launchWhen(launch, now) {
  const net = Date.parse(launch.net);
  if (!hasLaunchTime(launch)) return netPeriodLabel(launch);
  if (net > now) return shortTime(net - now);
  if (isFlyingNow(launch, now)) return "Live";
  if (isWaiting(launch, now)) return "Due now";
  return launchState(launch, now);
}

export const launchPlaceholders = (rows = 6) =>
  `<div aria-hidden="true">${'<div class="launch-row is-placeholder"><i class="placeholder-block"></i><i class="placeholder-block"></i></div>'.repeat(rows)}</div><p class="sr-only">Loading</p>`;

const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

export const launchRows = (launches, kind, now) =>
  launches
    .map((l) => {
      const when = kind === "recent" ? shortDate.format(new Date(l.net)) : launchWhen(l, now);
      const live = kind === "next" && hasLaunchTime(l) ? ` data-when="${escapeHtml(l.id)}"` : "";
      const result = kind === "recent" && l.statusId !== 3 ? `<small class="is-${l.statusId === 4 ? "bad" : "mixed"}">${launchState(l, now)}</small>` : "";
      return `<button type="button" class="launch-row" data-launch="${escapeHtml(l.id)}">
        <i class="launch-tick" style="--swatch:${launchColor(l)}" aria-hidden="true"></i>
        <span class="launch-name">${escapeHtml(missionOf(l))}</span>
        <span class="launch-when${kind === "next" && isFlyingNow(l, now) ? " is-live" : ""}"${live}>${escapeHtml(when)}</span>
        <span class="launch-place">${escapeHtml(rocketName(l) || "Rocket not listed")} from ${escapeHtml(siteName(l.location))}</span>${result}
      </button>`;
    })
    .join("") || `<p class="panel-meta">${kind === "recent" ? "No recent launches to show." : "No launch has a date yet."}</p>`;

export function launchCard(launch, now, { more = 0, link = "" } = {}) {
  const timed = hasLaunchTime(launch);
  const past = Date.parse(launch.net) <= now;
  const waiting = isWaiting(launch, now);
  const flying = isFlyingNow(launch, now);
  const thisYear = Math.abs(Date.parse(launch.net) - now) < 300 * 86400000;
  const provider = providerOf(launch);
  const facts = [
    ["Rocket", rocketName(launch) || "Not listed"],
    ["Launch site", siteName(launch.location)],
    ["Orbit", launch.orbitName && launch.orbitName !== "Unknown" ? launch.orbitName.replace(/ Orbit$/, "") : "Not listed"],
    [past && !waiting ? "Launched" : "Date", formatNet(launch, { compact: thisYear })]
  ];
  return `
    <div class="card-head">
      <div>
        <p class="card-kind"><i class="swatch" style="--swatch:${launchColor(launch)}" aria-hidden="true"></i>${escapeHtml(provider?.name || "Provider not chosen")}</p>
        <h2>${escapeHtml(missionOf(launch))}</h2>
      </div>
      ${close}
    </div>
    <p class="launch-count" data-count role="timer" aria-live="off"></p>
    <p class="panel-meta" data-state></p>
    <dl class="card-flight" data-flight hidden>
      <div><dt>Height</dt><dd data-height></dd></div>
      <div><dt>Speed</dt><dd data-speed-now></dd></div>
      <div><dt>Stage</dt><dd data-stage></dd></div>
    </dl>
    <dl class="card-facts">${facts.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl>
    <div class="card-actions">
      ${timed && !waiting && launch.statusId !== 4 ? `<button class="btn btn-small btn-primary" type="button" data-play>${flying ? "Follow the rocket" : past ? "Replay the launch" : "Preview the launch"}</button>` : ""}
      <a class="btn btn-small" href="${escapeHtml(link)}">Details</a>
    </div>
    ${more ? `<p class="panel-meta card-more">${more} more planned from ${escapeHtml(siteName(launch.location))}</p>` : ""}`;
}
